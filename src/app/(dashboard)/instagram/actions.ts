"use server";

import { revalidatePath } from "next/cache";
import { verifyTeamMember } from "@/lib/dal";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendReply } from "@/lib/instagram/dm";
import type { ActionResult } from "@/lib/action-result";

/** סך ההודעות שלא נקראו — למונה שליד "אינסטגרם" בסרגל. */
export async function igUnreadCountAction(): Promise<number> {
  await verifyTeamMember();
  const { data, error } = await supabaseAdmin().from("ig_threads").select("unread_count").gt("unread_count", 0);
  if (error) return 0; // המונה הוא תוספת; טבלה חסרה (0065 לא רצה) לא מפילה את הסרגל
  return (data ?? []).reduce((sum, row) => sum + row.unread_count, 0);
}

/** נקרא כשהשיחה נפתחת על המסך — מרכיב לקוח, כדי ש-prefetch של קישור לא יסמן. */
export async function igMarkReadAction(igsid: string): Promise<void> {
  await verifyTeamMember();
  await supabaseAdmin().from("ig_threads").update({ unread_count: 0 }).eq("igsid", igsid).gt("unread_count", 0);
}

export async function igSendReplyAction(formData: FormData): Promise<ActionResult> {
  await verifyTeamMember();
  const igsid = String(formData.get("igsid") ?? "");
  const body = String(formData.get("body") ?? "");
  if (!igsid) return { ok: false, error: "השיחה לא נמצאה" };
  const result = await sendReply(igsid, body);
  if (result.ok) revalidatePath("/instagram");
  return result;
}
