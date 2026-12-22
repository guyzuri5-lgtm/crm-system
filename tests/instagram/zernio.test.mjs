import { test } from "node:test";
import assert from "node:assert/strict";
import * as Z from "../../src/lib/instagram/pure/zernio.ts";

const account = { id: "acc", platform: "instagram", username: "guy_zuri" };
const comment = (c = {}, author = {}) => ({
  id: "e1", event: "comment.received", account,
  comment: { id: "c1", platform: "instagram", platformPostId: "p1", text: "וואו", isReply: false, createdAt: "2026-12-22T10:00:00.000Z", author: { id: "9", username: "dana", ...author }, ...c },
  post: { platformPostId: "p1", content: "פוסט", permalink: "https://www.instagram.com/p/x/" },
});
const message = (m = {}, extra = {}, event = "message.received") => ({
  id: "e2", event, account,
  message: { id: "z", platform: "instagram", platformMessageId: "mid1", direction: "incoming", text: "היי", attachments: [], sender: { id: "77", name: "דנה" }, sentAt: "2026-12-22T10:00:00.000Z", sentVia: null, ...m },
  conversation: { id: "zc", platformConversationId: "77", participantName: "דנה", participantUsername: "dana" },
  metadata: null, ...extra,
});

test("a comment on a post", () => {
  const r = Z.parseZernioWebhook(comment());
  assert.equal(r.type, "comment");
  assert.equal(r.comment.postText, "פוסט");
  assert.deepEqual(Z.commentNotification(r.comment), { title: "אינסטגרם · dana הגיב לפוסט", body: "וואו" });
});

test("own comments, other platforms and samples are ignored", () => {
  assert.equal(Z.parseZernioWebhook(comment({}, { isOwnAccount: true })), null);
  assert.equal(Z.parseZernioWebhook(comment({}, { username: "guy_zuri" })), null);
  assert.equal(Z.parseZernioWebhook(comment({ platform: "youtube" })), null);
  assert.equal(Z.parseZernioWebhook({ ...comment(), test: true }), null);
  assert.equal(Z.parseZernioWebhook({ event: "post.published" }), null);
});

test("an incoming message carries the sender's name", () => {
  const { event } = Z.parseZernioWebhook(message());
  assert.equal(event.mid, "mid1");
  assert.equal(event.igsid, "77");
  assert.equal(event.direction, "in");
  assert.equal(event.profile.name, "דנה");
});

test("story reply and story mention", () => {
  const reply = Z.parseZernioWebhook(message({}, { metadata: { storyReply: { storyId: "s", storyUrl: "https://cdn/s" } } })).event;
  assert.equal(reply.kind, "story_reply");
  assert.equal(reply.storyUrl, "https://cdn/s");
  const mention = Z.parseZernioWebhook(message({ text: null, attachments: [{ type: "share", originalType: "story_mention", url: "https://cdn/m" }] })).event;
  assert.equal(mention.kind, "story_mention");
});

test("sent messages: from Guy vs. from an automation", () => {
  const own = Z.parseZernioWebhook(message({ direction: "outgoing" }, {}, "message.sent")).event;
  assert.equal(own.direction, "out");
  assert.equal(own.igsid, "77");
  assert.equal(own.automated, false);
  assert.equal(Z.parseZernioWebhook(message({ direction: "outgoing", sentVia: "comment_automation" }, {}, "message.sent")).event.automated, true);
});
