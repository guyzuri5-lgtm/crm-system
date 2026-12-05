import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  type Journey,
  type JourneyEdge,
  type JourneyStep,
  type MessageTemplate,
} from "@/lib/supabase/database.types";
import { EventJourneyView } from "./event-journey-view";

/**
 * מסע המתעניינים של האירוע, עם הקנבס עצמו — לא קישור אליו.
 *
 * זה מחליף את כרטיס "תזכורות וואטסאפ": כל מה שנשלח למי שנרשם עובר דרך
 * מסעות, ומנגנון שליחה שני לאותו קהל היה רק מקום נוסף לשכוח מה כבר יוצא.
 *
 * המסע מזוהה לפי הכניסה שלו (event_interest על האירוע הזה) ולא לפי שדה
 * באירוע: כך גם מסע שנוצר קודם ממסך המסעות מופיע כאן, בלי שיוך נוסף.
 * אם יש יותר מאחד, האחרון שנוצר מוצג והשאר מקושרים.
 */
export async function EventJourney({ eventId }: { eventId: string }) {
  const db = supabaseAdmin();

  const { data: journeysRaw, error } = await db
    .from("journeys")
    .select("*")
    .eq("entry_type", "event_interest")
    .eq("entry_value->>event_id", eventId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const journeys = (journeysRaw ?? []) as Journey[];
  const journey = journeys[0];

  if (!journey) return <EventJourneyView eventId={eventId} journey={null} />;

  // גל אחד: הכרטיסיות, החצים, התבניות ומי עומד איפה.
  const [stepsRes, edgesRes, templatesRes, activeRes] = await Promise.all([
    db.from("journey_steps").select("*").eq("journey_id", journey.id).order("created_at"),
    db.from("journey_edges").select("*").eq("journey_id", journey.id).order("priority", { ascending: true }),
    db.from("message_templates").select("*").order("name"),
    db
      .from("journey_enrollments")
      .select("current_step_id")
      .eq("journey_id", journey.id)
      .eq("state", "active"),
  ]);
  if (stepsRes.error) throw stepsRes.error;
  if (edgesRes.error) throw edgesRes.error;
  if (templatesRes.error) throw templatesRes.error;

  const steps = (stepsRes.data ?? []) as JourneyStep[];
  const edges = (edgesRes.data ?? []) as JourneyEdge[];
  const templates = (templatesRes.data ?? []) as MessageTemplate[];
  const templateById = new Map(templates.map((t) => [t.id, t]));

  const standingByStep = new Map<string, number>();
  for (const row of activeRes.data ?? []) {
    if (row.current_step_id) {
      standingByStep.set(row.current_step_id, (standingByStep.get(row.current_step_id) ?? 0) + 1);
    }
  }
  const totalActive = activeRes.data?.length ?? 0;

  return (
    <EventJourneyView
      eventId={eventId}
      journey={{ id: journey.id, name: journey.name, active: journey.active }}
      totalActive={totalActive}
      otherJourneys={journeys.slice(1).map((j) => ({ id: j.id, name: j.name }))}
      savedEntry={
        typeof journey.entry_pos_x === "number" && typeof journey.entry_pos_y === "number"
          ? { x: journey.entry_pos_x, y: journey.entry_pos_y }
          : null
      }
      nodes={steps.map((s) => ({
        id: s.id,
        x: s.pos_x,
        y: s.pos_y,
        label: s.label,
        templateId: s.template_id,
        templateName: templateById.get(s.template_id)?.name ?? "תבנית חסרה",
        channel: s.channel,
        waitDays: s.wait_days,
        relativeAtMinutes: s.relative_at_minutes,
        offsetMinutes: s.offset_minutes,
        timing: s.timing,
        dayOffset: s.day_offset,
        dayAtMinutes: s.day_at_minutes,
        preview: templateById.get(s.template_id)?.body?.slice(0, 120),
        standing: standingByStep.get(s.id) ?? 0,
      }))}
      templates={templates.map((t) => ({
        id: t.id,
        name: t.name,
        channel: t.channel,
        body: t.body,
        metaTemplateName: t.meta_template_name,
        metaStatus: t.meta_status,
      }))}
      edges={edges.map((e) => ({
        id: e.id,
        fromId: e.from_step_id,
        toId: e.to_step_id,
        condition: e.condition,
      }))}
    />
  );
}

export function EventJourneySkeleton() {
  return (
    <section className="card">
      <h2 className="font-medium">מסע למתעניינים</h2>
      <div className="mt-3 h-64 animate-pulse rounded-lg bg-[var(--surface-sunken)]" />
    </section>
  );
}
