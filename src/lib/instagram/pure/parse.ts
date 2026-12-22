/**
 * פענוח ה-webhook של הודעות אינסטגרם, ונוסח ההתראה — בלי תלות בשרת, כדי
 * שהבדיקות ב-tests/instagram ירוצו ב-node ישירות.
 *
 * מבנה ה-payload (Messenger Platform for Instagram, object = "instagram"):
 *   entry[].messaging[] = { sender:{id}, recipient:{id}, timestamp, message:{
 *     mid, text, is_echo, is_deleted, is_unsupported,
 *     attachments:[{ type, payload:{ url } }],
 *     reply_to:{ story:{ id, url } } } }
 *
 * is_echo = הודעה שגיא שלח בעצמו (מהאפליקציה או מכאן). אז השולח הוא החשבון
 * שלנו, והאדם הוא ה-recipient.
 */

export type IgKind =
  | "text"
  | "story_reply"
  | "story_mention"
  | "image"
  | "video"
  | "audio"
  | "share"
  | "reel"
  | "other";

export interface IgEvent {
  mid: string;
  /** המזהה של האדם מול החשבון שלנו — תמיד הצד השני, גם בהודעה יוצאת */
  igsid: string;
  direction: "in" | "out";
  kind: IgKind;
  text: string | null;
  storyUrl: string | null;
  mediaUrl: string | null;
  sentAt: string;
  deleted: boolean;
  /** נשלח מאוטומציה (מילת מפתח, דיוור) ולא מגיא. לא מסמן את השיחה כנקראה */
  automated?: boolean;
  /** שם ותמונה שהגיעו עם ההודעה (Zernio). בלעדיהם נשלפים ממטא */
  profile?: { name: string | null; username: string | null; profile_pic: string | null };
  raw: unknown;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

const ATTACHMENT_KIND: Record<string, IgKind> = {
  image: "image",
  video: "video",
  audio: "audio",
  share: "share",
  story_mention: "story_mention",
  ig_reel: "reel",
  reel: "reel",
};

export function parseInstagramWebhook(payload: unknown): IgEvent[] {
  const root = obj(payload);
  if (root.object !== "instagram") return [];
  const out: IgEvent[] = [];
  for (const entryRaw of Array.isArray(root.entry) ? root.entry : []) {
    const entry = obj(entryRaw);
    const ownId = str(entry.id);
    for (const evRaw of Array.isArray(entry.messaging) ? entry.messaging : []) {
      const ev = obj(evRaw);
      const msg = obj(ev.message);
      const mid = str(msg.mid);
      if (!mid) continue; // קריאה (read), תגובת אימוג'י על הודעה וכו' — לא הודעה
      const sender = str(obj(ev.sender).id);
      const recipient = str(obj(ev.recipient).id);
      const echo = msg.is_echo === true || (!!ownId && sender === ownId);
      const igsid = echo ? recipient : sender;
      if (!igsid) continue;

      const attachments = Array.isArray(msg.attachments) ? msg.attachments.map(obj) : [];
      const first = attachments[0];
      const firstType = first ? String(first.type ?? "") : "";
      const firstUrl = first ? str(obj(first.payload).url) : null;
      const story = obj(obj(msg.reply_to).story);
      const storyReplyUrl = str(story.url);
      const isStoryReply = !!(storyReplyUrl || str(story.id));

      let kind: IgKind = "text";
      let storyUrl: string | null = null;
      let mediaUrl: string | null = null;
      if (isStoryReply) {
        kind = "story_reply";
        storyUrl = storyReplyUrl;
      } else if (firstType === "story_mention") {
        kind = "story_mention";
        storyUrl = firstUrl;
      } else if (first) {
        kind = ATTACHMENT_KIND[firstType] ?? "other";
        mediaUrl = firstUrl;
      } else if (!str(msg.text)) {
        kind = "other";
      }

      const ts = Number(ev.timestamp);
      out.push({
        mid,
        igsid,
        direction: echo ? "out" : "in",
        kind,
        text: str(msg.text),
        storyUrl,
        mediaUrl,
        sentAt: new Date(Number.isFinite(ts) && ts > 0 ? ts : Date.now()).toISOString(),
        deleted: msg.is_deleted === true,
        raw: evRaw,
      });
    }
  }
  return out;
}

/** מה מוצג כשאין טקסט: בהתראה, ברשימת השיחות ובבועה. לשון זכר תמיד. */
export function describe(e: Pick<IgEvent, "kind" | "text">): string {
  if (e.text) return e.text;
  switch (e.kind) {
    case "story_reply":
      return "הגיב לסטורי שלך";
    case "story_mention":
      return "תייג אותך בסטורי";
    case "image":
      return "שלח תמונה";
    case "video":
      return "שלח סרטון";
    case "audio":
      return "שלח הודעה קולית";
    case "share":
      return "שיתף פוסט";
    case "reel":
      return "שיתף רילס";
    default:
      return "שלח הודעה";
  }
}

/** נוסח ההתראה לטלפון על הודעה נכנסת. */
export function notificationFor(e: Pick<IgEvent, "kind" | "text">, who: string | null) {
  const name = who?.trim() || "הודעה חדשה";
  if (e.kind === "story_reply") {
    return { title: `אינסטגרם · ${name} הגיב לסטורי`, body: e.text || "❤️" };
  }
  if (e.kind === "story_mention") {
    return { title: `אינסטגרם · ${name}`, body: "תייג אותך בסטורי" };
  }
  return { title: `אינסטגרם · ${name}`, body: describe(e) };
}

/** אפשר לענות עד 24 שעות מההודעה האחרונה של האדם (כלל של אינסטגרם). */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function replyWindowLeft(lastInboundAt: string | null, now = Date.now()): number {
  if (!lastInboundAt) return 0;
  return Math.max(0, new Date(lastInboundAt).getTime() + REPLY_WINDOW_MS - now);
}
