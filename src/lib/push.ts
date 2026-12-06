import "server-only";

import webpush from "web-push";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * התראות לטלפון (Web Push) — מה שמקפיץ "מתעניין חדש" על המסך גם כשהאפליקציה
 * סגורה.
 *
 * כל מכשיר שאישר התראות (הגדרות → התראות) נשמר ב-push_subscriptions. כאן
 * שולחים לכולם. אייפון מקבל התראות רק מאפליקציה שהותקנה למסך הבית (iOS 16.4+),
 * לא מספארי רגיל.
 *
 * שלושה משתני סביבה, נוצרו פעם אחת (npx web-push generate-vapid-keys):
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY — גם לדפדפן, כדי להירשם
 *   VAPID_PRIVATE_KEY            — שרת בלבד
 *   VAPID_SUBJECT                — mailto: של בעל המערכת; אפל דורשת אותו
 * בלעדיהם הפונקציה לא עושה כלום ולא נכשלת: התראה היא תוספת, ואסור שתפיל
 * קליטת ליד.
 */

export type PushPayload = {
  title: string;
  body: string;
  /** לאן לפתוח בלחיצה על ההתראה */
  url: string;
};

function configured(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!pub || !priv || !subject) return false;
  webpush.setVapidDetails(subject, pub, priv);
  return true;
}

export type PushReport = { devices: number; sent: number; errors: string[] };

/**
 * שולח לכל המכשירים. לא זורק לעולם — כישלון נרשם ללוג ומוחזר בדוח, כדי
 * שהתראת הבדיקה תוכל לומר מה קרה במקום "נשלח" עיוור.
 * מכשיר שהכתובת שלו כבר לא קיימת (404/410: האפליקציה הוסרה, ההרשאה בוטלה)
 * נמחק, כדי שלא ננסה אותו שוב בכל ליד.
 */
export async function sendPushToTeam(payload: PushPayload): Promise<PushReport> {
  const report: PushReport = { devices: 0, sent: 0, errors: [] };
  try {
    if (!configured()) {
      console.warn("[push] מפתחות VAPID חסרים — התראה לא נשלחה");
      report.errors.push("מפתחות ההתראות חסרים בשרת");
      return report;
    }
    const db = supabaseAdmin();
    const { data: subs, error } = await db.from("push_subscriptions").select("endpoint, p256dh, auth");
    if (error) {
      console.error("[push] קריאת המכשירים נכשלה:", error.message);
      report.errors.push(`קריאת המכשירים נכשלה: ${error.message}`);
      return report;
    }
    report.devices = subs?.length ?? 0;
    const body = JSON.stringify(payload);
    await Promise.all(
      (subs ?? []).map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            body,
            { TTL: 60 * 60 * 24, urgency: "high" }
          );
          report.sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
            report.errors.push("מכשיר שכבר לא רשום הוסר");
          } else {
            console.error("[push] שליחה נכשלה:", status, (err as Error).message);
            report.errors.push(`שליחה נכשלה (${status ?? "?"}): ${(err as Error).message}`);
          }
        }
      })
    );
  } catch (err) {
    console.error("[push] שגיאה:", (err as Error).message);
    report.errors.push((err as Error).message);
  }
  return report;
}

/** ההתראה על מתעניין חדש — אותו נוסח מכל מקור. */
export async function notifyNewLead(name: string, where: string, url: string): Promise<void> {
  await sendPushToTeam({
    title: "מתעניין חדש",
    body: `${name.trim() || "ללא שם"} · ${where}`,
    url,
  });
}
