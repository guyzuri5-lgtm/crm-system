"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  makeTemplateYoutubeThumbAction,
  uploadTemplateImageAction,
} from "@/app/(dashboard)/templates/actions";
import {
  parseEmailBody,
  renderEmailHtml,
  serializeEmailBlocks,
  youtubeId,
  type EmailBlock,
} from "@/lib/email-blocks";

/**
 * עורך הקטעים של נוסח מייל: טקסט, תמונה, כפתור וסרטון יוטיוב.
 *
 * הערך החיצוני הוא עדיין מחרוזת אחת (message_templates.body) — הקטעים
 * נשמרים בתוכה כשורות סימון (src/lib/email-blocks.ts). מצב העורך הוא רשימת
 * הקטעים, והמחרוזת נגזרת ממנה בכל שינוי. הכיוון ההפוך קורה פעם אחת, בפתיחה:
 * פירוק מחדש בכל הקשה היה מוחק קטע טקסט ריק שזה עתה נוסף.
 */

type Keyed = EmailBlock & { key: string };

let counter = 0;
const nextKey = () => `b${++counter}`;

/** ערכים לדוגמה בתצוגה המקדימה. מציין שאינו כאן נשאר כפי שהוא, וזה מכוון. */
const SAMPLE: Record<string, string> = {
  first_name: "דני",
  full_name: "דני כהן",
  email: "dani@example.com",
  phone: "050-1234567",
};

function sample(text: string): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => SAMPLE[key] ?? all);
}

const ADDERS: { type: EmailBlock["type"]; label: string }[] = [
  { type: "text", label: "+ טקסט" },
  { type: "image", label: "+ תמונה" },
  { type: "button", label: "+ כפתור" },
  { type: "youtube", label: "+ סרטון יוטיוב" },
];

const TITLES: Record<EmailBlock["type"], string> = {
  text: "טקסט",
  image: "תמונה",
  button: "כפתור",
  youtube: "סרטון יוטיוב",
};

function emptyBlock(type: EmailBlock["type"]): EmailBlock {
  switch (type) {
    case "text":
      return { type, text: "" };
    case "image":
      return { type, url: "", alt: "" };
    case "button":
      return { type, label: "", url: "" };
    case "youtube":
      return { type, videoId: "", caption: "" };
  }
}

export function EmailBlocksEditor({
  initialBody,
  placeholders,
  onChange,
}: {
  initialBody: string;
  placeholders: string[];
  onChange: (body: string) => void;
}) {
  const [blocks, setBlocks] = useState<Keyed[]>(() => {
    const parsed = parseEmailBody(initialBody);
    return (parsed.length ? parsed : [emptyBlock("text")]).map((b) => ({ ...b, key: nextKey() }));
  });
  const [error, setError] = useState<string | null>(null);
  const [uploading, startUpload] = useTransition();
  const textRefs = useRef(new Map<string, HTMLTextAreaElement>());
  /** סרטונים שהתמונה שלהם (עם כפתור הפליי) עוד נבנית בשרת. */
  const [thumbsPending, setThumbsPending] = useState<string[]>([]);
  // התשובה על התמונה מגיעה אחרי רינדור אחר, ו-commit שנקרא ממנה צריך את
  // הקטעים של עכשיו — לא את אלה שהיו כשהקישור הודבק.
  const latest = useRef(blocks);

  function commit(next: Keyed[]) {
    latest.current = next;
    setBlocks(next);
    onChange(serializeEmailBlocks(next));
  }

  /**
   * קישור חדש לסרטון: המזהה נשמר מיד, והתמונה עם כפתור הפליי נבנית ברקע.
   * נכתבת רק לקטע שעדיין מחזיק את אותו סרטון.
   */
  function setVideo(key: string, videoId: string) {
    patch(key, { videoId, thumbUrl: undefined });
    if (!videoId) return;

    setThumbsPending((current) => [...current, videoId]);
    void Promise.resolve()
      .then(() => makeTemplateYoutubeThumbAction(videoId))
      .catch((err: unknown) => ({
        ok: false as const,
        error: err instanceof Error ? err.message : String(err),
      }))
      .then((result) => {
        setThumbsPending((current) => current.filter((id) => id !== videoId));
        if (!result.ok) {
          setError(`תמונת הסרטון: ${result.error}`);
          return;
        }
        commit(
          latest.current.map((b) =>
            b.key === key && b.type === "youtube" && b.videoId === videoId
              ? { ...b, thumbUrl: result.url }
              : b
          )
        );
      });
  }

  function patch(key: string, values: Partial<EmailBlock>) {
    commit(latest.current.map((b) => (b.key === key ? ({ ...b, ...values } as Keyed) : b)));
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  }

  function add(type: EmailBlock["type"]) {
    commit([...blocks, { ...emptyBlock(type), key: nextKey() }]);
  }

  function insertPlaceholder(key: string, placeholder: string) {
    const block = blocks.find((b) => b.key === key);
    if (block?.type !== "text") return;
    const el = textRefs.current.get(key);
    const token = `{{${placeholder}}}`;
    const start = el?.selectionStart ?? block.text.length;
    const end = el?.selectionEnd ?? block.text.length;
    patch(key, { text: block.text.slice(0, start) + token + block.text.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function upload(key: string, file: File) {
    const data = new FormData();
    data.append("image", file);
    setError(null);
    startUpload(async () => {
      const result = await uploadTemplateImageAction(data);
      if (result.ok) patch(key, { url: result.url });
      else setError(result.error);
    });
  }

  const previewHtml = useMemo(
    () => renderEmailHtml(sample(serializeEmailBlocks(blocks))),
    [blocks]
  );

  return (
    <div className="@container">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @3xl:items-start">
        <div className="flex flex-col gap-3">
          <span className="text-sm font-medium">נוסח</span>

          {blocks.map((block, index) => (
            <div
              key={block.key}
              className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-1">
                <span className="text-xs font-semibold">{TITLES[block.type]}</span>
                <div className="flex items-center">
                  <IconButton label="הזזה למעלה" disabled={index === 0} onClick={() => move(index, -1)}>
                    ↑
                  </IconButton>
                  <IconButton
                    label="הזזה למטה"
                    disabled={index === blocks.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </IconButton>
                  <IconButton
                    label="מחיקת הקטע"
                    disabled={blocks.length === 1}
                    onClick={() => commit(blocks.filter((b) => b.key !== block.key))}
                  >
                    ✕
                  </IconButton>
                </div>
              </div>

              <div className="flex flex-col gap-2 p-3">
                {block.type === "text" && (
                  <>
                    <textarea
                      ref={(el) => {
                        if (el) textRefs.current.set(block.key, el);
                        else textRefs.current.delete(block.key);
                      }}
                      className="input"
                      rows={4}
                      value={block.text}
                      onChange={(e) => patch(block.key, { text: e.target.value })}
                      placeholder={"היי {{first_name}}, ...\nשורה ריקה = פסקה חדשה."}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {placeholders.map((p) => (
                        <button
                          key={p}
                          type="button"
                          dir="ltr"
                          onClick={() => insertPlaceholder(block.key, p)}
                          className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-sunken)] px-2 py-0.5 text-xs text-[var(--muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                        >
                          {`{{${p}}}`}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {block.type === "image" && (
                  <div className="flex flex-wrap items-start gap-3">
                    {block.url ? (
                      <Image
                        src={block.url}
                        alt={block.alt || "תמונה במייל"}
                        width={160}
                        height={106}
                        // כתובת שמורה יכולה להגיע ממארח שאינו ברשימת next.config
                        // (תבנית ישנה, הדבקה ידנית). בלי אופטימיזציה אין רשימה.
                        unoptimized
                        className="h-[72px] w-[108px] rounded-lg object-cover"
                      />
                    ) : null}
                    <div className="flex min-w-48 flex-1 flex-col gap-2">
                      <label className="btn-ghost self-start">
                        {uploading ? "מעלה…" : block.url ? "החלפת תמונה" : "בחירת תמונה מהמחשב"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          className="sr-only"
                          disabled={uploading}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) upload(block.key, file);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <input
                        className="input"
                        value={block.alt}
                        onChange={(e) => patch(block.key, { alt: e.target.value })}
                        placeholder="תיאור קצר של התמונה"
                      />
                      <span className="text-xs text-[var(--subtle)]">
                        התיאור מופיע למי שהמייל שלו לא מציג תמונות. JPG, PNG, WEBP או GIF, עד 5MB.
                      </span>
                    </div>
                  </div>
                )}

                {block.type === "button" && (
                  <div className="grid gap-2 @md:grid-cols-2">
                    <label className="field-label">
                      מה כתוב על הכפתור
                      <input
                        className="input"
                        value={block.label}
                        onChange={(e) => patch(block.key, { label: e.target.value })}
                        placeholder="להרשמה לריטריט"
                      />
                    </label>
                    <label className="field-label">
                      לאן הוא מוביל
                      <input
                        className="input"
                        dir="ltr"
                        value={block.url}
                        onChange={(e) => patch(block.key, { url: e.target.value.trim() })}
                        placeholder="https://..."
                      />
                    </label>
                    {block.url && !/^https?:\/\//i.test(block.url) && (
                      <p className="text-xs text-[var(--danger)] @md:col-span-2">
                        הכתובת צריכה להתחיל ב-https://, אחרת הכפתור לא יופיע במייל.
                      </p>
                    )}
                  </div>
                )}

                {block.type === "youtube" && (
                  <div className="grid gap-2 @md:grid-cols-2">
                    <label className="field-label">
                      קישור לסרטון
                      <input
                        className="input"
                        dir="ltr"
                        defaultValue={
                          block.videoId ? `https://www.youtube.com/watch?v=${block.videoId}` : ""
                        }
                        placeholder="https://youtu.be/..."
                        onChange={(e) => {
                          const id = youtubeId(e.target.value) ?? "";
                          if (id !== block.videoId) setVideo(block.key, id);
                        }}
                      />
                    </label>
                    <label className="field-label">
                      כיתוב מתחת (לא חובה)
                      <input
                        className="input"
                        value={block.caption}
                        onChange={(e) => patch(block.key, { caption: e.target.value })}
                      />
                    </label>
                    {!block.videoId && (
                      <p className="text-xs text-[var(--subtle)] @md:col-span-2">
                        מדביקים קישור מיוטיוב. במייל תופיע תמונה של הסרטון עם כפתור פליי, ולחיצה עליה פותחת אותו.
                      </p>
                    )}
                    {thumbsPending.includes(block.videoId) && (
                      <p className="text-xs text-[var(--subtle)] @md:col-span-2">
                        מכין את התמונה עם כפתור הפליי…
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-[var(--border-strong)] bg-[var(--surface-sunken)] p-2.5">
            <span className="text-xs text-[var(--subtle)]">הוספה:</span>
            {ADDERS.map((a) => (
              <button
                key={a.type}
                type="button"
                onClick={() => add(a.type)}
                className="rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1 text-sm hover:border-[var(--primary)] hover:text-[var(--primary)]"
              >
                {a.label}
              </button>
            ))}
          </div>

          {error && (
            <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>
          )}
        </div>

        <div className="flex flex-col gap-2 @3xl:sticky @3xl:top-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">כך זה יגיע לתיבה</span>
            <span className="pill">שם לדוגמה: דני</span>
          </div>
          <MailPreview html={previewHtml} />
        </div>
      </div>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-md text-sm text-[var(--subtle)] hover:bg-[var(--surface)] hover:text-[var(--foreground)] disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/**
 * המייל עצמו, בתוך iframe: אותו HTML שנשלח, בלי שהעיצוב של המערכת ידלוף
 * פנימה או החוצה. הגובה נמדד אחרי כל טעינה, כדי שלא יהיה גלילה בתוך גלילה.
 */
function MailPreview({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(320);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const measure = () => {
      const doc = frame.contentDocument;
      if (doc?.body) setHeight(Math.max(200, doc.documentElement.scrollHeight));
    };
    frame.addEventListener("load", measure);
    // תמונות נטענות אחרי ה-load של המסמך כשהן מגיעות מהמטמון בסדר אחר.
    const timer = window.setTimeout(measure, 600);
    return () => {
      frame.removeEventListener("load", measure);
      window.clearTimeout(timer);
    };
  }, [html]);

  return (
    <iframe
      ref={ref}
      title="תצוגה מקדימה של המייל"
      srcDoc={html}
      sandbox="allow-same-origin"
      className="w-full rounded-xl border border-[var(--border)]"
      style={{ height }}
    />
  );
}
