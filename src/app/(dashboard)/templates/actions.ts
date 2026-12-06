"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyTeamMember } from "@/lib/dal";
import { uploadPublicImage } from "@/lib/media";
import { createYoutubePlayThumb } from "@/lib/youtube-thumb";
import { listTemplateBlockers } from "./blockers";
import type { ActionResult } from "@/lib/action-result";

// ── יצירה ועריכה מכל מקום (0061) ────────────────────────────────────────────
//
// הפעולות למטה נקראות מרכיבי לקוח: מתוך כרטיסייה במסע, מרשימת התבניות שבדף
// האירוע ומעמוד התבניות. הן מחזירות תוצאה ולא זורקות, כי שגיאה שנזרקת
// מ-Server Action לא מגיעה למשתמש בפרודקשן (ר' src/lib/action-result.ts).

export type SaveTemplateResult = { ok: true; id: string } | { ok: false; error: string };

const saveTemplateSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "חסר שם לתבנית").max(80, "השם ארוך מדי"),
  channel: z.enum(["whatsapp", "email"]),
  subject: z.string().trim().optional(),
  body: z.string().trim().min(1, "חסר תוכן לתבנית"),
  event_id: z.string().uuid().nullable(),
  course_id: z.string().uuid().nullable(),
});

/** כל מקום שמציג תבניות. עריכה בכרטיסייה צריכה להופיע גם ברשימה וגם בעמוד. */
function revalidateTemplateScreens() {
  revalidatePath("/templates");
  revalidatePath("/events/[id]", "page");
  revalidatePath("/journeys/[id]", "page");
  revalidatePath("/courses/[id]", "page");
}

/**
 * יצירה (בלי id) או עריכה (עם id).
 *
 * בעריכה הערוץ והבעלים לא משתנים: כרטיסייה שמחזיקה בתבנית קיבלה את הערוץ
 * שלה בזמן השמירה, ותבנית מייל שהופכת לוואטסאפ הייתה יוצאת בערוץ הלא נכון.
 */
export async function saveTemplateAction(formData: FormData): Promise<SaveTemplateResult> {
  // מחוץ ל-try: verifyTeamMember מנתב להתחברות דרך זריקה, ואסור לבלוע אותה.
  await verifyTeamMember();
  try {

    const parsed = saveTemplateSchema.safeParse({
      id: formData.get("id") || undefined,
      name: formData.get("name") ?? "",
      channel: formData.get("channel") || "whatsapp",
      subject: formData.get("subject") || undefined,
      body: formData.get("body") ?? "",
      event_id: formData.get("event_id") || null,
      course_id: formData.get("course_id") || null,
    });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues.map((i) => i.message).join(", ") };
    }
    const d = parsed.data;
    const db = supabaseAdmin();

    if (d.id) {
      const { data: current, error: readError } = await db
        .from("message_templates")
        .select("channel")
        .eq("id", d.id)
        .maybeSingle();
      if (readError) throw readError;
      if (!current) return { ok: false, error: "התבנית לא נמצאה. אולי נמחקה בינתיים." };

      const { error } = await db
        .from("message_templates")
        .update({
          name: d.name,
          body: d.body,
          subject: current.channel === "email" ? (d.subject ?? null) : null,
        })
        .eq("id", d.id);
      if (error) throw error;
      revalidateTemplateScreens();
      return { ok: true, id: d.id };
    }

    if (d.event_id && d.course_id) {
      return { ok: false, error: "תבנית שייכת לאירוע או לקורס, לא לשניהם." };
    }

    const { data: created, error } = await db
      .from("message_templates")
      .insert({
        name: d.name,
        channel: d.channel,
        body: d.body,
        subject: d.channel === "email" ? (d.subject ?? null) : null,
        event_id: d.event_id,
        course_id: d.course_id,
      })
      .select("id")
      .single();
    if (error) {
      // 42703 = עמודה לא קיימת: הקוד עלה לפני שמיגרציה 0061 הודבקה.
      if (error.code === "42703" || error.code === "PGRST204") {
        return { ok: false, error: "צריך להריץ קודם את מיגרציה 0061 במסד." };
      }
      throw error;
    }
    revalidateTemplateScreens();
    return { ok: true, id: created.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "השמירה נכשלה. נסה שוב." };
  }
}

/**
 * מחיקה. מסע, כלל או תזכורת שמחזיקים בתבנית חוסמים אותה (ON DELETE RESTRICT),
 * כי שלב בלי תוכן מתגלה רק כשהמערכת מגיעה לשלוח — על לקוח אמיתי. הבדיקה
 * נעשית מראש כדי לומר *מי* מחזיק בה.
 */
export async function removeTemplateAction(id: string): Promise<ActionResult> {
  // מחוץ ל-try: verifyTeamMember מנתב להתחברות דרך זריקה, ואסור לבלוע אותה.
  await verifyTeamMember();
  try {
    const blockers = await listTemplateBlockers();
    const holders = blockers.get(id);
    if (holders) return { ok: false, error: `התבנית עדיין בשימוש: ${holders.join(", ")}.` };

    const { error } = await supabaseAdmin().from("message_templates").delete().eq("id", id);
    if (error) {
      if (error.code === "23503") return { ok: false, error: "התבנית נכנסה לשימוש בינתיים. רענן ונסה שוב." };
      throw error;
    }
    revalidateTemplateScreens();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "המחיקה נכשלה. נסה שוב." };
  }
}

/**
 * העתקת תבניות מאירוע או קורס אחר.
 *
 * עותק ולא שיוך משותף: ריטריט חדש מתחיל מהנוסחים של הקודם, ומשנה אותם בלי
 * לגעת במסע של הקודם, שאולי עוד רץ.
 */
export async function copyTemplatesAction(
  ids: string[],
  owner: { eventId: string | null; courseId: string | null }
): Promise<ActionResult> {
  // מחוץ ל-try: verifyTeamMember מנתב להתחברות דרך זריקה, ואסור לבלוע אותה.
  await verifyTeamMember();
  try {
    const parsedIds = z.array(z.string().uuid()).min(1, "לא נבחרה אף תבנית").safeParse(ids);
    if (!parsedIds.success) return { ok: false, error: parsedIds.error.issues[0].message };

    const db = supabaseAdmin();
    const { data: sources, error: readError } = await db
      .from("message_templates")
      .select("name, channel, subject, body")
      .in("id", parsedIds.data);
    if (readError) throw readError;

    const { error } = await db.from("message_templates").insert(
      (sources ?? []).map((t) => ({
        name: t.name,
        channel: t.channel,
        subject: t.subject,
        body: t.body,
        event_id: owner.eventId,
        course_id: owner.eventId ? null : owner.courseId,
      }))
    );
    if (error) throw error;
    revalidateTemplateScreens();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "ההעתקה נכשלה. נסה שוב." };
  }
}

export type TemplateImageResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * תמונה לקטע תמונה בנוסח מייל. אותו באקט ציבורי ואותם כללים כמו בניוזלטר
 * (src/lib/media.ts), בתיקייה נפרדת כדי שאפשר יהיה לדעת מאיפה הגיעה.
 */
export async function uploadTemplateImageAction(formData: FormData): Promise<TemplateImageResult> {
  // מחוץ ל-try: verifyTeamMember מנתב להתחברות דרך זריקה, ואסור לבלוע אותה.
  await verifyTeamMember();

  const file = formData.get("image");
  if (!(file instanceof File)) return { ok: false, error: "לא נבחר קובץ" };

  try {
    return { ok: true, url: await uploadPublicImage(file, "templates") };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "ההעלאה נכשלה. נסה שוב." };
  }
}

/**
 * תמונת סרטון עם כפתור "פליי", לקטע סרטון בנוסח מייל. אותה תמונה כמו
 * בניוזלטר. נכשלת? המייל עדיין יוצא עם תמונת יוטיוב הרגילה — ולכן מוחזרת.
 */
export async function makeTemplateYoutubeThumbAction(videoId: string): Promise<TemplateImageResult> {
  await verifyTeamMember();
  try {
    return { ok: true, url: await createYoutubePlayThumb(videoId) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "יצירת התמונה נכשלה." };
  }
}
