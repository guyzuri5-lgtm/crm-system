"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { verifyTeamMember } from "@/lib/dal";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { uploadPublicImage } from "@/lib/media";
import { EVENT_TIMEZONE } from "@/lib/events";
import { clockToMinutes, parseDateKey, zonedTimeToUtc } from "@/lib/booking/timezone";
import { toResult, type ActionResult } from "@/lib/action-result";
import { requestWordPressSync, scheduleWordPressSync, wpSyncRequest } from "@/lib/wordpress";
import type { EventCustomField } from "@/lib/supabase/database.types";

// כל הפעולות של לשונית "אירועים". verifyTeamMember בראש כל אחת — Server Action
// הוא endpoint לכל דבר, וההגנה של proxy.ts על הנתיב אינה חלה עליו.

export type EventResult = { ok: true; id?: string } | { ok: false; error: string };
export type UploadResult = { ok: true; url: string } | { ok: false; error: string };

const MIGRATION_HINT =
  "טבלאות האירועים לא קיימות. יש להריץ את supabase/migrations/0024_events.sql ב-SQL editor של Supabase.";

/** הודעה מובנת במקום הקוד הגולמי של PostgREST כשהמיגרציה לא רצה. */
function explain(error: { code?: string; message: string }): string {
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code ?? "")
    ? MIGRATION_HINT
    : error.message;
}

const slugField = z
  .string()
  .trim()
  .min(1, "חובה למלא כתובת לקישור")
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "הכתובת יכולה להכיל אותיות אנגליות קטנות, ספרות ומקפים בלבד");

/**
 * תאריך ושעה נקראים כשעון קיר בישראל ולא כ-UTC: מי שכותב 19:00 מתכוון לשבע
 * בערב אצלו, ובאוגוסט זה 16:00Z ובינואר 17:00Z. אותו נימוק בדיוק כמו בתזמון
 * הניוזלטר.
 */
function startsAtFrom(date: string, time: string): Date | { error: string } {
  const parsed = parseDateKey(date);
  const minutes = clockToMinutes(time);
  if (!parsed || minutes === null) return { error: "תאריך או שעה לא תקינים" };
  return zonedTimeToUtc(parsed.year, parsed.month, parsed.day, minutes, EVENT_TIMEZONE);
}

/** ריק → null. קיבולת ריקה פירושה "בלי הגבלה", לא "אפס מקומות". */
const optionalText = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((value) => value || null);

/** מחיר בשקלים. ריק = לא נקבע, ולכן גם לא נשלח לאתר. */
const priceField = z
  .union([z.coerce.number().min(0).max(1_000_000), z.literal("")])
  .optional()
  .transform((value) => (value === "" || value === undefined ? null : value));

const capacityField = z
  .union([z.coerce.number().int().min(1).max(100_000), z.literal("")])
  .optional()
  .transform((value) => (value === "" || value === undefined ? null : value));

// ── יצירה ──────────────────────────────────────────────────────────────────

const createSchema = z.object({
  name: z.string().trim().min(1, "חובה למלא שם לאירוע").max(160),
  slug: slugField,
  date: z.string().trim().min(1, "חובה לבחור תאריך"),
  time: z.string().trim().min(1, "חובה לבחור שעה"),
  location: optionalText,
  capacity: capacityField,
  grow_link: optionalText,
});

/**
 * יוצרת אירוע עם שדות הבסיס בלבד, ומעבירה מיד לעורך העיצוב.
 *
 * הפיצול הזה מכוון: מי שיוצר אירוע חושב קודם על *מה* ומתי, ורק אחר כך על
 * איך הדף ייראה. טופס אחד עם שלושים שדות היה מבקש את שתי ההחלטות בבת אחת.
 */
export async function createEventAction(
  _state: EventResult | null,
  formData: FormData
): Promise<EventResult> {
  await verifyTeamMember();

  const parsed = createSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    date: formData.get("date"),
    time: formData.get("time"),
    location: formData.get("location") ?? "",
    capacity: formData.get("capacity") ?? "",
    grow_link: formData.get("grow_link") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "הטופס אינו תקין" };
  }

  const startsAt = startsAtFrom(parsed.data.date, parsed.data.time);
  if ("error" in startsAt) return { ok: false, error: startsAt.error };

  const { data, error } = await supabaseAdmin()
    .from("events")
    .insert({
      name: parsed.data.name,
      slug: parsed.data.slug,
      starts_at: startsAt.toISOString(),
      location: parsed.data.location,
      capacity: parsed.data.capacity,
      grow_link: parsed.data.grow_link,
      // נוצר כבוי (ברירת המחדל מ-0050), ולכן באתר הוא נוצר כטיוטה.
      ...wpSyncRequest(),
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "הכתובת הזו כבר תפוסה על ידי אירוע אחר" };
    }
    return { ok: false, error: explain(error) };
  }

  scheduleWordPressSync("event", data.id);

  revalidatePath("/events");
  // ה-redirect מחוץ ל-try ואחרי כל הכתיבות — הוא זורק, וטיפול בו כשגיאה
  // היה מציג "משהו השתבש" על פעולה שהצליחה.
  redirect(`/events/${data.id}/edit`);
}

// ── עורך העיצוב ────────────────────────────────────────────────────────────

const customFieldSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1, "לשדה מותאם חסרה תווית").max(120),
  type: z.enum(["text", "select"]),
  options: z.array(z.string().trim().min(1).max(120)).max(30),
});

const designSchema = z.object({
  // דף ההרשמה
  name: z.string().trim().min(1, "חובה למלא שם לאירוע").max(160),
  subtitle: optionalText,
  form_description: optionalText,
  button_text: z.string().trim().min(1, "לכפתור חייב להיות טקסט").max(80),
  header_image_url: z.union([z.string().url(), z.literal("")]).transform((v) => v || null),
  show_datetime: z.boolean(),
  show_capacity: z.boolean(),
  // דף התודה
  thankyou_title: z.string().trim().min(1, "לעמוד התודה חייבת להיות כותרת").max(160),
  thankyou_text: optionalText,
  thankyou_show_calendar: z.boolean(),
  thankyou_show_image: z.boolean(),
  // שדות הטופס ושדות הבסיס
  custom_fields: z.array(customFieldSchema).max(20),
  date: z.string().trim().min(1, "חובה לבחור תאריך"),
  time: z.string().trim().min(1, "חובה לבחור שעה"),
  location: optionalText,
  capacity: capacityField,
  grow_link: optionalText,
  // מה שמוצג באתר (0050). שעת סיום ריקה = לא נקבעה.
  end_date: z.string().trim().optional().default(""),
  end_time: z.string().trim().optional().default(""),
  price: priceField,
  short_description: z.string().trim().max(300).optional().transform((v) => v || null),
  description: z.string().trim().max(20_000).optional().transform((v) => v || null),
});

export type EventDesignInput = z.input<typeof designSchema>;

/** שמירה אחת לכל שלוש הלשוניות — כפתור "שמור" יחיד, ולא שמירה לכל שדה. */
export async function saveEventDesignAction(
  id: string,
  input: EventDesignInput
): Promise<EventResult> {
  await verifyTeamMember();

  const parsed = designSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "הטופס אינו תקין" };
  }

  const startsAt = startsAtFrom(parsed.data.date, parsed.data.time);
  if ("error" in startsAt) return { ok: false, error: startsAt.error };

  const d = parsed.data;

  // שעת הסיום: שני השדות או אף אחד. תאריך סיום ריק = אותו יום כמו ההתחלה.
  let endsAt: string | null = null;
  if (d.end_time) {
    const ends = startsAtFrom(d.end_date || d.date, d.end_time);
    if ("error" in ends) return { ok: false, error: "תאריך או שעת הסיום אינם תקינים" };
    if (ends.getTime() <= startsAt.getTime()) {
      return { ok: false, error: "שעת הסיום חייבת להיות אחרי שעת ההתחלה" };
    }
    endsAt = ends.toISOString();
  }

  // העמודות נכתבות אחת-אחת ולא בפריסה של parsed.data: date ו-time אינם
  // עמודות אלא הקלט שממנו starts_at נגזר, ופריסה עיוורת הייתה שולחת אותם
  // למסד ונכשלת רק בזמן ריצה.
  const { error } = await supabaseAdmin()
    .from("events")
    .update({
      name: d.name,
      subtitle: d.subtitle,
      form_description: d.form_description,
      button_text: d.button_text,
      header_image_url: d.header_image_url,
      show_datetime: d.show_datetime,
      show_capacity: d.show_capacity,
      thankyou_title: d.thankyou_title,
      thankyou_text: d.thankyou_text,
      thankyou_show_calendar: d.thankyou_show_calendar,
      thankyou_show_image: d.thankyou_show_image,
      custom_fields: d.custom_fields as EventCustomField[],
      starts_at: startsAt.toISOString(),
      location: d.location,
      capacity: d.capacity,
      grow_link: d.grow_link,
      ends_at: endsAt,
      price: d.price,
      short_description: d.short_description,
      description: d.description,
      ...wpSyncRequest(),
    })
    .eq("id", id);

  if (error) return { ok: false, error: explain(error) };

  scheduleWordPressSync("event", id);

  revalidatePath("/events");
  revalidatePath(`/events/${id}`);
  return { ok: true };
}

/**
 * הדלקה וכיבוי. פעיל = דף ההרשמה פתוח *וגם* האירוע מפורסם באתר; כבוי = דף
 * ההרשמה סגור והפוסט חוזר לטיוטה.
 */
export async function toggleEventActiveAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();

    const id = String(formData.get("id") ?? "");
    const active = formData.get("active") === "true";
    if (!id) throw new Error("לא נמצא האירוע");

    const { error } = await supabaseAdmin()
      .from("events")
      .update({ active, ...wpSyncRequest() })
      .eq("id", id);
    if (error) throw new Error(explain(error));

    scheduleWordPressSync("event", id);

    revalidatePath("/events");
    revalidatePath(`/events/${id}`);
  });
}

/** "נסה שוב עכשיו" — לא מחכה לקרון אחרי שגיאה. */
export async function retryEventWordPressSyncAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    const id = String(formData.get("id") ?? "");
    if (!id) throw new Error("לא נמצא האירוע");
    await requestWordPressSync("event", id);
    revalidatePath(`/events/${id}`);
  });
}

export async function uploadEventImageAction(formData: FormData): Promise<UploadResult> {
  await verifyTeamMember();

  const file = formData.get("image");
  if (!(file instanceof File)) return { ok: false, error: "לא נבחר קובץ" };

  try {
    return { ok: true, url: await uploadPublicImage(file, "events") };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── מסך הניהול ─────────────────────────────────────────────────────────────

/**
 * סימון ידני כשילם — הגיבוי לגרואו.
 *
 * כל עוד אין webhook מגרואו (שלב 6), זו הדרך היחידה לסגור את המעגל: בעל
 * העסק רואה תשלום בגרואו ומסמנת כאן. paid_at נכתב רק בפעם הראשונה, כדי
 * שסימון חוזר לא ידחוף את התאריך קדימה.
 */
// ── תזכורות ────────────────────────────────────────────────────────────────

const reminderSchema = z.object({
  event_id: z.string().uuid(),
  template_id: z.string().uuid("צריך לבחור תבנית"),
  basis: z.enum(["event", "purchase"]),
  /**
   * הטופס מבקש מספר חיובי ויחידה, כי "מינוס 1440 דקות" אינו איך שבן אדם
   * חושב על "יום לפני". הסימן נגזר מהבסיס: לפני האירוע, אחרי הרכישה.
   */
  amount: z.coerce.number().int().min(0).max(1000),
  unit: z.enum(["minutes", "hours", "days"]),
});

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440 } as const;

export async function addEventReminderAction(formData: FormData): Promise<EventResult> {
  await verifyTeamMember();

  const parsed = reminderSchema.safeParse({
    event_id: formData.get("event_id"),
    template_id: formData.get("template_id"),
    basis: formData.get("basis"),
    amount: formData.get("amount"),
    unit: formData.get("unit"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "הטופס אינו תקין" };
  }

  const magnitude = parsed.data.amount * UNIT_MINUTES[parsed.data.unit];
  const offset = parsed.data.basis === "event" ? -magnitude : magnitude;

  const { error } = await supabaseAdmin().from("event_reminders").insert({
    event_id: parsed.data.event_id,
    template_id: parsed.data.template_id,
    basis: parsed.data.basis,
    offset_minutes: offset,
  });

  if (error) return { ok: false, error: explain(error) };

  revalidatePath(`/events/${parsed.data.event_id}`);
  return { ok: true };
}

/**
 * שלוש הפעולות הבאות מחזירות ActionResult ולא void.
 *
 * קודם הן בלעו את שגיאת המסד בשקט: הכפתור נלחץ, שום דבר לא קרה, ולא הופיע
 * שום סימן — לא שגיאה ולא הצלחה. זה הווריאנט השקט של אותה תקלה שתוקנה
 * ב-8dbd26d, והגרוע מבין הווריאנטים: ב-throw לפחות מופיע מסך שגיאה גנרי,
 * וכאן לא הופיע דבר. הצגתן מטופלת ב-ActionForm.
 */
export async function deleteEventReminderAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();

    const id = String(formData.get("id") ?? "");
    const eventId = String(formData.get("event_id") ?? "");
    if (!id) throw new Error("לא נמצאה התזכורת למחיקה");

    // cascade מוריד גם את רישומי השליחה. זו מחיקה של הגדרה, לא של היסטוריה
    // שמישהו יצטרך — ומי שכבר קיבלה את התזכורת כבר קיבלה אותה.
    const { error } = await supabaseAdmin().from("event_reminders").delete().eq("id", id);
    if (error) throw new Error(explain(error));

    if (eventId) revalidatePath(`/events/${eventId}`);
  });
}

export async function toggleEventReminderAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();

    const id = String(formData.get("id") ?? "");
    const eventId = String(formData.get("event_id") ?? "");
    const active = formData.get("active") === "true";
    if (!id) throw new Error("לא נמצאה התזכורת");

    const { error } = await supabaseAdmin()
      .from("event_reminders")
      .update({ active })
      .eq("id", id);
    if (error) throw new Error(explain(error));

    if (eventId) revalidatePath(`/events/${eventId}`);
  });
}

export async function markPaidAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();

    const registrationId = String(formData.get("registration_id") ?? "");
    const eventId = String(formData.get("event_id") ?? "");
    if (!registrationId) throw new Error("לא נמצאה ההרשמה לסימון");

    const { error } = await supabaseAdmin()
      .from("event_registrations")
      .update({ stage: "paid", paid_at: new Date().toISOString() })
      .eq("id", registrationId)
      .neq("stage", "paid");
    if (error) throw new Error(explain(error));

    // מקום נתפס — מספר המקומות הפנויים באתר יורד.
    if (eventId) await requestWordPressSync("event", eventId);

    if (eventId) revalidatePath(`/events/${eventId}`);
    revalidatePath("/events");
    revalidatePath("/");
  });
}

// ── מסע המתעניינים ─────────────────────────────────────────────────────────

/**
 * יוצרת את מסע המתעניינים של האירוע, ישירות מדף האירוע.
 *
 * כאן ולא דרך /journeys: הדף מציג את קנבס המסע בתוכו, ולכן יצירה שמעבירה
 * למסך אחר הייתה מוציאה את המשתמש מהמקום שבו הוא בונה אותו. המסע נוצר
 * כבוי — הדלקה היא החלטה נפרדת, אחרי שיש בו כרטיסיות.
 *
 * "עצור כשרוכש" מוגדר מראש לאותו אירוע: מסע שנועד לשכנע להירשם לא צריך
 * להמשיך לשלוח למי שכבר שילם.
 */
export async function createEventJourneyAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();

    const eventId = String(formData.get("event_id") ?? "");
    if (!eventId) throw new Error("חסר מזהה האירוע");

    const db = supabaseAdmin();
    const { data: event, error: eventError } = await db
      .from("events")
      .select("id, name")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) throw new Error(explain(eventError));
    if (!event) throw new Error("האירוע לא נמצא");

    const { error } = await db.from("journeys").insert({
      name: `מתעניינים — ${event.name}`,
      entry_type: "event_interest",
      entry_value: { event_id: event.id },
      stop_on_purchase: { event_id: event.id },
    });
    if (error) throw new Error(error.message);

    revalidatePath(`/events/${eventId}`);
    revalidatePath("/journeys");
  });
}

/**
 * הדלקה וכיבוי של המסע מתוך דף האירוע.
 *
 * עותק של toggleJourneyAction עם ActionResult: שם השגיאה נזרקת, ובפרודקשן
 * היא נבלעת למסך "משהו השתבש" במקום לומר שאי אפשר להדליק מסע ריק.
 */
export async function toggleEventJourneyAction(formData: FormData): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();

    const id = String(formData.get("journey_id") ?? "");
    const eventId = String(formData.get("event_id") ?? "");
    const next = formData.get("active") === "true";
    if (!id) throw new Error("חסר מזהה המסע");

    const db = supabaseAdmin();
    if (next) {
      // מסע בלי כרטיסיות היה מצרף את כולם ומסמן אותם "סיים" בלי לשלוח דבר,
      // וה-unique על (journey_id, contact_id) מונע צירוף חוזר.
      const { count, error } = await db
        .from("journey_steps")
        .select("id", { count: "exact", head: true })
        .eq("journey_id", id);
      if (error) throw new Error(error.message);
      if (!count) throw new Error("קודם מוסיפים למסע לפחות כרטיסייה אחת, ורק אז מפעילים אותו");
    }

    const { error } = await db.from("journeys").update({ active: next }).eq("id", id);
    if (error) throw new Error(error.message);

    if (eventId) revalidatePath(`/events/${eventId}`);
    revalidatePath("/journeys");
    revalidatePath(`/journeys/${id}`);
  });
}
