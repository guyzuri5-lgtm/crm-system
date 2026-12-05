"use client";

import { useRef, useState, useTransition } from "react";
import { saveTemplateAction } from "@/app/(dashboard)/templates/actions";
import { splitVariants } from "@/lib/message-variants";
import { EmailBlocksEditor } from "@/components/email-blocks-editor";

/**
 * עורך התבנית האחד — יצירה ועריכה, מכל מקום במערכת (0061).
 *
 * נפתח מתוך כרטיסייה במסע, מרשימת התבניות שבדף האירוע ומעמוד התבניות.
 * אין כאן <form> בכוונה: בתוך כרטיסייה העורך יושב בתוך הטופס של הכרטיסייה,
 * וטופס בתוך טופס אינו חוקי ב-HTML — הדפדפן היה שולח את הטופס החיצוני.
 * מאותה סיבה לשדות אין name: הם לא אמורים להישלח עם הכרטיסייה.
 */

export interface EditableTemplate {
  id: string;
  name: string;
  channel: string;
  subject: string | null;
  body: string;
  /** בכמה כרטיסיות התבנית נמצאת. עריכה משנה את כולן. */
  cards: number;
}

export function TemplateEditor({
  template,
  owner,
  placeholders,
  onSaved,
  onCancel,
  saveLabel,
  usageHere = 0,
}: {
  /** קיימת = עריכה. בלי = יצירה. */
  template?: EditableTemplate;
  /** לאן שייכת תבנית חדשה. בעריכה הבעלים לא משתנה. */
  owner: { eventId: string | null; courseId: string | null };
  placeholders: string[];
  onSaved?: (id: string) => void;
  onCancel?: () => void;
  saveLabel?: string;
  /** כמה מהכרטיסיות של התבנית הן הכרטיסייה שממנה עורכים (0 או 1), לניסוח האזהרה. */
  usageHere?: number;
}) {
  const isNew = !template;
  const [name, setName] = useState(template?.name ?? "");
  const [channel, setChannel] = useState(template?.channel ?? "whatsapp");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const dirty =
    isNew ||
    name !== template.name ||
    body !== template.body ||
    (subject ?? "") !== (template.subject ?? "");

  function insert(placeholder: string) {
    const el = bodyRef.current;
    const token = `{{${placeholder}}}`;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function save() {
    if (pending) return;
    setError(null);
    const data = new FormData();
    if (template) data.set("id", template.id);
    data.set("name", name);
    data.set("channel", channel);
    data.set("subject", subject ?? "");
    data.set("body", body);
    if (owner.eventId) data.set("event_id", owner.eventId);
    if (owner.courseId) data.set("course_id", owner.courseId);
    startTransition(async () => {
      const result = await saveTemplateAction(data);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
      onSaved?.(result.id);
    });
  }

  const others = (template?.cards ?? 0) - usageHere;
  const variantCount = channel === "whatsapp" ? splitVariants(body).length : 1;

  return (
    <div
      className="flex flex-col gap-3"
      onClick={(e) => e.stopPropagation()}
      // Enter בשדה השם היה שולח את הטופס של הכרטיסייה שמסביב, ולא את התבנית.
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="field-label min-w-48 flex-1">
          שם התבנית
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="תזכורת יום לפני"
            maxLength={80}
          />
        </label>
        {isNew && (
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">ערוץ</span>
            <div role="group" aria-label="ערוץ" className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] p-1">
              {(["whatsapp", "email"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={channel === c}
                  onClick={() => setChannel(c)}
                  className={`min-h-8 rounded-lg px-3 text-sm font-medium transition-colors ${
                    channel === c
                      ? "bg-[var(--surface)] text-[var(--foreground)] shadow-[var(--shadow-1)] ring-1 ring-[var(--border-strong)]"
                      : "text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {c === "email" ? "מייל" : "וואטסאפ"}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {channel === "email" && (
        <label className="field-label">
          כותרת המייל
          <input className="input" value={subject ?? ""} onChange={(e) => setSubject(e.target.value)} />
        </label>
      )}

      {channel === "email" ? (
        // מייל: קטעים של טקסט, תמונה, כפתור וסרטון, עם תצוגה של מה שיגיע לתיבה.
        // וואטסאפ נשאר תיבת טקסט אחת — תמונות וקישורים מסכנים מספר בחימום.
        <EmailBlocksEditor initialBody={body} placeholders={placeholders} onChange={setBody} />
      ) : (
        <>
          <label className="field-label">
            נוסח
            <textarea
              ref={bodyRef}
              className="input"
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={"היי {{first_name}}, ..."}
            />
          </label>

          <div className="flex flex-wrap gap-1.5">
            {placeholders.map((p) => (
              <button
                key={p}
                type="button"
                dir="ltr"
                onClick={() => insert(p)}
                className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-sunken)] px-2 py-0.5 text-xs text-[var(--muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
              >
                {`{{${p}}}`}
              </button>
            ))}
          </div>
        </>
      )}

      {channel === "whatsapp" && (
        <p className="text-xs leading-relaxed text-[var(--subtle)]">
          {variantCount > 1 && <strong className="font-semibold">{variantCount} גרסאות — בכל שליחה נבחרת אחת באקראי. </strong>}
          כדאי לכתוב 2–3 גרסאות לאותה הודעה, ובין גרסה לגרסה שורה עם שלושה מקפים (---), כדי שלא ייצאו עשרות הודעות זהות.
        </p>
      )}

      {others > 0 && (
        <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-xs leading-relaxed text-[var(--warn)]">
          {usageHere
            ? `התבנית נמצאת גם ב-${others === 1 ? "כרטיסייה נוספת" : `${others} כרטיסיות נוספות`}. השמירה משנה את כולן.`
            : `התבנית נמצאת ${others === 1 ? "בכרטיסייה אחת" : `ב-${others} כרטיסיות`}. השמירה משנה את כולן, גם למי שכבר באמצע המסע.`}
        </p>
      )}

      {error && (
        <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" disabled={pending || !dirty} onClick={save}>
          {pending ? "שומר…" : (saveLabel ?? (isNew ? "צור תבנית" : "שמור נוסח"))}
        </button>
        {onCancel && (
          <button type="button" className="btn-ghost" onClick={onCancel} disabled={pending}>
            ביטול
          </button>
        )}
        {saved && <span className="text-xs font-medium text-[var(--ok)]">נשמר ✓</span>}
      </div>
    </div>
  );
}
