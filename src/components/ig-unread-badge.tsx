"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { igUnreadCountAction } from "@/app/(dashboard)/instagram/actions";
import { IG_UNREAD_EVENT } from "@/app/(dashboard)/instagram/client";

/**
 * המספר שליד "אינסטגרם" בסרגל: כמה הודעות לא נקראו.
 *
 * רכיב לקוח ולא שאילתה בפריסה: הפריסה לא מתרנדרת מחדש בין מסכים, ו-await
 * בה היה מעכב כל לחיצה במערכת (ר' layout.tsx). כאן הספירה רצה אחרי שהמסך
 * כבר צויר — במעבר מסך, כשחוזרים לאפליקציה, וכשנפתחה שיחה שלא נקראה.
 */
export function IgUnreadBadge() {
  const pathname = usePathname();
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      igUnreadCountAction()
        .then((n) => alive && setCount(n))
        .catch(() => {});
    refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(IG_UNREAD_EVENT, refresh);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(IG_UNREAD_EVENT, refresh);
    };
  }, [pathname]);

  if (!count) return null;
  return (
    <span
      className="ms-auto min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 text-[var(--on-primary)]"
      style={{ backgroundColor: "var(--primary)" }}
      aria-label={`${count} הודעות שלא נקראו`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
