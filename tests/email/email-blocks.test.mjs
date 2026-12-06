import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseEmailBody,
  serializeEmailBlocks,
  renderEmailHtml,
  emailBodyPreviewText,
  youtubeId,
} from "../../src/lib/email-blocks.ts";

test("an old plain-text body is a single text block, CRLF included", () => {
  const body = "היי {{first_name}},\r\n\r\nשורה שנייה\r\nשלישית";
  assert.deepEqual(parseEmailBody(body), [
    { type: "text", text: "היי {{first_name}},\n\nשורה שנייה\nשלישית" },
  ]);
});

test("plain text still renders paragraphs and links as before", () => {
  const html = renderEmailHtml("פסקה א\r\n\r\nפסקה ב https://x.co/a");
  assert.equal((html.match(/<p /g) ?? []).length, 2);
  assert.match(html, /<a href="https:\/\/x\.co\/a"/);
});

test("blocks survive a round trip", () => {
  const blocks = [
    { type: "text", text: "היי,\n\nשורה" },
    { type: "image", url: "https://cdn.x/a.jpg", alt: "החלל" },
    { type: "button", label: "לרשימת הציוד", url: "https://spiritualguy.co.il/ריטריט/" },
    { type: "youtube", videoId: "dQw4w9WgXcQ", caption: "שתי דקות" },
    { type: "text", text: "סוף" },
  ];
  assert.deepEqual(parseEmailBody(serializeEmailBlocks(blocks)), blocks);
});

test("separator characters inside fields do not break the marker", () => {
  const blocks = [{ type: "button", label: "כן | לא [ok]", url: "https://x.co/a|b" }];
  const [back] = parseEmailBody(serializeEmailBlocks(blocks));
  assert.equal(back.type, "button");
  assert.equal(back.label, "כן לא ok");
  assert.equal(back.url, "https://x.co/a%7Cb");
});

test("renders image, button and YouTube thumbnail", () => {
  const html = renderEmailHtml(
    "היי\n\n[[image: https://cdn.x/a.jpg | החלל]]\n\n[[button: להרשמה | https://x.co/r]]\n\n[[youtube: https://youtu.be/dQw4w9WgXcQ | צפו]]"
  );
  assert.match(html, /<img src="https:\/\/cdn\.x\/a\.jpg" alt="החלל"/);
  assert.match(html, /<a href="https:\/\/x\.co\/r"[^>]*>להרשמה<\/a>/);
  assert.match(html, /img\.youtube\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg/);
  assert.doesNotMatch(html, /\[\[/);
});

test("a non-http link in a button or image is dropped, not rendered", () => {
  const html = renderEmailHtml("[[button: x | javascript:alert(1)]]\n\n[[image: data:image/png | y]]");
  assert.doesNotMatch(html, /javascript:/);
  assert.doesNotMatch(html, /data:image/);
});

test("youtubeId understands the common link shapes", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?t=3",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
    // מה שמעתיקים מ-YouTube Studio כשמנהלים סרטון שלך (6.12.2026)
    "https://studio.youtube.com/video/dQw4w9WgXcQ/edit",
    "dQw4w9WgXcQ",
  ]) {
    assert.equal(youtubeId(url), "dQw4w9WgXcQ", url);
  }
  assert.equal(youtubeId("https://example.com"), null);
});

test("preview text replaces markers with short Hebrew labels", () => {
  assert.equal(
    emailBodyPreviewText("היי\n\n[[image: https://a/b.jpg | החלל]]\n\n[[button: להרשמה | https://x]]"),
    "היי\n\n[תמונה: החלל]\n\n[כפתור: להרשמה]"
  );
});

test("a video block keeps its play-button thumbnail through save and render", () => {
  const thumb = "https://cdn.x/newsletter/youtube-dQw4w9WgXcQ-ab12.jpg";
  const blocks = [{ type: "youtube", videoId: "dQw4w9WgXcQ", caption: "שתי דקות", thumbUrl: thumb }];
  const body = serializeEmailBlocks(blocks);
  assert.deepEqual(parseEmailBody(body), blocks);

  const html = renderEmailHtml(body);
  assert.match(html, /youtube-dQw4w9WgXcQ-ab12\.jpg/);
  assert.doesNotMatch(html, /hqdefault/);
  assert.match(html, /youtube\.com\/watch\?v=dQw4w9WgXcQ/);
});

test("a video block without a thumbnail is saved exactly as before", () => {
  const blocks = [{ type: "youtube", videoId: "dQw4w9WgXcQ", caption: "צפו" }];
  assert.equal(serializeEmailBlocks(blocks), "[[youtube: dQw4w9WgXcQ | צפו]]");
  assert.deepEqual(parseEmailBody("[[youtube: dQw4w9WgXcQ | צפו]]"), blocks);
});

test("a thumbnail that is not http(s) falls back to YouTube's own image", () => {
  const html = renderEmailHtml("[[youtube: dQw4w9WgXcQ | x | javascript:alert(1)]]");
  assert.match(html, /hqdefault/);
  assert.doesNotMatch(html, /javascript:/);
});
