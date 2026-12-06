/**
 * נוסח מייל שבנוי מקטעים: טקסט, תמונה, כפתור וסרטון יוטיוב.
 *
 * ── למה סימונים בתוך הטקסט ולא עמודה חדשה ──
 * `message_templates.body` הוא טקסט, ושישה מקומות שולחים ממנו: מסעות,
 * כללים, תזכורות אירוע, שליחה ידנית, הדוח והניוזלטר. קטע שאינו טקסט נשמר
 * כשורה אחת בתוך אותו טקסט — ‎[[image: …]]‎ — ולכן אין מיגרציה, ומי שלא מכיר
 * את הקטעים ממשיך לעבוד: נוסח ישן הוא קטע טקסט אחד, ונוסח וואטסאפ לא נוגע
 * בזה בכלל.
 *
 * ── הקובץ טהור ──
 * בלי server-only ובלי ייבוא, כי אותה פונקציה בונה את המייל שנשלח (email.ts)
 * ואת התצוגה המקדימה שבעורך. שתי גרסאות היו נפרדות ביום הראשון, והתצוגה
 * הייתה מראה משהו שלא מגיע לתיבה.
 */

export type EmailBlock =
  | { type: "text"; text: string }
  | { type: "image"; url: string; alt: string }
  | { type: "button"; label: string; url: string }
  /**
   * thumbUrl — תמונת הסרטון עם כפתור "פליי" צרוב בה (src/lib/youtube-thumb.ts).
   * נשמרת כשדה שלישי בסימון. נוסח בלעדיה נשלח עם תמונת יוטיוב הרגילה.
   */
  | { type: "youtube"; videoId: string; caption: string; thumbUrl?: string };

const MARKER = /^\[\[(image|button|youtube):(.*)\]\]$/;

/**
 * שדה בתוך סימון לא יכול להכיל את התווים שמפרידים ביניהם. בטקסט חופשי (כיתוב,
 * תיאור, תווית) הם מוחלפים ברווח; בכתובת הם מקודדים, כי כתובת עם רווח שבורה.
 */
function cleanText(value: string): string {
  return value.replace(/[|[\]\r\n]+/g, " ").replace(/ {2,}/g, " ").trim();
}

function cleanUrl(value: string): string {
  return value
    .trim()
    .replaceAll("|", "%7C")
    .replaceAll("[", "%5B")
    .replaceAll("]", "%5D")
    .replace(/\s+/g, "%20");
}

/** מזהה סרטון מכל צורה מקובלת של קישור יוטיוב, או מהמזהה עצמו. */
export function youtubeId(input: string): string | null {
  const value = input.trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  const match = value.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|video\/)|youtu\.be\/)([\w-]{11})/
  );
  return match?.[1] ?? null;
}

function normalize(text: string): string {
  // textarea שולח CRLF, ורווח בסוף שורה הופך שורה "ריקה" ללא ריקה. ראו
  // ההסבר המלא ב-renderEmailHtml.
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "");
}

export function parseEmailBody(body: string): EmailBlock[] {
  const blocks: EmailBlock[] = [];
  let text: string[] = [];

  const flushText = () => {
    const joined = text.join("\n").replace(/^\n+|\n+$/g, "");
    if (joined.trim()) blocks.push({ type: "text", text: joined });
    text = [];
  };

  for (const line of normalize(body).split("\n")) {
    const match = line.trim().match(MARKER);
    if (!match) {
      text.push(line);
      continue;
    }
    const [first = "", second = "", third = ""] = match[2].split("|").map((part) => part.trim());
    let block: EmailBlock | null = null;
    if (match[1] === "image") block = { type: "image", url: first, alt: second };
    if (match[1] === "button") block = { type: "button", label: first, url: second };
    if (match[1] === "youtube") {
      block = { type: "youtube", videoId: first, caption: second };
      if (third) block.thumbUrl = third;
    }
    if (!block) {
      text.push(line);
      continue;
    }
    flushText();
    blocks.push(block);
  }
  flushText();
  return blocks;
}

export function serializeEmailBlocks(blocks: EmailBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case "text":
          return normalize(block.text).replace(/^\n+|\n+$/g, "");
        case "image":
          return `[[image: ${cleanUrl(block.url)} | ${cleanText(block.alt)}]]`;
        case "button":
          return `[[button: ${cleanText(block.label)} | ${cleanUrl(block.url)}]]`;
        case "youtube":
          // השדה השלישי רק כשיש תמונה, כדי שנוסח בלעדיה ייראה בדיוק כמו קודם.
          return block.thumbUrl
            ? `[[youtube: ${cleanText(block.videoId)} | ${cleanText(block.caption)} | ${cleanUrl(block.thumbUrl)}]]`
            : `[[youtube: ${cleanText(block.videoId)} | ${cleanText(block.caption)}]]`;
      }
    })
    .filter((part) => part.trim())
    .join("\n\n");
}

/** האם יש בנוסח קטע שאינו טקסט — כלומר האם הוא נכתב בעורך הקטעים. */
export function hasMediaBlocks(body: string): boolean {
  return parseEmailBody(body).some((block) => block.type !== "text");
}

/**
 * הנוסח כטקסט קריא, לרשימות ולסימולציה: הסימונים הופכים לתיאור קצר במקום
 * להופיע כקוד.
 */
export function emailBodyPreviewText(body: string): string {
  return parseEmailBody(body)
    .map((block) => {
      switch (block.type) {
        case "text":
          return block.text;
        case "image":
          return `[תמונה${block.alt ? `: ${block.alt}` : ""}]`;
        case "button":
          return `[כפתור: ${block.label}]`;
        case "youtube":
          return `[סרטון${block.caption ? `: ${block.caption}` : ""}]`;
      }
    })
    .join("\n\n");
}

// ── HTML ──────────────────────────────────────────────────────────────────

const CONTENT_WIDTH = 544;

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * רק http/https. כתובת של תמונה או כפתור מגיעה מהעורך, ו-javascript: בתוך
 * href הוא קוד שרץ אצל הנמען; לקוחות הדואר חוסמים אותו, אבל לא כולם ולא תמיד.
 */
function safeUrl(url: string): string | null {
  return /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : null;
}

/**
 * הופכת כתובת גלויה בטקסט לקישור שאפשר ללחוץ עליו.
 *
 * ג'ימייל עושה זאת בעצמו, ולכן קל להחמיץ שלקוחות דואר אחרים לא — והקישור
 * לקורס הוא כל תוכן ההודעה. ה-‎&amp;‎ שנוצר בהברחה הוא הצורה הנכונה של ‎&‎
 * בתוך href, ולכן הסדר כאן הוא הברחה ואז קישור, ולא הפוך.
 */
function linkify(escaped: string): string {
  return escaped.replace(
    /https?:\/\/[^\s<]+[^\s<.,:;"')\]]/g,
    // dir=ltr + unicode-bidi:isolate — בלעדיהם הלוכסן שבסוף הכתובת "קופץ"
    // לתחילתה כשהיא יושבת בתוך פסקה בעברית, והקישור נקרא ‎/https://…‎.
    (url) =>
      `<a href="${url}" dir="ltr" style="color:#0c6b62;unicode-bidi:isolate;">${url}</a>`
  );
}

function textToHtml(text: string): string {
  return escapeHtml(text.trim())
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 18px;font-size:16px;line-height:1.8;color:#1c1a17;">${linkify(paragraph).replaceAll("\n", "<br>")}</p>`
    )
    .join("\n");
}

function blockToHtml(block: EmailBlock): string {
  switch (block.type) {
    case "text":
      return textToHtml(block.text);
    case "image": {
      const url = safeUrl(block.url);
      if (!url) return "";
      return `<img src="${escapeHtml(url)}" alt="${escapeHtml(block.alt)}" width="${CONTENT_WIDTH}" style="display:block;width:100%;max-width:${CONTENT_WIDTH}px;height:auto;margin:0 0 20px;border:0;border-radius:12px;" />`;
    }
    case "button": {
      const url = safeUrl(block.url);
      if (!url || !block.label.trim()) return "";
      // טבלה סביב קישור: Outlook מתעלם מ-padding על <a> ולא תמיד צובע רקע
      // שהוגדר ב-CSS בלבד. אותו כפתור כמו בניוזלטר.
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:4px auto 24px;">
<tr><td bgcolor="#0c6b62" align="center" style="border-radius:10px;">
<a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Rubik,Arial,sans-serif;font-size:16px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(block.label)}</a>
</td></tr>
</table>`;
    }
    case "youtube": {
      const id = youtubeId(block.videoId);
      if (!id) return "";
      // אין iframe במיילים. תמונת התצוגה של יוטיוב עטופה בקישור לסרטון.
      // עם thumbUrl — התמונה שכפתור הפליי צרוב בה, כמו בניוזלטר.
      const thumb = block.thumbUrl ? safeUrl(block.thumbUrl) : null;
      const src = thumb ? escapeHtml(thumb) : `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
      const caption = block.caption
        ? `<div style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#6b6459;">${escapeHtml(block.caption)}</div>`
        : "";
      return `<div style="margin:0 0 20px;"><a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener"><img src="${src}" alt="${escapeHtml(block.caption) || "צפייה בסרטון"}" width="${CONTENT_WIDTH}" style="display:block;width:100%;max-width:${CONTENT_WIDTH}px;height:auto;border:0;border-radius:12px;" /></a>${caption}</div>`;
    }
  }
}

/**
 * גוף מייל שנכתב בעורך, עטוף כ-HTML שנראה כמו שנכתב.
 *
 * ── הבאג שזה מתקן ──
 * הגוף נמסר ל-Postmark כ-HtmlBody, וב-HTML ירידת שורה היא רווח. תבנית
 * שנכתבה בפסקאות מסודרות הגיעה ללקוחה כגוש טקסט אחד רצוף (7.9.2026).
 * שורה ריקה פותחת פסקה חדשה, ירידת שורה בודדת היא ‎<br>‎.
 *
 * ── נרמול סיומות שורה ──
 * textarea שולח CRLF, ולכן שורה ריקה שמורה במסד כ-‎\r\n\r\n‎ ופיצול על
 * ‎\n{2,}‎ לא מזהה אותה. נמדד על התבנית האמיתית: לפני הנרמול פסקה אחת,
 * אחריו שמונה. parseEmailBody מנרמל לפני כל דבר אחר.
 */
export function renderEmailHtml(body: string, unsubscribeHref?: string): string {
  const content = parseEmailBody(body).map(blockToHtml).filter(Boolean).join("\n");

  // פוטר ההסרה רק כשנמסרה כתובת, כלומר בדיוור שיווקי: הנמען צריך לראות
  // דרך יציאה בגוף ההודעה עצמה, ולא רק בכותרת שספק הדואר קורא.
  const footer = unsubscribeHref
    ? `<p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #e7e2da;font-size:13px;line-height:1.7;color:#8a8178;">
קיבלת את המייל הזה כי השארת פרטים אצלנו.
<a href="${escapeHtml(unsubscribeHref)}" style="color:#8a8178;">להסרה מרשימת התפוצה</a>
</p>`
    : "";

  // טבלאות ועיצוב inline: לקוחות דואר (במיוחד Outlook) מתעלמים מגיליונות
  // סגנון ומפריסות מודרניות. אותה מעטפת של הניוזלטר.
  return `<!doctype html>
<html dir="rtl" lang="he">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
</head>
<body style="margin:0;padding:0;background:#faf9f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#faf9f7;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" dir="rtl" style="width:600px;max-width:100%;background:#ffffff;border-radius:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Rubik,Arial,sans-serif;color:#1c1a17;text-align:right;">
<tr><td style="padding:28px;">
${content}
${footer}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
