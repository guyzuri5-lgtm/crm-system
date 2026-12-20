import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../../src/lib/instagram/pure/parse.ts";

const OWN = "17841401793523568";
const USER = "998877";

const wrap = (...messaging) => ({ object: "instagram", entry: [{ id: OWN, time: 1, messaging }] });

test("a plain text DM is inbound from the sender", () => {
  const [e] = P.parseInstagramWebhook(
    wrap({ sender: { id: USER }, recipient: { id: OWN }, timestamp: 1766220000000, message: { mid: "m1", text: "היי" } })
  );
  assert.equal(e.direction, "in");
  assert.equal(e.igsid, USER);
  assert.equal(e.kind, "text");
  assert.equal(e.text, "היי");
  assert.equal(e.sentAt, new Date(1766220000000).toISOString());
});

test("an echo is outbound, and the person is the recipient", () => {
  const [e] = P.parseInstagramWebhook(
    wrap({ sender: { id: OWN }, recipient: { id: USER }, timestamp: 1, message: { mid: "m2", text: "תודה", is_echo: true } })
  );
  assert.equal(e.direction, "out");
  assert.equal(e.igsid, USER);
});

test("a story reply keeps the story url", () => {
  const [e] = P.parseInstagramWebhook(
    wrap({
      sender: { id: USER }, recipient: { id: OWN }, timestamp: 1,
      message: { mid: "m3", text: "וואו", reply_to: { story: { id: "s1", url: "https://cdn/story.jpg" } } },
    })
  );
  assert.equal(e.kind, "story_reply");
  assert.equal(e.storyUrl, "https://cdn/story.jpg");
  assert.deepEqual(P.notificationFor(e, "יוסי כהן"), { title: "אינסטגרם · יוסי כהן הגיב לסטורי", body: "וואו" });
});

test("a story mention and media attachments get their kind", () => {
  const evs = P.parseInstagramWebhook(
    wrap(
      { sender: { id: USER }, recipient: { id: OWN }, timestamp: 1, message: { mid: "a", attachments: [{ type: "story_mention", payload: { url: "u1" } }] } },
      { sender: { id: USER }, recipient: { id: OWN }, timestamp: 1, message: { mid: "b", attachments: [{ type: "image", payload: { url: "u2" } }] } },
      { sender: { id: USER }, recipient: { id: OWN }, timestamp: 1, message: { mid: "c", attachments: [{ type: "audio", payload: { url: "u3" } }] } },
      { sender: { id: USER }, recipient: { id: OWN }, timestamp: 1, message: { mid: "d", attachments: [{ type: "ig_reel", payload: { url: "u4" } }] } }
    )
  );
  assert.deepEqual(evs.map((e) => e.kind), ["story_mention", "image", "audio", "reel"]);
  assert.equal(evs[0].storyUrl, "u1");
  assert.equal(evs[1].mediaUrl, "u2");
  assert.equal(P.describe(evs[1]), "שלח תמונה");
  assert.equal(P.describe(evs[2]), "שלח הודעה קולית");
  assert.deepEqual(P.notificationFor(evs[0], "מיכל"), { title: "אינסטגרם · מיכל", body: "תייג אותך בסטורי" });
});

test("read receipts and other objects are ignored", () => {
  assert.deepEqual(P.parseInstagramWebhook({ object: "page", entry: [] }), []);
  assert.deepEqual(
    P.parseInstagramWebhook(wrap({ sender: { id: USER }, recipient: { id: OWN }, timestamp: 1, read: { mid: "m1" } })),
    []
  );
});

test("a missing name still makes a notification", () => {
  assert.equal(P.notificationFor({ kind: "text", text: "שלום" }, null).title, "אינסטגרם · הודעה חדשה");
});

test("the 24 hour reply window", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(P.replyWindowLeft(null, now), 0);
  assert.equal(P.replyWindowLeft("2026-12-20T11:00:00Z", now), 23 * 3600e3);
  assert.equal(P.replyWindowLeft("2026-12-19T11:00:00Z", now), 0);
});
