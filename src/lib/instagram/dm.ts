import "server-only";

import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendPushToTeam } from "@/lib/push";
import { graphToken, igUserId, GraphError } from "@/lib/content/ig/graph";
import { apiKey, BASE, redact, zget } from "@/lib/content/zernio";
import { describe, notificationFor, replyWindowLeft, type IgEvent } from "./pure/parse";
import { commentNotification, type IgComment } from "./pure/zernio";

/**
 * הודעות ותגובות מאינסטגרם: שמירה, התראה ותשובה.
 *
 * הדרך הראשית היא Zernio (/api/webhooks/zernio): משם מגיעות ההודעות והתגובות,
 * ודרכו נשלחת תשובה. השם והתמונה מגיעים איתן.
 *
 * /api/webhooks/instagram (ישירות ממטא) נשאר כדרך חלופית, ורק הוא צריך את
 * שליפת הפרופיל שלמטה: טוקן של *הדף* שחשבון האינסטגרם מחובר אליו, שנגזר
 * מ-INSTAGRAM_GRAPH_TOKEN ודורש instagram_manage_messages.
 */

const GRAPH = "https://graph.facebook.com/v23.0";

let pageCache: { id: string; token: string; at: number } | null = null;

async function graph<T>(path: string, init: { method?: string; params?: Record<string, string>; body?: unknown; token: string }): Promise<T> {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(init.params ?? {})) url.searchParams.set(k, v);
  url.searchParams.set("access_token", init.token);
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.error) {
    const e = body?.error || {};
    throw new GraphError(e.message || `Graph API ${res.status}`, { code: e.code, subcode: e.error_subcode });
  }
  return body as T;
}

/** הדף שמחובר לחשבון האינסטגרם, והטוקן שלו. */
export async function pageAccess(): Promise<{ id: string; token: string }> {
  if (pageCache && Date.now() - pageCache.at < 30 * 60_000) return pageCache;
  const token = graphToken();
  if (!token) throw new Error("INSTAGRAM_GRAPH_TOKEN חסר בשרת");
  const ig = await igUserId(token);
  const pages = await graph<{ data?: { id: string; access_token?: string; instagram_business_account?: { id: string } }[] }>(
    "me/accounts",
    { params: { fields: "id,access_token,instagram_business_account", limit: "50" }, token }
  );
  const hit = (pages.data ?? []).find((p) => p.instagram_business_account?.id === ig && p.access_token);
  if (!hit) throw new Error("לא נמצא הדף שמחובר לחשבון האינסטגרם (או שאין לטוקן גישה אליו)");
  pageCache = { id: hit.id, token: hit.access_token!, at: Date.now() };
  return pageCache;
}

/** שם ושם משתמש של מי שכתב. כישלון כאן אינו שגיאה: ההודעה נשמרת בכל מקרה. */
async function fetchProfile(igsid: string) {
  try {
    const { token } = await pageAccess();
    return await graph<{ name?: string; username?: string; profile_pic?: string }>(igsid, {
      params: { fields: "name,username,profile_pic" },
      token,
    });
  } catch (err) {
    console.warn("[instagram] profile lookup failed:", (err as Error).message);
    return null;
  }
}

export function displayName(t: { name: string | null; username: string | null } | null | undefined) {
  return t?.name?.trim() || (t?.username ? `@${t.username}` : null);
}

/**
 * שומר אירוע אחד מה-webhook, ושולח התראה אם זו הודעה נכנסת חדשה. זורק
 * בכישלון מסד, כדי שה-route ירשום אותו ב-webhook_inbox.
 */
export async function ingestEvent(e: IgEvent): Promise<"saved" | "duplicate" | "deleted"> {
  const db = supabaseAdmin();

  if (e.deleted) {
    await db.from("ig_messages").delete().eq("mid", e.mid);
    return "deleted";
  }

  // מטא חוזרת על webhook שלא נענה מהר; כפילות עוברת בשקט, בלי התראה שנייה.
  const { data: seen } = await db.from("ig_messages").select("id").eq("mid", e.mid).maybeSingle();
  if (seen) return "duplicate";

  const { data: existing, error: readErr } = await db
    .from("ig_threads")
    .select("igsid, name, username, profile_fetched_at, unread_count, last_message_at")
    .eq("igsid", e.igsid)
    .maybeSingle();
  if (readErr) throw new Error(`קריאת השיחה נכשלה: ${readErr.message}`);

  // הפרופיל נשלף פעם אחת, ושוב אחרי שבוע (שם או תמונה יכולים להשתנות).
  const stale = !existing?.profile_fetched_at || Date.now() - Date.parse(existing.profile_fetched_at) > 7 * 864e5;
  const given = e.profile && (e.profile.name || e.profile.username) ? e.profile : null;
  const profile = given ?? (stale ? await fetchProfile(e.igsid) : null);

  const preview = (e.direction === "out" ? "אתה: " : "") + describe(e);
  const newer = !existing?.last_message_at || e.sentAt >= existing.last_message_at;

  const thread = {
    igsid: e.igsid,
    ...(profile
      ? {
          name: profile.name ?? null,
          username: profile.username ?? null,
          profile_pic: profile.profile_pic ?? null,
          profile_fetched_at: new Date().toISOString(),
        }
      : {}),
    ...(newer ? { last_message_at: e.sentAt, last_preview: preview.slice(0, 200) } : {}),
    ...(e.direction === "in" ? { last_inbound_at: e.sentAt } : {}),
    // תשובה (מכאן או מהאפליקציה) אומרת שגיא ראה את השיחה.
    unread_count: e.direction === "in" ? (existing?.unread_count ?? 0) + 1 : e.automated ? (existing?.unread_count ?? 0) : 0,
  };
  const { error: upErr } = await db.from("ig_threads").upsert(thread, { onConflict: "igsid" });
  if (upErr) throw new Error(`שמירת השיחה נכשלה: ${upErr.message}`);

  const { error: msgErr } = await db.from("ig_messages").insert({
    mid: e.mid,
    igsid: e.igsid,
    direction: e.direction,
    kind: e.kind,
    text: e.text,
    story_url: e.storyUrl,
    media_url: e.mediaUrl,
    sent_at: e.sentAt,
    raw: e.raw,
  });
  if (msgErr) {
    if (msgErr.code === "23505") return "duplicate"; // שני webhooks באותו רגע
    throw new Error(`שמירת ההודעה נכשלה: ${msgErr.message}`);
  }

  if (e.direction === "in") {
    const who = displayName(profile ? { name: profile.name ?? null, username: profile.username ?? null } : existing);
    const { title, body } = notificationFor(e, who);
    await sendPushToTeam({ title, body, url: `/instagram?t=${encodeURIComponent(e.igsid)}` });
  }
  return "saved";
}

/** שומר תגובה על פוסט ושולח התראה. המפתח הראשי מונע התראה כפולה. */
export async function ingestComment(c: IgComment): Promise<"saved" | "duplicate"> {
  const { error } = await supabaseAdmin().from("ig_comments").insert({
    id: c.id,
    text: c.text,
    is_reply: c.isReply,
    author_id: c.authorId,
    username: c.username,
    name: c.name,
    profile_pic: c.picture,
    post_id: c.postId,
    post_text: c.postText,
    permalink: c.permalink,
    commented_at: c.at,
  });
  if (error) {
    if (error.code === "23505") return "duplicate";
    throw new Error(`שמירת התגובה נכשלה: ${error.message}`);
  }
  await sendPushToTeam({ ...commentNotification(c), url: "/instagram?v=comments" });
  return "saved";
}

let igAccount: string | null = null;

/** המזהה של חשבון האינסטגרם ב-Zernio. */
async function zernioAccountId(): Promise<string> {
  if (igAccount) return igAccount;
  const raw = await zget<{ accounts?: { _id?: string; id?: string; platform?: string }[] }>("/accounts");
  const hit = (raw.accounts ?? []).find((a) => a.platform === "instagram");
  const id = hit?._id ?? hit?.id;
  if (!id) throw new Error("חשבון האינסטגרם לא מחובר ב-Zernio");
  igAccount = id;
  return id;
}

/** שולח תשובה. מחזיר הודעה לגיא במקום לזרוק (ר' action-result.ts). */
export async function sendReply(igsid: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = text.trim();
  if (!body) return { ok: false, error: "אין מה לשלוח" };
  if (body.length > 1000) return { ok: false, error: "ההודעה ארוכה מ-1000 תווים" };

  const db = supabaseAdmin();
  const { data: thread } = await db.from("ig_threads").select("last_inbound_at").eq("igsid", igsid).maybeSingle();
  if (!thread) return { ok: false, error: "השיחה לא נמצאה" };
  if (replyWindowLeft(thread.last_inbound_at) <= 0) {
    return { ok: false, error: "עברו 24 שעות מההודעה האחרונה שלו, ואינסטגרם לא מאפשר לענות מכאן. אפשר לענות מהאפליקציה." };
  }

  let mid: string | undefined;
  try {
    // לא דרך write() של התוכן: המתג שלו עוצר פרסום, ותשובה אישית אינה פרסום.
    const res = await fetch(`${BASE}/inbox/conversations/${encodeURIComponent(igsid)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: await zernioAccountId(), message: body }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) throw new Error(String(data?.error?.message ?? data?.error ?? res.status));
    mid = data?.data?.messageId;
  } catch (err) {
    return { ok: false, error: `אינסטגרם לא קיבל את ההודעה: ${redact((err as Error).message)}` };
  }

  // ההודעה חוזרת גם ב-webhook (message.sent); ה-mid המשותף מונע כפילות.
  if (mid) {
    const now = new Date().toISOString();
    await db.from("ig_messages").upsert(
      { mid, igsid, direction: "out", kind: "text", text: body, sent_at: now },
      { onConflict: "mid", ignoreDuplicates: true }
    );
    await db
      .from("ig_threads")
      .update({ last_message_at: now, last_preview: `אתה: ${body}`.slice(0, 200), unread_count: 0 })
      .eq("igsid", igsid);
  }
  return { ok: true };
}
