/**
 * פענוח ה-webhook של Zernio (v1) להודעות ולתגובות של אינסטגרם — בלי תלות
 * בשרת, כמו parse.ts.
 *
 * האירועים: message.received, message.sent, comment.received.
 * התיעוד: https://docs.zernio.com/webhooks/inbox
 *
 * platformMessageId הוא ה-mid של מטא ו-platformConversationId הוא ה-igsid,
 * ולכן הודעה שהגיעה פעם מ-Zernio ופעם ישירות ממטא נשמרת פעם אחת.
 */
import type { IgEvent, IgKind } from "./parse";

export interface IgComment {
  id: string;
  text: string | null;
  isReply: boolean;
  authorId: string | null;
  username: string | null;
  name: string | null;
  picture: string | null;
  postId: string | null;
  postText: string | null;
  permalink: string | null;
  at: string;
}

export type ZernioEvent = { type: "message"; event: IgEvent } | { type: "comment"; comment: IgComment };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const iso = (v: unknown): string => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return new Date(Number.isFinite(t) ? t : Date.now()).toISOString();
};

/** Zernio מאחד סוגים (story_mention → share); הסוג המקורי של מטא קודם. */
const KIND: Record<string, IgKind> = {
  image: "image",
  video: "video",
  audio: "audio",
  share: "share",
  ig_post: "share",
  post: "share",
  ig_story: "share",
  ig_reel: "reel",
  reel: "reel",
  story_mention: "story_mention",
};

/** מה שיצא מאוטומציה ולא מגיא: לא אומר שהוא ראה את השיחה. */
const AUTOMATED = new Set(["broadcast", "sequence", "workflow", "comment_automation", "bulk-api"]);

/** null = אירוע שלא מעניין אותנו (פלטפורמה אחרת, תגובה של גיא עצמו, דגימה). */
export function parseZernioWebhook(payload: unknown): ZernioEvent | null {
  const root = obj(payload);
  if (root.test === true) return null;

  if (root.event === "comment.received") {
    const c = obj(root.comment);
    const id = str(c.id);
    if (!id || c.platform !== "instagram") return null;
    const author = obj(c.author);
    const account = obj(root.account);
    const username = str(author.username);
    // מטא שולחת בחזרה גם את התשובות של גיא עצמו. הדגל לא תמיד קיים.
    if (author.isOwnAccount === true || (username && username === str(account.username))) return null;
    const post = obj(root.post);
    return {
      type: "comment",
      comment: {
        id,
        text: str(c.text),
        isReply: c.isReply === true,
        authorId: str(author.id),
        username,
        name: str(author.name),
        picture: str(author.picture),
        postId: str(post.platformPostId) ?? str(c.platformPostId),
        postText: str(post.content)?.slice(0, 200) ?? null,
        permalink: str(post.permalink),
        at: iso(c.createdAt),
      },
    };
  }

  if (root.event === "message.received" || root.event === "message.sent") {
    const m = obj(root.message);
    const conv = obj(root.conversation);
    const mid = str(m.platformMessageId);
    if (!mid || m.platform !== "instagram") return null;
    const out = root.event === "message.sent" || m.direction === "outgoing";
    const sender = obj(m.sender);
    const igsid = str(conv.platformConversationId) ?? str(conv.participantId) ?? (out ? null : str(sender.id));
    if (!igsid) return null;

    const meta = obj(root.metadata);
    const text = str(m.text);
    const first = Array.isArray(m.attachments) && m.attachments.length ? obj(m.attachments[0]) : null;
    const url = first ? str(first.url) : null;
    const story = obj(meta.storyReply);

    let kind: IgKind = "text";
    let storyUrl: string | null = null;
    let mediaUrl: string | null = null;
    if (str(story.storyId) || str(story.storyUrl)) {
      kind = "story_reply";
      storyUrl = str(story.storyUrl);
    } else if (meta.isStoryMention === true || first?.originalType === "story_mention") {
      kind = "story_mention";
      storyUrl = url;
    } else if (first) {
      kind = KIND[String(first.originalType ?? "")] ?? KIND[String(first.type ?? "")] ?? "other";
      mediaUrl = url;
    } else if (!text) {
      kind = "other";
    }

    return {
      type: "message",
      event: {
        mid,
        igsid,
        direction: out ? "out" : "in",
        kind,
        text,
        storyUrl,
        mediaUrl,
        sentAt: iso(m.sentAt),
        deleted: false,
        automated: out && AUTOMATED.has(String(m.sentVia ?? "")),
        profile: {
          name: str(conv.participantName) ?? (out ? null : str(sender.name)),
          username: str(conv.participantUsername) ?? (out ? null : str(sender.username)),
          profile_pic: str(conv.participantPicture) ?? (out ? null : str(sender.picture)),
        },
        raw: payload,
      },
    };
  }

  return null;
}

/** נוסח ההתראה לטלפון על תגובה. לשון זכר תמיד. */
export function commentNotification(c: Pick<IgComment, "text" | "isReply" | "name" | "username">) {
  const who = c.name ?? c.username ?? "מישהו";
  return {
    title: `אינסטגרם · ${who} הגיב ${c.isReply ? "לתגובה בפוסט" : "לפוסט"}`,
    body: c.text ?? "תגובה בלי טקסט",
  };
}
