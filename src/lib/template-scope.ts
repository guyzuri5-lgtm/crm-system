import "server-only";

import { supabaseAdmin } from "@/lib/supabase/admin";
import type { MessageTemplate } from "@/lib/supabase/database.types";
import { BOOKING_PLACEHOLDERS, CONTACT_PLACEHOLDERS, EVENT_PLACEHOLDERS } from "@/lib/templates";

/**
 * למי שייכת תבנית — אירוע, קורס, או אף אחד (כללית). נוסף ב-0061.
 *
 * מסע של ריטריט מציג רק את התבניות של הריטריט. בלי זה כל מסע הציג את כל
 * התבניות במערכת, וככל שנוספו אירועים וקורסים היה קשה יותר למצוא את הנכונה.
 */
export interface TemplateOwner {
  eventId: string | null;
  courseId: string | null;
}

export const GENERAL_OWNER: TemplateOwner = { eventId: null, courseId: null };

/** הבעלים נגזר מהכניסה של המסע: מסע של אירוע מקבל את תבניות האירוע. */
export function ownerOfJourney(entryValue: { event_id?: string; course_id?: string } | null): TemplateOwner {
  if (entryValue?.event_id) return { eventId: entryValue.event_id, courseId: null };
  if (entryValue?.course_id) return { eventId: null, courseId: entryValue.course_id };
  return GENERAL_OWNER;
}

export function isOwnedBy(t: Pick<MessageTemplate, "event_id" | "course_id">, owner: TemplateOwner) {
  return (t.event_id ?? null) === owner.eventId && (t.course_id ?? null) === owner.courseId;
}

/** תבנית אחרי שנקבע אם היא שייכת למקום שמציג אותה, ובכמה כרטיסיות היא נמצאת. */
export interface ScopedTemplate {
  id: string;
  name: string;
  channel: string;
  subject: string | null;
  body: string;
  /** false = תבנית כללית או של מקום אחר, שמופיעה כאן רק כי כרטיסייה כבר משתמשת בה. */
  owned: boolean;
  /** בכמה כרטיסיות, בכל המסעות. עריכה משנה את כולן. */
  cards: number;
  /** מסע, כלל או תזכורת מחזיקים בה — אי אפשר למחוק. */
  locked: boolean;
}

/** כל התבניות, ובכמה מקומות כל אחת נמצאת. לא תלוי במקום — אפשר לשלוף בגל אחד עם השאר. */
export interface TemplateCatalog {
  all: MessageTemplate[];
  cards: Map<string, number>;
  locked: Set<string>;
  /** false = 0061 עוד לא רצה, ואין עמודות בעלים. */
  migrated: boolean;
}

export async function loadTemplateCatalog(): Promise<TemplateCatalog> {
  const db = supabaseAdmin();

  const [templatesRes, stepsRes, rulesRes, remindersRes] = await Promise.all([
    db.from("message_templates").select("*").order("name"),
    db.from("journey_steps").select("template_id"),
    db.from("automation_rules").select("action_template_id"),
    db.from("event_reminders").select("template_id"),
  ]);
  if (templatesRes.error) throw templatesRes.error;
  if (stepsRes.error) throw stepsRes.error;
  if (rulesRes.error) throw rulesRes.error;

  const all = (templatesRes.data ?? []) as MessageTemplate[];
  const cards = new Map<string, number>();
  for (const s of stepsRes.data ?? []) cards.set(s.template_id, (cards.get(s.template_id) ?? 0) + 1);
  const locked = new Set<string>([
    ...cards.keys(),
    ...(rulesRes.data ?? []).map((r) => r.action_template_id),
    // טבלה שעוד לא נוצרה אינה סיבה להפיל את המסך.
    ...(remindersRes.error ? [] : (remindersRes.data ?? []).map((r) => r.template_id)),
  ]);

  return { all, cards, locked, migrated: all.length === 0 || "event_id" in all[0] };
}

/**
 * התבניות שמקום מסוים מציג: אלה ששייכות לו, ועוד כל תבנית שכרטיסייה שלו
 * כבר משתמשת בה (usedIds). בלי התוספת, כרטיסייה ישנה שמצביעה על תבנית
 * כללית הייתה נפתחת בלי שום תבנית מסומנת.
 *
 * לפני ש-0061 רצה אין עמודות בעלים. אז מוחזרות כל התבניות, כמו קודם, במקום
 * שהמסך ייפול או יתרוקן.
 */
export function scopeTemplates(
  catalog: TemplateCatalog,
  owner: TemplateOwner,
  usedIds: string[] = []
): ScopedTemplate[] {
  const used = new Set(usedIds);
  return catalog.all
    .filter((t) => !catalog.migrated || isOwnedBy(t, owner) || used.has(t.id))
    .map((t) => ({
      id: t.id,
      name: t.name,
      channel: t.channel,
      subject: t.subject,
      body: t.body,
      owned: !catalog.migrated || isOwnedBy(t, owner),
      cards: catalog.cards.get(t.id) ?? 0,
      locked: catalog.locked.has(t.id),
    }));
}

/** המציינים שיש להם ערך במקום הזה. מציין של פגישה במסע של ריטריט היה נשאר ריק. */
export function placeholdersFor(owner: TemplateOwner, bookingEntry = false): string[] {
  if (owner.eventId) return [...CONTACT_PLACEHOLDERS, ...EVENT_PLACEHOLDERS];
  if (owner.courseId) return [...CONTACT_PLACEHOLDERS];
  return bookingEntry ? [...CONTACT_PLACEHOLDERS, ...BOOKING_PLACEHOLDERS] : [...CONTACT_PLACEHOLDERS];
}
