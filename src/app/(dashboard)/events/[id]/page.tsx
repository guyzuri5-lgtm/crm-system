import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { verifyTeamMember } from "@/lib/dal";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { assertEventsMigrated, countStages, EVENT_TIMEZONE, getEventById, spotsLeft } from "@/lib/events";
import { formatDateTime } from "@/lib/booking/timezone";
import type {
  Contact,
  EventCustomField,
  EventStage,
  LeadStatus,
  PaymentMethod,
} from "@/lib/supabase/database.types";
import { CopyLink } from "../../booking/copy-link";
import { CopyEmbed } from "@/components/copy-embed";
import { EventJourney, EventJourneySkeleton } from "./event-journey";
import { EventBoard, type BoardCall, type BoardLead, type BoardRegistrant } from "./event-board";
import { WebsiteSyncCard } from "@/components/website-sync-card";
import { retryEventWordPressSyncAction, toggleEventActiveAction } from "../actions";

export const dynamic = "force-dynamic";

type RegistrationRow = {
  id: string;
  stage: EventStage;
  created_at: string;
  answers: Record<string, string> | null;
  lead_status: string;
  callback_on: string | null;
  callback_time: string | null;
  notes: string | null;
  amount: number | null;
  payment_method: PaymentMethod | null;
  contacts: Pick<Contact, "id" | "full_name" | "phone"> | null;
};

// ── תשובות הטופס ────────────────────────────────────────────────────────────
//
// answers מגיע משני מקורות: טופס לידים במטא (המפתח הוא השאלה עצמה, עם קווים
// תחתונים במקום רווחים) ודף ההרשמה של האירוע (המפתח הוא EventCustomField.key).
// השדות הבסיסיים — שם, טלפון, מייל — כבר מוצגים בעמודות משלהם.

const SKIPPED_ANSWER_KEYS = new Set([
  "full_name",
  "first_name",
  "last_name",
  "name",
  "phone",
  "phone_number",
  "email",
  "inbox_url",
]);

/** תוויות קצרות לשאלות שגיא שואל שוב ושוב. שאלה אחרת מקבלת את תחילתה. */
const SHORT_LABELS: [RegExp, string][] = [
  [/לינה|חלל משותף/, "לינה משותפת"],
  [/פנוי|בתאריך/, "פנוי בתאריכים"],
];

const clean = (t: string) => t.replace(/_/g, " ").replace(/\s+/g, " ").trim();

function formAnswers(answers: Record<string, string> | null, fields: EventCustomField[]): BoardLead["answers"] {
  const labelByKey = new Map(fields.map((f) => [f.key, f.label]));
  return Object.entries(answers ?? {})
    .filter(([key, value]) => !SKIPPED_ANSWER_KEYS.has(key) && String(value ?? "").trim())
    .map(([key, value]) => {
      const question = labelByKey.get(key) ?? clean(key);
      const short = SHORT_LABELS.find(([re]) => re.test(question))?.[1];
      const label = short ?? (question.length > 22 ? `${question.slice(0, 20)}…` : question);
      return { label, question, answer: clean(String(value)) };
    });
}

/** "5.12 · 08:33" בשעון ישראל. בשרת — רכיב הלקוח היה מציג בשעון של הדפדפן. */
function enteredAt(iso: string): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: EVENT_TIMEZONE }).format(date);
  const time = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EVENT_TIMEZONE }).format(date);
  return `${day} · ${time}`;
}

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
  await verifyTeamMember();
  const { id } = await params;

  const event = await getEventById(id);
  if (!event) notFound();

  const db = supabaseAdmin();
  const [counts, { data, error }, { data: statusesRaw, error: statusesError }] = await Promise.all([
    countStages(event.id),
    db
      .from("event_registrations")
      .select(
        "id, stage, created_at, answers, lead_status, callback_on, callback_time, notes, amount, payment_method, contacts(id, full_name, phone)"
      )
      .eq("event_id", event.id)
      .order("created_at", { ascending: false })
      .returns<RegistrationRow[]>(),
    db.from("lead_statuses").select("*").order("position"),
  ]);

  // יומן השיחות (0064). שאילתה נפרדת ולא embed: אם הטבלה עוד לא קיימת, הדף
  // ממשיך לעבוד כמו קודם ורק מציג מה להריץ.
  const { data: callsRaw, error: callsError } = await db
    .from("lead_calls")
    .select("id, registration_id, answered, note, created_at, event_registrations!inner(event_id)")
    .eq("event_registrations.event_id", event.id)
    .order("created_at")
    .returns<{ id: string; registration_id: string; answered: boolean; note: string | null; created_at: string }[]>();
  const callsMissing = !!callsError && ["42P01", "PGRST205", "PGRST200"].includes(callsError.code ?? "");
  if (callsError && !callsMissing) throw callsError;
  const callsByLead = new Map<string, BoardCall[]>();
  for (const c of callsRaw ?? []) {
    const list = callsByLead.get(c.registration_id) ?? [];
    list.push({ id: c.id, answered: c.answered, note: c.note ?? "", at: c.created_at });
    callsByLead.set(c.registration_id, list);
  }

  assertEventsMigrated(error);
  if (error) {
    // 42703 = עמודה חסרה: 0060 עוד לא רץ. הודעה שאומרת מה לעשות, ולא קריסה.
    if (error.code === "42703") {
      throw new Error(
        "העמודות החדשות של מעקב המתעניינים עוד לא קיימות. יש להריץ את supabase/migrations/0060_event_lead_tracking.sql ב-SQL editor של Supabase."
      );
    }
    throw error;
  }
  if (statusesError) throw statusesError;

  const rows = data ?? [];
  const left = spotsLeft(event, counts.paid);

  const leads: BoardLead[] = rows
    .filter((r) => r.stage !== "paid")
    .map((r) => ({
      id: r.id,
      contactId: r.contacts?.id ?? "",
      name: r.contacts?.full_name || r.contacts?.phone || "ללא שם",
      phone: r.contacts?.phone ?? null,
      status: r.lead_status,
      callbackOn: r.callback_on,
      callbackTime: r.callback_time,
      notes: r.notes ?? "",
      calls: callsByLead.get(r.id) ?? [],
      answers: formAnswers(r.answers, event.custom_fields),
      enteredAt: enteredAt(r.created_at),
    }));

  // הנרשמים לפי סדר ההרשמה — הראשון שנרשם למעלה, כמו רשימת משתתפים
  const registrants: BoardRegistrant[] = rows
    .filter((r) => r.stage === "paid")
    .reverse()
    .map((r) => ({
      id: r.id,
      contactId: r.contacts?.id ?? "",
      name: r.contacts?.full_name || r.contacts?.phone || "ללא שם",
      phone: r.contacts?.phone ?? null,
      amount: r.amount === null ? "" : String(Number(r.amount)),
      method: r.payment_method ?? "",
      notes: r.notes ?? "",
    }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title">{event.name}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {formatDateTime(new Date(event.starts_at), EVENT_TIMEZONE)}
            {event.location ? ` · ${event.location}` : ""}
            {left === 0 ? " · מלא" : left !== null ? ` · נותרו ${left} מקומות` : ""}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <CopyLink path={`/event/${event.slug}`} label="העתקת לינק ההרשמה" />
          <CopyEmbed slug={event.slug} fieldCount={event.custom_fields.length} />
          <Link href={`/events/${event.id}/edit`} className="btn-secondary">
            עיצוב הדף
          </Link>
        </div>
      </div>

      <WebsiteSyncCard
        id={event.id}
        noun="האירוע"
        active={event.active}
        sync={event}
        toggleAction={toggleEventActiveAction}
        retryAction={retryEventWordPressSyncAction}
      />

      <EventBoard
        eventId={event.id}
        initialLeads={leads}
        initialRegistrants={registrants}
        initialStatuses={(statusesRaw ?? []) as LeadStatus[]}
        callsMissing={callsMissing}
        journey={
          <Suspense fallback={<EventJourneySkeleton />}>
            <EventJourney eventId={event.id} eventName={event.name} />
          </Suspense>
        }
      />
    </div>
  );
}
