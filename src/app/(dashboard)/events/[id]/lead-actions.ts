"use server";

import { revalidatePath } from "next/cache";
import { verifyTeamMember } from "@/lib/dal";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { toResult, type ActionResult } from "@/lib/action-result";
import { requestWordPressSync } from "@/lib/wordpress";
import {
  LEAD_STATUS_TONES,
  PARKED_LEAD_STATUSES,
  PAYMENT_METHODS,
  type LeadStatusTone,
  type PaymentMethod,
} from "@/lib/supabase/database.types";

// פעולות הטבלאות של דף האירוע: מתעניינים ונרשמים (0060).
//
// כולן מחזירות ActionResult ולא זורקות — הטבלה היא רכיב לקוח שמעדכן את
// עצמו מיד ושולח לשרת ברקע, ושגיאה צריכה להגיע אליו כטקסט ולא כ-#441.

const MIGRATION_HINT =
  "העמודות החדשות עוד לא קיימות. יש להריץ את supabase/migrations/0060_event_lead_tracking.sql ב-SQL editor של Supabase.";

function explain(error: { code?: string; message: string }): string {
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code ?? "")
    ? MIGRATION_HINT
    : error.message;
}

/** "" → null, וחיתוך לאורך סביר. */
function text(value: unknown, max: number): string | null {
  const s = String(value ?? "").trim().slice(0, max);
  return s || null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

// ── מתעניין ────────────────────────────────────────────────────────────────

export type LeadPatch = {
  lead_status?: string;
  callback_on?: string | null;
  callback_time?: string | null;
  notes?: string | null;
};

/**
 * עדכון שורה של מתעניין: סטטוס, מתי לחזור, ומה עלה בשיחה.
 *
 * מעבר ל"ריטריט הבא" או "לא רלוונטי" עוצר גם את המסע שלו באירוע הזה.
 * הסינון בצירוף (journey-engine) מונע כניסה חדשה, אבל מי שכבר באמצע
 * המסע היה ממשיך לקבל הודעות שכנוע — וזה בדיוק מה שהסימון אומר לא לעשות.
 */
export async function updateLeadAction(
  registrationId: string,
  eventId: string,
  patch: LeadPatch
): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    if (!registrationId) throw new Error("חסר מזהה השורה");

    const update: {
      lead_status?: string;
      callback_on?: string | null;
      callback_time?: string | null;
      notes?: string | null;
    } = {};
    if (patch.lead_status !== undefined) {
      const status = text(patch.lead_status, 40);
      if (!status) throw new Error("סטטוס ריק");
      update.lead_status = status;
    }
    if (patch.callback_on !== undefined) {
      if (patch.callback_on && !DATE_RE.test(patch.callback_on)) throw new Error("תאריך לא תקין");
      update.callback_on = patch.callback_on || null;
    }
    if (patch.callback_time !== undefined) {
      if (patch.callback_time && !TIME_RE.test(patch.callback_time)) throw new Error("שעה לא תקינה");
      update.callback_time = patch.callback_time || null;
    }
    if (patch.notes !== undefined) update.notes = text(patch.notes, 4000);
    if (!Object.keys(update).length) return;

    const db = supabaseAdmin();
    const { data: row, error } = await db
      .from("event_registrations")
      .update(update)
      .eq("id", registrationId)
      .select("contact_id")
      .maybeSingle();
    if (error) throw new Error(explain(error));

    if (row && update.lead_status && PARKED_LEAD_STATUSES.includes(update.lead_status)) {
      await stopEventJourneys(eventId, row.contact_id);
    }

    revalidatePath(`/events/${eventId}`);
  });
}

/** עוצר את הצירופים הפעילים של איש הקשר במסעות המתעניינים של האירוע. */
async function stopEventJourneys(eventId: string, contactId: string): Promise<void> {
  const db = supabaseAdmin();
  const { data: journeys, error } = await db
    .from("journeys")
    .select("id")
    .eq("entry_type", "event_interest")
    .eq("entry_value->>event_id", eventId);
  if (error) throw new Error(error.message);
  const ids = (journeys ?? []).map((j) => j.id);
  if (!ids.length) return;

  const { error: stopError } = await db
    .from("journey_enrollments")
    .update({ state: "stopped_manual" })
    .in("journey_id", ids)
    .eq("contact_id", contactId)
    .eq("state", "active");
  if (stopError) throw new Error(stopError.message);
}

// ── יומן השיחות (0064) ─────────────────────────────────────────────────────

const CALLS_HINT =
  "יומן השיחות עוד לא קיים. יש להריץ את supabase/migrations/0064_lead_calls.sql ב-SQL editor של Supabase.";

function explainCalls(error: { code?: string; message: string }): string {
  return ["42P01", "PGRST205"].includes(error.code ?? "") ? CALLS_HINT : error.message;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * שיחה חדשה ביומן. המזהה נוצר בדפדפן: השורה מוצגת מיד, ובלי לחכות לתשובה
 * אפשר כבר לבטל אותה או לתקן את הטקסט שלה. התאריך והשעה נרשמים כאן.
 */
export async function addLeadCallAction(
  callId: string,
  registrationId: string,
  eventId: string,
  answered: boolean,
  note: string
): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    if (!UUID_RE.test(callId) || !registrationId) throw new Error("חסר מזהה השיחה");
    const body = text(note, 4000);
    if (answered && !body) throw new Error("צריך לכתוב מה עלה בשיחה");

    const { error } = await supabaseAdmin()
      .from("lead_calls")
      .insert({ id: callId, registration_id: registrationId, answered, note: body });
    if (error) throw new Error(explainCalls(error));

    revalidatePath(`/events/${eventId}`);
  });
}

/** תיקון הטקסט של שיחה שכבר נרשמה. התאריך שלה לא זז. */
export async function updateLeadCallAction(callId: string, eventId: string, note: string): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    if (!UUID_RE.test(callId)) throw new Error("חסר מזהה השיחה");
    const { error } = await supabaseAdmin()
      .from("lead_calls")
      .update({ note: text(note, 4000) })
      .eq("id", callId);
    if (error) throw new Error(explainCalls(error));
    revalidatePath(`/events/${eventId}`);
  });
}

/** מחיקת שיחה — ה"ביטול" שאחרי שמירה, למשל "לא ענה" שנלחץ בטעות. */
export async function deleteLeadCallAction(callId: string, eventId: string): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    if (!UUID_RE.test(callId)) throw new Error("חסר מזהה השיחה");
    const { error } = await supabaseAdmin().from("lead_calls").delete().eq("id", callId);
    if (error) throw new Error(explainCalls(error));
    revalidatePath(`/events/${eventId}`);
  });
}

// ── נרשם ───────────────────────────────────────────────────────────────────

function readAmount(value: unknown): number | null {
  const raw = String(value ?? "").replace(/[^\d.]/g, "");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new Error("סכום לא תקין");
  return n;
}

function readMethod(value: unknown): PaymentMethod | null {
  const s = String(value ?? "");
  if (!s) return null;
  if (!(PAYMENT_METHODS as readonly string[]).includes(s)) throw new Error("מקור תשלום לא מוכר");
  return s as PaymentMethod;
}

/**
 * "נרשם": המתעניין עובר לרשימת הנרשמים.
 *
 * בפועל זה השלב 'paid' — אותו שלב שתשלום בגרואו כותב, ולכן גם המסע נעצר
 * מעצמו (stop_on_purchase) וגם מספר המקומות הפנויים באתר יורד. סכום ומקור
 * תשלום לא חובה בשלב הזה; ממלאים אותם בטבלת הנרשמים.
 */
export async function registerLeadAction(
  registrationId: string,
  eventId: string,
  amount: string,
  method: string
): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    if (!registrationId) throw new Error("חסר מזהה השורה");

    const { error } = await supabaseAdmin()
      .from("event_registrations")
      .update({
        stage: "paid",
        paid_at: new Date().toISOString(),
        amount: readAmount(amount),
        payment_method: readMethod(method),
      })
      .eq("id", registrationId);
    if (error) throw new Error(explain(error));

    if (eventId) await requestWordPressSync("event", eventId);
    revalidatePath(`/events/${eventId}`);
    revalidatePath("/events");
  });
}

export type RegistrantPatch = {
  amount?: string;
  payment_method?: string;
  notes?: string | null;
};

/** עדכון שורה ברשימת הנרשמים: סכום, מקור תשלום, הערות. */
export async function updateRegistrantAction(
  registrationId: string,
  eventId: string,
  patch: RegistrantPatch
): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    if (!registrationId) throw new Error("חסר מזהה השורה");

    const update: { amount?: number | null; payment_method?: PaymentMethod | null; notes?: string | null } = {};
    if (patch.amount !== undefined) update.amount = readAmount(patch.amount);
    if (patch.payment_method !== undefined) update.payment_method = readMethod(patch.payment_method);
    if (patch.notes !== undefined) update.notes = text(patch.notes, 4000);
    if (!Object.keys(update).length) return;

    const { error } = await supabaseAdmin()
      .from("event_registrations")
      .update(update)
      .eq("id", registrationId);
    if (error) throw new Error(explain(error));

    revalidatePath(`/events/${eventId}`);
  });
}

// ── רשימת הסטטוסים ─────────────────────────────────────────────────────────

/** הוספה, שינוי שם או צבע. שינוי שם מעדכן גם את כל השורות שנושאות אותו. */
export async function saveLeadStatusAction(
  previousLabel: string | null,
  label: string,
  tone: string
): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    const next = text(label, 40);
    if (!next) throw new Error("צריך לתת לסטטוס שם");
    if (!(LEAD_STATUS_TONES as readonly string[]).includes(tone)) throw new Error("צבע לא מוכר");

    const db = supabaseAdmin();

    if (!previousLabel) {
      const { count } = await db.from("lead_statuses").select("label", { count: "exact", head: true });
      const { error } = await db
        .from("lead_statuses")
        .insert({ label: next, tone: tone as LeadStatusTone, position: count ?? 0 });
      if (error) {
        if (error.code === "23505") throw new Error("כבר יש סטטוס בשם הזה");
        throw new Error(explain(error));
      }
    } else {
      const { data: existing, error: findError } = await db
        .from("lead_statuses")
        .select("fixed")
        .eq("label", previousLabel)
        .maybeSingle();
      if (findError) throw new Error(explain(findError));
      if (!existing) throw new Error("הסטטוס לא נמצא");
      if (existing.fixed && next !== previousLabel) {
        throw new Error("את השם של הסטטוס הזה אי אפשר לשנות — המערכת נשענת עליו");
      }

      const { error } = await db
        .from("lead_statuses")
        .update({ label: next, tone: tone as LeadStatusTone })
        .eq("label", previousLabel);
      if (error) {
        if (error.code === "23505") throw new Error("כבר יש סטטוס בשם הזה");
        throw new Error(explain(error));
      }
      if (next !== previousLabel) {
        const { error: moveError } = await db
          .from("event_registrations")
          .update({ lead_status: next })
          .eq("lead_status", previousLabel);
        if (moveError) throw new Error(moveError.message);
      }
    }

    revalidatePath("/events/[id]", "page");
  });
}

/**
 * מחיקת סטטוס מהרשימה. מי שנושא אותו נשאר איתו — כטקסט חופשי — ולא חוזר
 * בשקט ל"ליד חדש": זה היה מוחק מידע שגיא הזין.
 */
export async function deleteLeadStatusAction(label: string): Promise<ActionResult> {
  return toResult(async () => {
    await verifyTeamMember();
    const db = supabaseAdmin();
    const { data: existing, error: findError } = await db
      .from("lead_statuses")
      .select("fixed")
      .eq("label", label)
      .maybeSingle();
    if (findError) throw new Error(explain(findError));
    if (existing?.fixed) throw new Error("את הסטטוס הזה אי אפשר למחוק — המערכת נשענת עליו");

    const { error } = await db.from("lead_statuses").delete().eq("label", label);
    if (error) throw new Error(explain(error));

    revalidatePath("/events/[id]", "page");
  });
}
