import type { CSSProperties } from "react";
import Link from "next/link";
import { JOURNEY_ENTRY_LABELS } from "@/lib/supabase/database.types";
import { ActionForm } from "@/components/action-form";
import {
  JourneyCanvas,
  type CanvasEdge,
  type CanvasNode,
  type CanvasTemplate,
  type TemplateScope,
} from "../../journeys/[id]/canvas";
import { createEventJourneyAction, toggleEventJourneyAction } from "../actions";

/**
 * התצוגה של מסע המתעניינים, בלי גישה למסד. נפרדת מ-EventJourney כדי שאפשר
 * יהיה לרנדר אותה עם נתוני דוגמה (רתמת הרינדור) — הדף עצמו מאחורי התחברות.
 */
export function EventJourneyView({
  eventId,
  journey,
  totalActive = 0,
  otherJourneys = [],
  savedEntry = null,
  nodes = [],
  templates = [],
  scope,
  edges = [],
}: {
  eventId: string;
  journey: { id: string; name: string; active: boolean } | null;
  totalActive?: number;
  otherJourneys?: { id: string; name: string }[];
  savedEntry?: { x: number; y: number } | null;
  nodes?: CanvasNode[];
  templates?: CanvasTemplate[];
  scope?: TemplateScope;
  edges?: CanvasEdge[];
}) {
  if (!journey) {
    return (
      <section className="card flex flex-col items-start gap-3">
        <div>
          <h2 className="font-medium">מסע למתעניינים</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            עוד אין לאירוע מסע. כל מי שנרשם ועדיין לא שילם — כולל לידים מטופס במטא —
            ייכנס אליו, ויפסיק לקבל הודעות ברגע שישלם.
          </p>
        </div>
        <ActionForm action={createEventJourneyAction}>
          <input type="hidden" name="event_id" value={eventId} />
          <button type="submit" className="btn-primary">
            יצירת מסע למתעניינים
          </button>
        </ActionForm>
      </section>
    );
  }

  return (
    <section className="card">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">מסע למתעניינים</h2>
            <span
              className="pill"
              style={
                journey.active
                  ? ({ "--pill-color": "var(--ok)", "--pill-bg": "var(--ok-soft)" } as CSSProperties)
                  : undefined
              }
            >
              {journey.active ? "פעיל" : "כבוי"}
            </span>
            {totalActive > 0 && <span className="pill">{totalActive} במסע כרגע</span>}
          </div>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {journey.name} · נכנסים: {JOURNEY_ENTRY_LABELS.event_interest}. מוסיפים כרטיסייה
            בכפתור שעל הלוח, ומחברים כרטיסיות בלחיצה על הנקודה שבקצה.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/journeys/${journey.id}`} className="btn-ghost">
            פתיחה במסך המסע
          </Link>
          <ActionForm action={toggleEventJourneyAction}>
            <input type="hidden" name="journey_id" value={journey.id} />
            <input type="hidden" name="event_id" value={eventId} />
            <input type="hidden" name="active" value={String(!journey.active)} />
            <button type="submit" className={journey.active ? "btn-secondary" : "btn-primary"}>
              {journey.active ? "כיבוי המסע" : "הפעלת המסע"}
            </button>
          </ActionForm>
        </div>
      </div>

      {journey.active && (
        <p className="mb-3 rounded-lg bg-[var(--ok-soft)] px-3 py-2 text-sm text-[var(--ok)]">
          המסע פעיל ושולח הודעות אמיתיות. שינוי בכרטיסיות משפיע גם על מי שכבר באמצע.
        </p>
      )}

      <JourneyCanvas
        journeyId={journey.id}
        bookingEntry={false}
        entryLabel={JOURNEY_ENTRY_LABELS.event_interest}
        savedEntry={savedEntry}
        nodes={nodes}
        templates={templates}
        scope={scope ?? { eventId, courseId: null, label: null, placeholders: [] }}
        edges={edges}
      />

      {otherJourneys.length > 0 && (
        <p className="mt-3 text-xs text-[var(--subtle)]">
          לאירוע יש עוד {otherJourneys.length} מסעות:{" "}
          {otherJourneys.map((j, i) => (
            <span key={j.id}>
              {i > 0 && " · "}
              <Link href={`/journeys/${j.id}`} className="hover:underline">
                {j.name}
              </Link>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
