import Link from "next/link";
import { verifyTeamMember } from "@/lib/dal";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { Avatar } from "@/components/avatar";
import { APP_TIME_ZONE } from "@/lib/dates";
import { describe, replyWindowLeft, type IgKind } from "@/lib/instagram/pure/parse";
import { displayName } from "@/lib/instagram/dm";
import { IgReplyBox, MarkRead } from "./client";

export const dynamic = "force-dynamic";

/**
 * הודעות אינסטגרם — מי שכתב לגיא או הגיב לסטורי, בלי לפתוח את אינסטגרם.
 *
 * ההודעות מגיעות מ-/api/webhooks/zernio ונשמרות ב-ig_threads / ig_messages
 * (0065). על כל הודעה נכנסת יוצאת התראה לטלפון, ולחיצה עליה פותחת כאן את
 * השיחה (?t=<igsid>).
 *
 * ?v=comments — תגובות על פוסטים (0066), לקריאה בלבד.
 *
 * במחשב: הרשימה והשיחה זו לצד זו. בטלפון: אחת בכל פעם — הרשימה, וכשנבחרה
 * שיחה, השיחה עם "חזרה".
 */

const timeFmt = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });
const dayFmt = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: APP_TIME_ZONE });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE });

function when(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return dayKey.format(d) === dayKey.format(new Date()) ? timeFmt.format(d) : dayFmt.format(d);
}

export default async function InstagramPage({ searchParams }: { searchParams: Promise<{ t?: string; v?: string }> }) {
  await verifyTeamMember();
  const { t, v } = await searchParams;
  if (v === "comments") return <Comments />;
  const db = supabaseAdmin();

  const [threadsRes, messagesRes] = await Promise.all([
    db
      .from("ig_threads")
      .select("igsid, name, username, profile_pic, last_message_at, last_preview, last_inbound_at, unread_count")
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(100),
    t
      ? db
          .from("ig_messages")
          .select("id, direction, kind, text, story_url, media_url, sent_at")
          .eq("igsid", t)
          .order("sent_at", { ascending: false })
          .limit(80)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const missing = threadsRes.error && ["42P01", "PGRST205"].includes(threadsRes.error.code ?? "");
  const threads = threadsRes.data ?? [];
  const active = t ? threads.find((th) => th.igsid === t) : undefined;
  const messages = [...(messagesRes.data ?? [])].reverse();

  return (
    <div className="flex flex-col gap-5">
      <div className={`h-page ${t ? "max-lg:hidden" : ""}`}>
        <div>
          <h1>אינסטגרם</h1>
          <p>מי שכתב לך או הגיב לסטורי. על כל הודעה חדשה מגיעה התראה לטלפון.</p>
        </div>
      </div>
      <Tabs current="messages" className={t ? "max-lg:hidden" : ""} />

      {missing ? (
        <p className="card text-sm text-[var(--muted)]">
          הטבלאות עוד לא קיימות. צריך להריץ את supabase/migrations/0065_instagram_dm.sql.
        </p>
      ) : (
        <div className="card grid overflow-hidden p-0 lg:min-h-[60vh] lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* הרשימה */}
          <ul className={`flex flex-col lg:border-e lg:border-[var(--border)] ${t ? "max-lg:hidden" : ""}`}>
            {threads.length === 0 && (
              <li className="p-6 text-center text-sm text-[var(--subtle)]">
                עוד לא הגיעו הודעות. ההודעה הראשונה שתגיע מאינסטגרם תופיע כאן.
              </li>
            )}
            {threads.map((th) => {
              const who = displayName(th) ?? "משתמש אינסטגרם";
              const selected = th.igsid === t;
              return (
                <li key={th.igsid} className="border-b border-[var(--border)]">
                  <Link
                    href={`/instagram?t=${encodeURIComponent(th.igsid)}`}
                    className="inbox-row flex items-center gap-3 px-4 py-3"
                    data-unanswered={th.unread_count > 0 ? "" : undefined}
                    aria-current={selected ? "page" : undefined}
                    style={selected ? { backgroundColor: "var(--background)" } : undefined}
                  >
                    <ProfilePic url={th.profile_pic} name={who} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm ${th.unread_count ? "font-semibold" : "font-medium"}`}>
                        {who}
                      </span>
                      <span className="block truncate text-xs text-[var(--muted)]">{th.last_preview}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[11px] text-[var(--subtle)]">{when(th.last_message_at)}</span>
                      {th.unread_count > 0 && (
                        <span className="size-2 rounded-full" style={{ backgroundColor: "var(--primary)" }} aria-label="לא נקראה" />
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* השיחה */}
          <section className={`flex min-h-[60vh] flex-col ${t ? "" : "max-lg:hidden"}`}>
            {!active ? (
              <p className="m-auto p-6 text-sm text-[var(--subtle)]">
                {t ? "השיחה לא נמצאה." : "בחר שיחה מהרשימה."}
              </p>
            ) : (
              <>
                <MarkRead igsid={active.igsid} unread={active.unread_count} />
                <header className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
                  <Link href="/instagram" className="btn-ghost px-2 py-1 text-sm lg:hidden" aria-label="חזרה לרשימה">
                    →
                  </Link>
                  <ProfilePic url={active.profile_pic} name={displayName(active) ?? "?"} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{displayName(active) ?? "משתמש אינסטגרם"}</span>
                    {active.username && (
                      <a
                        href={`https://instagram.com/${active.username}`}
                        target="_blank"
                        rel="noreferrer"
                        className="block text-xs text-[var(--subtle)]"
                        dir="ltr"
                      >
                        @{active.username}
                      </a>
                    )}
                  </span>
                </header>

                <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-4">
                  {messages.map((m) => (
                    <Bubble key={m.id} m={m} />
                  ))}
                </div>

                <div className="border-t border-[var(--border)] p-3">
                  <IgReplyBox
                    igsid={active.igsid}
                    hoursLeft={Math.ceil(replyWindowLeft(active.last_inbound_at) / 3600e3)}
                  />
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Tabs({ current, className = "" }: { current: "messages" | "comments"; className?: string }) {
  return (
    <nav className={`flex gap-0.5 border-b border-[var(--border)] ${className}`}>
      <Link href="/instagram" className="tab" aria-current={current === "messages" ? "page" : undefined}>
        הודעות
      </Link>
      <Link href="/instagram?v=comments" className="tab" aria-current={current === "comments" ? "page" : undefined}>
        תגובות על פוסטים
      </Link>
    </nav>
  );
}

async function Comments() {
  const { data, error } = await supabaseAdmin()
    .from("ig_comments")
    .select("id, text, is_reply, username, name, profile_pic, post_text, permalink, commented_at")
    .order("commented_at", { ascending: false })
    .limit(100);

  return (
    <div className="flex flex-col gap-5">
      <div className="h-page">
        <div>
          <h1>אינסטגרם</h1>
          <p>מי שהגיב לפוסטים ולרילז שלך. על כל תגובה חדשה מגיעה התראה לטלפון.</p>
        </div>
      </div>
      <Tabs current="comments" />
      {error ? (
        <p className="card text-sm text-[var(--muted)]">
          {["42P01", "PGRST205"].includes(error.code)
            ? "הטבלה עוד לא קיימת. צריך להריץ את supabase/migrations/0066_instagram_comments.sql."
            : "טעינת התגובות נכשלה. נסה לרענן."}
        </p>
      ) : (
        <ul className="card flex flex-col overflow-hidden p-0">
          {data.length === 0 && (
            <li className="p-6 text-center text-sm text-[var(--subtle)]">
              עוד לא הגיעו תגובות. התגובה הבאה על פוסט שלך תופיע כאן.
            </li>
          )}
          {data.map((c) => {
            // בלי @: בשורה עברית הוא קופץ לצד הלא נכון של השם
            const who = c.name ?? c.username ?? "משתמש אינסטגרם";
            return (
              <li key={c.id} className="flex gap-3 border-b border-[var(--border)] px-4 py-3 last:border-b-0">
                <ProfilePic url={c.profile_pic} name={who} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2 text-sm">
                    <span className="truncate font-semibold">{who}</span>
                    <span className="shrink-0 text-[11px] text-[var(--subtle)]">{when(c.commented_at)}</span>
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">{c.text ?? "תגובה בלי טקסט"}</p>
                  {(c.post_text || c.permalink) && (
                    <p className="mt-1 flex gap-2 text-xs text-[var(--muted)]">
                      <span className="truncate">
                        {c.is_reply ? "תשובה לתגובה" : "על"}{c.post_text ? `: ${c.post_text}` : " פוסט"}
                      </span>
                      {c.permalink && (
                        <a href={c.permalink} target="_blank" rel="noreferrer" className="shrink-0 underline">
                          לפוסט
                        </a>
                      )}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ProfilePic({ url, name }: { url: string | null; name: string }) {
  // תמונת הפרופיל של מטא היא כתובת שפגה. מתחתיה ראשי התיבות, כך שתמונה
  // שלא נטענה משאירה את האווטר ולא ריבוע שבור.
  return (
    <span className="relative inline-grid shrink-0">
      <Avatar name={name} />
      {url && (
        <span
          className="absolute inset-0 rounded-full bg-cover bg-center"
          style={{ backgroundImage: `url("${url.replace(/"/g, "%22")}")` }}
          aria-hidden="true"
        />
      )}
    </span>
  );
}

type Msg = {
  id: string;
  direction: "in" | "out";
  kind: string;
  text: string | null;
  story_url: string | null;
  media_url: string | null;
  sent_at: string;
};

function Bubble({ m }: { m: Msg }) {
  const incoming = m.direction === "in";
  const kind = m.kind as IgKind;
  const story = kind === "story_reply" || kind === "story_mention";
  const thumb = story ? m.story_url : kind === "image" ? m.media_url : null;

  return (
    <div className={`flex flex-col gap-1 ${incoming ? "items-start" : "items-end"}`}>
      {(story || thumb) && (
        <div className="flex items-center gap-2 text-xs text-[var(--subtle)]">
          {thumb && (
            <span
              className="block h-16 w-10 rounded-md bg-[var(--background)] bg-cover bg-center ring-1 ring-inset ring-[var(--border)]"
              style={{ backgroundImage: `url("${thumb.replace(/"/g, "%22")}")` }}
              aria-hidden="true"
            />
          )}
          {kind === "story_reply" && "הגיב לסטורי שלך"}
          {kind === "story_mention" && "תייג אותך בסטורי"}
        </div>
      )}
      {(m.text || !story) && (
        <div
          className={[
            "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-[var(--shadow-1)]",
            incoming ? "rounded-ss-sm ring-1 ring-inset ring-[var(--border)]" : "rounded-se-sm",
          ].join(" ")}
          style={
            incoming
              ? { backgroundColor: "var(--surface)" }
              : { backgroundColor: "var(--primary)", color: "var(--on-primary)" }
          }
        >
          <p className="whitespace-pre-wrap">{m.text ?? describe({ kind, text: null })}</p>
          {m.media_url && kind !== "image" && (
            <a href={m.media_url} target="_blank" rel="noreferrer" className="text-xs underline" style={{ color: "inherit" }}>
              פתח
            </a>
          )}
        </div>
      )}
      <span className="text-[11px] text-[var(--subtle)]">{timeFmt.format(new Date(m.sent_at))}</span>
    </div>
  );
}
