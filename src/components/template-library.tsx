"use client";

import { useState, useTransition } from "react";
import { TemplateEditor } from "@/components/template-editor";
import { copyTemplatesAction, removeTemplateAction } from "@/app/(dashboard)/templates/actions";
import { splitVariants } from "@/lib/message-variants";
import { emailBodyPreviewText } from "@/lib/email-blocks";

/**
 * רשימת התבניות של מקום אחד — אירוע או קורס (0061).
 *
 * יושבת מתחת לקנבס של המסע: רואים את כל הנוסחים של האירוע במקום אחד,
 * עורכים ויוצרים בלי לעבור לעמוד התבניות, ומעתיקים מאירוע קודם כשפותחים
 * ריטריט חדש.
 */

export interface LibraryTemplate {
  id: string;
  name: string;
  channel: string;
  subject: string | null;
  body: string;
  owned: boolean;
  cards: number;
  locked: boolean;
}

export interface CopySource {
  label: string;
  templates: { id: string; name: string; channel: string }[];
}

export function TemplateLibrary({
  templates,
  owner,
  ownerLabel,
  placeholders,
  copySources,
  title,
  note,
  newLabel,
}: {
  templates: LibraryTemplate[];
  owner: { eventId: string | null; courseId: string | null };
  ownerLabel: string;
  placeholders: string[];
  copySources: CopySource[];
  /** כותרת במקום "התבניות של ...". */
  title?: string;
  /** שורת ההסבר שמתחת לכותרת. */
  note?: string;
  /** הכותרת של תיבת היצירה, במקום "תבנית חדשה ל...". */
  newLabel?: string;
}) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);

  const q = query.trim();
  const visible = templates.filter((t) => !q || t.name.includes(q) || t.body.includes(q));

  return (
    <section className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{title ?? `התבניות של ${ownerLabel}`}</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {note ?? "רק התבניות של המקום הזה. תבניות של אירועים וקורסים אחרים לא מופיעות כאן ולא בכרטיסיות."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {templates.length > 3 && (
            <input
              className="input w-52"
              placeholder="חיפוש תבנית"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {copySources.length > 0 && (
            <button type="button" className="btn-ghost" onClick={() => setCopying((v) => !v)}>
              העתקה מאירוע אחר
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setCreating(true);
              setEditingId(null);
            }}
          >
            + תבנית
          </button>
        </div>
      </div>

      {copying && (
        <CopyPanel owner={owner} ownerLabel={ownerLabel} sources={copySources} onDone={() => setCopying(false)} />
      )}

      {creating && (
        <div className="mt-4 rounded-xl border-2 border-dashed border-[var(--primary)] bg-[var(--primary-soft)] p-4">
          <p className="mb-3 text-sm font-semibold">{newLabel ?? `תבנית חדשה ל${ownerLabel}`}</p>
          <TemplateEditor
            owner={owner}
            placeholders={placeholders}
            onSaved={() => setCreating(false)}
            onCancel={() => setCreating(false)}
          />
        </div>
      )}

      {templates.length === 0 && !creating ? (
        <div className="mt-4 rounded-xl border-2 border-dashed border-[var(--border-strong)] p-6 text-center text-sm text-[var(--muted)]">
          <p>{title ? "עוד אין תבניות כאן." : `עוד אין תבניות ל${ownerLabel}.`}</p>
          <button type="button" className="btn-primary mt-3" onClick={() => setCreating(true)}>
            יצירת התבנית הראשונה
          </button>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((t) =>
            editingId === t.id ? (
              <div
                key={t.id}
                className="rounded-xl border-2 border-[var(--primary)] bg-[var(--surface)] p-4 md:col-span-2 xl:col-span-3"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <ChannelPill channel={t.channel} />
                  <DeleteButton template={t} onDeleted={() => setEditingId(null)} />
                </div>
                <TemplateEditor
                  template={t}
                  owner={owner}
                  placeholders={placeholders}
                  onSaved={() => setEditingId(null)}
                  onCancel={() => setEditingId(null)}
                />
              </div>
            ) : (
              <TemplateCard key={t.id} template={t} onEdit={() => setEditingId(t.id)} />
            )
          )}
          {q && visible.length === 0 && (
            <p className="text-sm text-[var(--subtle)]">אין תבנית שמתאימה לחיפוש.</p>
          )}
        </div>
      )}
    </section>
  );
}

function ChannelPill({ channel }: { channel: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        channel === "email"
          ? "bg-[var(--nav-blue-soft)] text-[var(--nav-blue)]"
          : "bg-[var(--ok-soft)] text-[var(--ok)]"
      }`}
    >
      {channel === "email" ? "מייל" : "וואטסאפ"}
    </span>
  );
}

function TemplateCard({ template: t, onEdit }: { template: LibraryTemplate; onEdit: () => void }) {
  const variants = t.channel === "whatsapp" ? splitVariants(t.body) : [emailBodyPreviewText(t.body)];
  return (
    <div className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium">{t.name}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {!t.owned && (
            <span className="pill" title="תבנית כללית שכרטיסייה במסע הזה משתמשת בה">
              כללית
            </span>
          )}
          <ChannelPill channel={t.channel} />
        </div>
      </div>
      {t.subject && <p className="mt-1 text-xs text-[var(--muted)]">כותרת: {t.subject}</p>}
      <p className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap text-[var(--muted)]">{variants[0]}</p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        <span className="text-xs text-[var(--subtle)]">
          {t.cards ? (t.cards === 1 ? "בכרטיסייה אחת" : `ב-${t.cards} כרטיסיות`) : "לא בשימוש"}
          {variants.length > 1 && ` · ${variants.length} גרסאות`}
        </span>
        <button type="button" className="btn-ghost" onClick={onEdit}>
          עריכה
        </button>
      </div>
    </div>
  );
}

function DeleteButton({ template, onDeleted }: { template: LibraryTemplate; onDeleted: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (template.locked) {
    return <span className="text-xs text-[var(--subtle)]">בשימוש — אי אפשר למחוק</span>;
  }
  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-xs text-[var(--danger)]">{error}</span>}
      <button
        type="button"
        className="btn-danger"
        disabled={pending}
        onClick={() => {
          if (!confirm(`למחוק את התבנית "${template.name}"?`)) return;
          setError(null);
          startTransition(async () => {
            const result = await removeTemplateAction(template.id);
            if (result.ok) onDeleted();
            else setError(result.error);
          });
        }}
      >
        מחיקה
      </button>
    </div>
  );
}

function CopyPanel({
  owner,
  ownerLabel,
  sources,
  onDone,
}: {
  owner: { eventId: string | null; courseId: string | null };
  ownerLabel: string;
  sources: CopySource[];
  onDone: () => void;
}) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(sources[0]?.templates.map((t) => t.id)));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const source = sources[sourceIndex];

  function choose(index: number) {
    setSourceIndex(index);
    setPicked(new Set(sources[index]?.templates.map((t) => t.id)));
  }

  return (
    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--background)] p-4">
      <p className="text-sm font-semibold">העתקת תבניות מאירוע אחר</p>
      <p className="text-xs text-[var(--subtle)]">
        נוצר עותק נפרד ל{ownerLabel}. עריכה של העותק לא משנה את המקור.
      </p>
      <select className="input w-auto self-start" value={sourceIndex} onChange={(e) => choose(Number(e.target.value))}>
        {sources.map((s, i) => (
          <option key={s.label + i} value={i}>
            {s.label} ({s.templates.length})
          </option>
        ))}
      </select>
      <div className="flex flex-col gap-1.5">
        {source?.templates.map((t) => (
          <label key={t.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={picked.has(t.id)}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.target.checked) next.add(t.id);
                else next.delete(t.id);
                setPicked(next);
              }}
            />
            {t.name}
            <ChannelPill channel={t.channel} />
          </label>
        ))}
      </div>
      {error && <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={pending || picked.size === 0}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const result = await copyTemplatesAction([...picked], owner);
              if (result.ok) onDone();
              else setError(result.error);
            });
          }}
        >
          {pending ? "מעתיק…" : `העתק ${picked.size === 1 ? "תבנית אחת" : `${picked.size} תבניות`}`}
        </button>
        <button type="button" className="btn-ghost" onClick={onDone} disabled={pending}>
          ביטול
        </button>
      </div>
    </div>
  );
}
