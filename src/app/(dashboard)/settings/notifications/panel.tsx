"use client";

import { useEffect, useState, useTransition } from "react";
import { removeSubscriptionAction, saveSubscriptionAction, sendTestPushAction } from "./actions";

/**
 * הפעלת התראות על המכשיר שממנו פותחים את המסך.
 *
 * ההרשאה נשאלת רק בלחיצה: דפדפנים (ובמיוחד אייפון) מסרבים לבקש אותה בלי
 * פעולה של המשתמש. באייפון זה עובד רק מהאפליקציה שהותקנה למסך הבית — בספארי
 * רגיל אין בכלל PushManager, ולכן המסך מסביר את זה במקום כפתור שלא יעבוד.
 */

type State = "loading" | "unsupported" | "ios-browser" | "denied" | "off" | "on";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export function NotificationsPanel({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone =
        matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "ios-browser" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        setState("denied");
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })();
  }, []);

  function enable() {
    setMessage(null);
    startTransition(async () => {
      try {
        if (!publicKey) {
          setMessage({ text: "מפתחות ההתראות עוד לא הוגדרו בשרת.", error: true });
          return;
        }
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        const reg = await registration();
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          }));
        const result = await saveSubscriptionAction(sub.toJSON(), navigator.userAgent);
        if (!result.ok) {
          setMessage({ text: result.error, error: true });
          return;
        }
        setState("on");
        setMessage({ text: "ההתראות הופעלו במכשיר הזה." });
      } catch (err) {
        setMessage({ text: `ההפעלה נכשלה: ${(err as Error).message}`, error: true });
      }
    });
  }

  function disable() {
    setMessage(null);
    startTransition(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removeSubscriptionAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
      setMessage({ text: "ההתראות כובו במכשיר הזה." });
    });
  }

  function test() {
    setMessage({ text: "עוד 5 שניות נשלחת התראה. צא עכשיו למסך הבית — באייפון היא לא קופצת כשהאפליקציה פתוחה." });
    startTransition(async () => {
      const r = await sendTestPushAction();
      if (!r.ok) {
        setMessage({ text: r.error, error: true });
      } else if (r.errors.length || r.sent === 0) {
        setMessage({
          text: `נשלח ל-${r.sent} מתוך ${r.devices} מכשירים. ${r.errors.join(" · ")}`,
          error: true,
        });
      } else {
        setMessage({ text: `התראת בדיקה נשלחה ל-${r.sent} ${r.sent === 1 ? "מכשיר" : "מכשירים"}.` });
      }
    });
  }

  return (
    <section className="card flex flex-col gap-4">
      <div>
        <h2 className="card-title">התראה על מתעניין חדש</h2>
        <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
          בכל פעם שמישהו משאיר פרטים — בטופס באתר או בטופס לידים במטא — תקפוץ התראה בטלפון, גם
          כשהאפליקציה סגורה. לחיצה עליה פותחת את האירוע. ההפעלה היא לכל מכשיר בנפרד: מפעילים
          מהטלפון שבו רוצים לקבל אותן.
        </p>
      </div>

      {state === "loading" && <p className="text-sm text-[var(--muted)]">בודק את המכשיר…</p>}

      {state === "ios-browser" && (
        <p className="rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-sm leading-relaxed">
          באייפון התראות עובדות רק מהאפליקציה שהותקנה למסך הבית, לא מספארי. פתח את ה-CRM מהאייקון
          במסך הבית, ואז חזור למסך הזה.
        </p>
      )}

      {state === "unsupported" && (
        <p className="rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-sm leading-relaxed">
          הדפדפן הזה לא תומך בהתראות. בטלפון — פתח את ה-CRM מהאפליקציה שבמסך הבית.
        </p>
      )}

      {state === "denied" && (
        <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm leading-relaxed text-[var(--danger)]">
          ההתראות נחסמו במכשיר הזה. כדי לאפשר אותן: הגדרות הטלפון ← התראות ← CRM ← לאפשר
          התראות. אחר כך חזור למסך הזה.
        </p>
      )}

      {state === "off" && (
        <div>
          <button type="button" className="btn-primary" onClick={enable} disabled={pending}>
            {pending ? "מפעיל…" : "הפעלת התראות במכשיר הזה"}
          </button>
        </div>
      )}

      {state === "on" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-[var(--ok)]">✓ פעיל במכשיר הזה</span>
          <button type="button" className="btn-secondary" onClick={test} disabled={pending}>
            שליחת התראת בדיקה
          </button>
          <button type="button" className="btn-ghost" onClick={disable} disabled={pending}>
            כיבוי
          </button>
        </div>
      )}

      {message && (
        <p className={`text-sm ${message.error ? "text-[var(--danger)]" : "text-[var(--muted)]"}`}>{message.text}</p>
      )}
    </section>
  );
}
