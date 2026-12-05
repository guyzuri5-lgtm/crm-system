import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  type Journey,
  type JourneyEdge,
  type JourneyStep,
  type MessageTemplate,
} from "@/lib/supabase/database.types";
import { EventJourneyView } from "./event-journey-view";
import { TemplateLibrary, type CopySource } from "@/components/template-library";
import {
  loadTemplateCatalog,
  placeholdersFor,
  scopeTemplates,
  type TemplateCatalog,
  type TemplateOwner,
} from "@/lib/template-scope";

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
export async function EventJourney({ eventId, eventName }: { eventId: string; eventName: string }) {
  const db = supabaseAdmin();
  const owner: TemplateOwner = { eventId, courseId: null };

  // התבניות של האירוע לא תלויות במסע, ולכן נשלפות באותו גל עם המסע עצמו.
  const [{ data: journeysRaw, error }, catalog, eventsRes, coursesRes] = await Promise.all([
    db
      .from("journeys")
      .select("*")
      .eq("entry_type", "event_interest")
      .eq("entry_value->>event_id", eventId)
      .order("created_at", { ascending: false }),
    loadTemplateCatalog(),
    db.from("events").select("id, name").order("starts_at", { ascending: false }),
    db.from("courses").select("id, name").order("name"),
  ]);
  if (error) throw error;

  const journeys = (journeysRaw ?? []) as Journey[];
  const journey = journeys[0];

  const library = (usedIds: string[]) => (
    <TemplateLibrary
      templates={scopeTemplates(catalog, owner, usedIds)}
      owner={owner}
      ownerLabel={eventName}
      placeholders={placeholdersFor(owner)}
      copySources={copySources(catalog, eventId, eventsRes.data ?? [], coursesRes.data ?? [])}
    />
  );

  if (!journey) {
    return (
      <div className="flex flex-col gap-4">
        <EventJourneyView eventId={eventId} journey={null} />
        {library([])}
      </div>
    );
  }

  // גל שני: הכרטיסיות, החצים ומי עומד איפה — תלויים במזהה המסע.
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

  const usedIds = steps.map((s) => s.template_id);

  return (
    <div className="flex flex-col gap-4">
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
      templates={scopeTemplates(catalog, owner, usedIds)}
      scope={{ ...owner, label: eventName, placeholders: placeholdersFor(owner) }}
      edges={edges.map((e) => ({
        id: e.id,
        fromId: e.from_step_id,
        toId: e.to_step_id,
        condition: e.condition,
      }))}
    />
    {library(usedIds)}
    </div>
  );
}

/** אירועים וקורסים אחרים שיש להם תבניות, להעתקה לאירוע הזה. */
function copySources(
  catalog: TemplateCatalog,
  eventId: string,
  events: { id: string; name: string }[],
  courses: { id: string; name: string }[]
): CopySource[] {
  if (!catalog.migrated) return [];
  const pick = (match: (t: (typeof catalog.all)[number]) => boolean) =>
    catalog.all.filter(match).map((t) => ({ id: t.id, name: t.name, channel: t.channel }));
  return [
    ...events
      .filter((e) => e.id !== eventId)
      .map((e) => ({ label: e.name, templates: pick((t) => t.event_id === e.id) })),
    ...courses.map((c) => ({ label: `קורס: ${c.name}`, templates: pick((t) => t.course_id === c.id) })),
  ].filter((s) => s.templates.length > 0);
}

export function EventJourneySkeleton() {
  return (
    <section className="card">
      <h2 className="font-medium">מסע למתעניינים</h2>
      <div className="mt-3 h-64 animate-pulse rounded-lg bg-[var(--surface-sunken)]" />
    </section>
  );
}
