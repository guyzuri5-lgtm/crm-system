"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { igMarkReadAction, igSendReplyAction } from "./actions";

/** אירוע בדפדפן שאומר למונה בסרגל לספור מחדש. */
export const IG_UNREAD_EVENT = "ig-unread-changed";

/** מסמן את השיחה כנקראה ברגע שהיא באמת על המסך. */
export function MarkRead({ igsid, unread }: { igsid: string; unread: number }) {
  useEffect(() => {
    if (!unread) return;
    igMarkReadAction(igsid).then(() => window.dispatchEvent(new Event(IG_UNREAD_EVENT)));
  }, [igsid, unread]);
  return null;
}

export function IgReplyBox({ igsid, hoursLeft }: { igsid: string; hoursLeft: number }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (hoursLeft <= 0) {
    return (
      <p className="rounded-xl bg-[var(--background)] px-3 py-2.5 text-sm text-[var(--muted)]">
        עברו 24 שעות מההודעה האחרונה שלו, ואינסטגרם לא מאפשר לענות מכאן. אפשר לענות מהאפליקציה.
      </p>
    );
  }

  function submit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await igSendReplyAction(formData);
      if (result.ok) formRef.current?.reset();
      else setError(result.error);
    });
  }

  return (
    <form ref={formRef} action={submit} className="flex flex-col gap-2">
      <input type="hidden" name="igsid" value={igsid} />
      <div className="flex items-end gap-2">
        <textarea
          name="body"
          rows={1}
          required
          disabled={pending}
          placeholder="כתוב תשובה..."
          className="input max-h-32 min-h-[42px] flex-1 resize-y"
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" disabled={pending} className="btn-primary shrink-0">
          {pending ? "שולח..." : "שלח"}
        </button>
      </div>
      <p className="text-xs text-[var(--subtle)]">
        אפשר לענות מכאן עוד {hoursLeft === 1 ? "שעה" : `${hoursLeft} שעות`}.
      </p>
      {error && (
        <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>
      )}
    </form>
  );
}
