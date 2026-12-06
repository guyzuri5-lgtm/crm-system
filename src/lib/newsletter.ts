import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "./supabase/admin";
import { renderTemplate } from "./templates";
// כתובת הבסיס הציבורית. יושבת ב-booking/create כי שם נולדה (קישור ביטול
// פגישה), והיא אותה כתובת בדיוק — אין סיבה לגרסה שנייה שתסטה ממנה.
import { appUrl } from "./booking/create";
import type {
  Contact,
  Newsletter,
  NewsletterAudience,
  NewsletterBlock,
} from "./supabase/database.types";

// ── הקהל ──────────────────────────────────────────────────────────────────

/** שורות ב-PostgREST נחתכות ב-1000 בכל שאילתה. מעבר לזה — דף אחרי דף. */
const PAGE = 1000;

type AudienceRow = { id: string; status: string };

/**
 * מה שמגדיר "מי מקבל", במקום אחד: גם הספירות שבעורך וגם תמונת המצב שנוצרת
 * בתחילת השליחה עוברות דרך כאן. שתי גרסאות של התנאי הזה היו נפרדות ביום
 * שבו מישהו יוסיף לו סייג.
 *
 * מי שאין לו אימייל ומי שהוסר מהתפוצה אינם בקהל — בשום מצב, גם לא כשנבחר
 * "כל אנשי הקשר".
 *
 * ── למה דף אחרי דף ──
 * קודם זו הייתה שאילתה אחת, ו-PostgREST מחזיר ממנה 1000 שורות לכל היותר.
 * באלף ואחד אנשי קשר הנמען האחרון פשוט לא היה נכנס לשליחה — בלי שגיאה.
 */
async function baseAudience(audience: NewsletterAudience): Promise<AudienceRow[]> {
  const rows: AudienceRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabaseAdmin()
      .from("contacts")
      .select("id, status")
      .not("email", "is", null)
      .neq("email", "")
      .is("unsubscribed_at", null);
    if (audience.type === "statuses") query = query.in("status", audience.statuses);

    const { data, error } = await query.order("id").range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as AudienceRow[]));
    if (!data || data.length < PAGE) return rows;
  }
}

/** כל אנשי הקשר שהשאירו פרטים לאחד האירועים, בכל שלב. */
async function eventContactIds(eventIds: string[]): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!eventIds.length) return ids;

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin()
      .from("event_registrations")
      .select("contact_id")
      .in("event_id", eventIds)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const row of data ?? []) ids.add(row.contact_id);
    if (!data || data.length < PAGE) return ids;
  }
}

/** הקהל אחרי ההחרגות. כל מי שצריך לדעת "מי מקבל" עובר דרך כאן. */
async function audienceRows(audience: NewsletterAudience): Promise<AudienceRow[]> {
  const excludeIds = (audience.excludeEvents ?? []).map((event) => event.id);
  const [rows, excluded] = await Promise.all([baseAudience(audience), eventContactIds(excludeIds)]);
  return excluded.size ? rows.filter((row) => !excluded.has(row.id)) : rows;
}

export async function countAudience(audience: NewsletterAudience): Promise<number> {
  return (await audienceRows(audience)).length;
}

export async function listAudienceContactIds(audience: NewsletterAudience): Promise<string[]> {
  return (await audienceRows(audience)).map((row) => row.id);
}

/** אירוע שאפשר להחריג, ומי מהקהל הכשיר נמצא בו. */
export interface ExcludableEvent {
  id: string;
  name: string;
  starts_at: string;
  /** אנשי הקשר מהקהל הכשיר שהשאירו פרטים לאירוע, עם הסטטוס שלהם. */
  members: AudienceRow[];
}

/**
 * כל מה שהעורך צריך כדי לספור בעצמו, בגל אחד: הקהל הכשיר לפי סטטוס, ולכל
 * אירוע — מי מהקהל הזה נמצא בו.
 *
 * הספירה נעשית בדפדפן ולא בשרת, כי היא משתנה עם כל סימון. רשימת החברים
 * לכל אירוע (ולא רק מספר) נחוצה כי שני אירועים חופפים: מי שהתעניין בשניהם
 * יורד פעם אחת, וסכום של שני מספרים היה מוריד אותו פעמיים.
 *
 * התנאי מגיע מ-baseAudience ולא משוכפל כאן, ולכן "מי בקהל" נשאר הגדרה
 * אחת: מי שיש לו מייל והוא לא הוסר.
 */
export async function audienceOverview(): Promise<{
  all: number;
  byStatus: Map<string, number>;
  events: ExcludableEvent[];
}> {
  const db = supabaseAdmin();
  const [rows, eventsResult, registrations] = await Promise.all([
    baseAudience({ type: "all" }),
    db.from("events").select("id, name, starts_at").order("starts_at", { ascending: false }),
    (async () => {
      const all: { event_id: string; contact_id: string }[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from("event_registrations")
          .select("event_id, contact_id")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...(data ?? []));
        if (!data || data.length < PAGE) return all;
      }
    })(),
  ]);
  if (eventsResult.error) throw eventsResult.error;

  const byStatus = new Map<string, number>();
  const byId = new Map<string, AudienceRow>();
  for (const row of rows) {
    byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
    byId.set(row.id, row);
  }

  const membersByEvent = new Map<string, AudienceRow[]>();
  for (const registration of registrations) {
    const contact = byId.get(registration.contact_id);
    if (!contact) continue;
    const list = membersByEvent.get(registration.event_id) ?? [];
    list.push(contact);
    membersByEvent.set(registration.event_id, list);
  }

  const events = (eventsResult.data ?? [])
    .map((event) => ({ ...event, members: membersByEvent.get(event.id) ?? [] }))
    // אירוע שאף אחד מהקהל לא נמצא בו — אין מה להחריג.
    .filter((event) => event.members.length > 0);

  return { all: rows.length, byStatus, events };
}

/** "כל אנשי הקשר" או רשימת הסטטוסים, ומה הוחרג — לתצוגה במסכי הניהול. */
export function audienceLabel(audience: NewsletterAudience): string {
  const base =
    audience.type === "all"
      ? "כל אנשי הקשר"
      : audience.statuses.map((name) => name.replaceAll("_", " ")).join(" · ");
  const excluded = audience.excludeEvents ?? [];
  return excluded.length
    ? `${base} · בלי מי שבאירוע: ${excluded.map((event) => event.name).join(", ")}`
    : base;
}

// ── קישור ההסרה ───────────────────────────────────────────────────────────

function unsubSecret(): string {
  const secret = process.env.NEWSLETTER_UNSUB_SECRET;
  if (!secret) {
    // נזרק ולא מדולג: ניוזלטר שיוצא בלי קישור הסרה עובד הוא בעיה מול הנמענים
    // ומול ספקי הדואר, ולא משהו שכדאי לגלות אחרי שהוא נשלח.
    throw new Error(
      "NEWSLETTER_UNSUB_SECRET לא מוגדר. בלעדיו אי אפשר לחתום קישורי הסרה מרשימת התפוצה (ראו README)."
    );
  }
  return secret;
}

/** חתימה על מזהה איש הקשר, כדי שאי אפשר יהיה להסיר אנשים בניחוש כתובות. */
export function unsubscribeToken(contactId: string): string {
  return createHmac("sha256", unsubSecret()).update(contactId).digest("hex");
}

export function verifyUnsubscribeToken(contactId: string, token: string): boolean {
  const expected = Buffer.from(unsubscribeToken(contactId));
  const received = Buffer.from(token);
  // timingSafeEqual זורק על אורכים שונים, ולכן ההשוואה הזו קודמת.
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function unsubscribeUrl(contactId: string): string {
  const params = new URLSearchParams({ c: contactId, t: unsubscribeToken(contactId) });
  return `${appUrl()}/api/newsletter/unsubscribe?${params.toString()}`;
}

// ── רינדור המייל ──────────────────────────────────────────────────────────

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * עותק של איש הקשר שכל השדות הטקסטואליים שלו מוברחים.
 *
 * בלוק טקסט הוא HTML שגיא כותב, ולכן הוא עובר כמו שהוא — הוא המחבר. מה
 * שנכנס לתוכו מהמסד הוא נתון ולא קוד: איש קשר בשם "<b>" לא אמור להדגיש את
 * שאר המייל. ההברחה כאן ולא ב-renderTemplate כי שם היעד הוא לרוב טקסט רגיל
 * (וואטסאפ), ושם דווקא ההברחה הייתה השגיאה.
 */
function escapedContact(contact: Contact): Contact {
  return {
    ...contact,
    full_name: contact.full_name === null ? null : escapeHtml(contact.full_name),
    phone: contact.phone === null ? null : escapeHtml(contact.phone),
    email: contact.email === null ? null : escapeHtml(contact.email),
    status: escapeHtml(contact.status),
  };
}

const CONTENT_WIDTH = 544;

/** כתובת גלויה בטקסט. נעצרת ב-‎<‎ כדי לא לבלוע את התגית שאחריה. */
const BARE_URL = /https?:\/\/[^\s<]+[^\s<.,:;"')\]]/g;

/**
 * הופכת כתובת שנכתבה כטקסט לקישור אמיתי.
 *
 * ── הבאג שזה מתקן ──
 * בלוק הטקסט עובר כמו שהוא, בלי להפוך כתובות לקישורים. ג'ימייל מקשר אותן
 * בעצמו, ולכן מי שבודק את עצמו בג'ימייל רואה מייל תקין — וב-Outlook וב-Mail
 * של אפל אותה כתובת היא טקסט מת שאי אפשר ללחוץ עליו. זו תקלה שלא מתגלה
 * בבדיקה, ובדיוק זו שתפיל מייל שכל תוכנו הוא לינק למתנה.
 *
 * ובנוסף: קישור שאינו ‎<a>‎ אינו נספר. Postmark מחליף עוגנים, ולכן כתובת
 * גלויה בטקסט לא הייתה מופיעה לעולם בעמודת "נלחצו".
 *
 * ── למה זה לא regex אחד על כל המחרוזת ──
 * הבלוק הוא HTML שגיא כותב, כלומר יכולות להיות בו תגיות משלו. החלפה עיוורת
 * הייתה תופסת גם כתובת שכבר יושבת בתוך ‎href="…"‎ ומייצרת עוגן בתוך עוגן.
 * לכן המחרוזת מפוצלת לתגיות ולטקסט שביניהן, ורק הטקסט מומר — ולא זה שכבר
 * נמצא בתוך ‎<a>…</a>‎.
 */
export function linkifyHtml(html: string): string {
  // הפיצול שומר את התגיות עצמן (קבוצה בסוגריים), כך שהן חוזרות כפי שהן.
  const parts = html.split(/(<[^>]*>)/);
  let insideAnchor = 0;

  return parts
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<a[\s>]/i.test(part)) insideAnchor += 1;
        else if (/^<\/a\s*>/i.test(part)) insideAnchor = Math.max(0, insideAnchor - 1);
        return part;
      }
      if (insideAnchor > 0) return part;

      // dir=ltr + unicode-bidi:isolate — בלעדיהם הלוכסן שבסוף הכתובת "קופץ"
      // לתחילתה כשהיא יושבת בפסקה בעברית. אותו תיקון כמו במיילים התפעוליים.
      return part.replace(
        BARE_URL,
        (url) =>
          `<a href="${url}" target="_blank" rel="noopener" dir="ltr" style="color:#0c6b62;unicode-bidi:isolate;">${url}</a>`
      );
    })
    .join("");
}

function renderBlock(block: NewsletterBlock, contact: Contact): string {
  switch (block.type) {
    case "text": {
      // הסדר קובע: המציינים נפתרים, ואז הכתובות הופכות לקישורים, ורק אז
      // ירידות השורה. הפוך — ‎<br>‎ שנדבק לסוף כתובת היה נכנס לתוך ה-href.
      // שורה ריקה בעורך היא פסקה חדשה במייל. מי שכותב בתיבת טקסט מצפה לזה.
      const html = linkifyHtml(renderTemplate(block.html, escapedContact(contact))).replaceAll(
        "\n",
        "<br>"
      );
      return `<div style="margin:0 0 20px;font-size:16px;line-height:1.75;color:#1c1a17;">${html}</div>`;
    }
    case "image":
      return `<img src="${escapeHtml(block.url)}" alt="${escapeHtml(block.alt)}" width="${CONTENT_WIDTH}" style="display:block;width:100%;max-width:${CONTENT_WIDTH}px;height:auto;margin:0 0 20px;border-radius:12px;" />`;
    case "youtube": {
      // אין iframe במיילים — אף לקוח דואר לא מריץ אותו. תמונת התצוגה
      // המקדימה של יוטיוב, עטופה בקישור לסרטון, היא מה שכולם עושים.
      //
      // הכפתור "פליי" צרוב בתמונה עצמה (thumbUrl), כי אי אפשר להניח אלמנט
      // מעל תמונה במייל באופן שעובד בכל תוכנות הדואר. ניוזלטר ישן בלי
      // thumbUrl נשלח עם התמונה הרגילה, כמו קודם.
      const watchUrl = `https://www.youtube.com/watch?v=${escapeHtml(block.videoId)}`;
      const src = block.thumbUrl
        ? escapeHtml(block.thumbUrl)
        : `https://img.youtube.com/vi/${escapeHtml(block.videoId)}/hqdefault.jpg`;
      const title = block.title?.trim()
        ? `<div style="margin:0 0 10px;font-size:18px;line-height:1.5;font-weight:700;color:#1c1a17;">${escapeHtml(block.title.trim())}</div>`
        : "";
      const caption = block.caption
        ? `<div style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#6b6459;">${escapeHtml(block.caption)}</div>`
        : "";
      const alt = escapeHtml(block.title?.trim() || block.caption) || "צפייה בסרטון";
      return `<div style="margin:0 0 20px;">${title}<a href="${watchUrl}" target="_blank" rel="noopener"><img src="${src}" alt="${alt}" width="${CONTENT_WIDTH}" style="display:block;width:100%;max-width:${CONTENT_WIDTH}px;height:auto;border-radius:12px;" /></a>${caption}</div>`;
    }
    case "button": {
      // ── טבלה סביב קישור, ולא <button> ולא <div> ──
      // אין טפסים במיילים, ולכן כפתור הוא תמיד קישור שנראה ככפתור. הטבלה
      // ו-bgcolor הם בשביל Outlook: הוא מרנדר עם מנוע Word, מתעלם מ-padding
      // על <a> ולא תמיד צובע רקע שהוגדר ב-CSS בלבד. זה נראה כמו HTML מ-2005
      // מאותה סיבה שכל שאר המייל נראה כך.
      //
      // אין כאן data-pm-no-track — בכוונה. זה הקישור שכל הבלוק נבנה בשבילו,
      // והוא מה ש-Postmark סופר. היחיד שמוחרג הוא קישור ההסרה שבפוטר.
      const label = escapeHtml(block.label);
      const url = escapeHtml(block.url);
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:4px auto 24px;">
<tr><td bgcolor="#0c6b62" align="center" style="border-radius:10px;">
<a href="${url}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Rubik,Arial,sans-serif;font-size:16px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;">${label}</a>
</td></tr>
</table>`;
    }
  }
}

/**
 * הניוזלטר כפי שהוא מגיע לתיבה של איש קשר אחד.
 *
 * טבלאות ולא flex/grid, ועיצוב inline ולא <style>: לקוחות דואר (במיוחד
 * Outlook) מתעלמים מגיליונות סגנון ומפריסות מודרניות. זה נראה כמו HTML
 * מ-2005 כי זה מה שעובד.
 */
export function renderNewsletterHtml(newsletter: Newsletter, contact: Contact): string {
  const blocks = (newsletter.blocks ?? []).map((block) => renderBlock(block, contact)).join("\n");
  const subject = escapeHtml(renderTemplate(newsletter.subject, escapedContact(contact)));

  return `<!doctype html>
<html dir="rtl" lang="he">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:#faf9f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#faf9f7;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" dir="rtl" style="width:600px;max-width:100%;background:#ffffff;border-radius:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Rubik,Arial,sans-serif;color:#1c1a17;text-align:right;">
<tr><td style="padding:28px 28px 8px;">
${blocks}
</td></tr>
<tr><td style="padding:16px 28px 28px;border-top:1px solid #e7e2dc;font-size:12px;line-height:1.7;color:#a39a8c;">
קיבלת את המייל כי נרשמת אצל גיא ·
<!--
  data-pm-no-track מוציא את הקישור הזה ממעקב הקליקים של Postmark (0037).
  בלעדיו לחיצה על "הסר אותי" נספרת כקליק, כלומר כמעורבות — והמדד היחיד
  שנועד לומר "התוכן עבד" היה מתוגמל דווקא על מי שביקש לעזוב.
-->
<a href="${escapeHtml(unsubscribeUrl(contact.id))}" data-pm-no-track style="color:#6b6459;">להסרה מרשימת התפוצה</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
