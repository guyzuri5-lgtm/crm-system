"use server";

import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyTeamMember } from "@/lib/dal";
import { sendPushToTeam } from "@/lib/push";
import type { ActionResult } from "@/lib/action-result";

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** שומר את המכשיר הזה כמקבל התראות. אותו מכשיר שוב = עדכון, לא כפילות. */
export async function saveSubscriptionAction(raw: unknown, userAgent: string): Promise<ActionResult> {
  const { userId } = await verifyTeamMember();
  const parsed = subscriptionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "פרטי המכשיר לא תקינים. נסה שוב." };

  const { error } = await supabaseAdmin()
    .from("push_subscriptions")
    .upsert(
      {
        endpoint: parsed.data.endpoint,
        user_id: userId,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        user_agent: userAgent.slice(0, 300),
      },
      { onConflict: "endpoint" }
    );
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") {
      return {
        ok: false,
        error: "טבלת ההתראות לא קיימת. יש להריץ את supabase/migrations/0063_push_subscriptions.sql ב-SQL editor של Supabase.",
      };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function removeSubscriptionAction(endpoint: string): Promise<ActionResult> {
  await verifyTeamMember();
  const { error } = await supabaseAdmin().from("push_subscriptions").delete().eq("endpoint", endpoint);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * התראת ניסיון לכל המכשירים — כדי לראות שזה עובד בלי לחכות לליד אמיתי.
 *
 * ממתינה 5 שניות לפני השליחה: באייפון התראה לא קופצת כשהאפליקציה עצמה
 * פתוחה על המסך, ולכן צריך זמן לצאת למסך הבית. מחזירה מה קרה בפועל.
 */
export async function sendTestPushAction(): Promise<
  { ok: true; devices: number; sent: number; errors: string[] } | { ok: false; error: string }
> {
  await verifyTeamMember();
  await new Promise((r) => setTimeout(r, 5000));
  const report = await sendPushToTeam({
    title: "בדיקה מה-CRM",
    body: "ההתראות עובדות. כך ייראה מתעניין חדש.",
    url: "/events",
  });
  return { ok: true, ...report };
}
