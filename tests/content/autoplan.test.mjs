import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "../../src/lib/content/pure/autoplan.ts";

const NOW = { date: "2026-10-14", time: "09:00" };
const day = (n) => A.addDays(NOW.date, n);
const full = (from, to, time = "18:00", topic = null) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: `p${from + i}-${time}`, date: day(from + i), time, topic }));
// שיבוץ מהשורה בלבד, בלי פוסטים שזזים
const plan = (placed, pool, now, rules) => A.planLayout(placed, [], pool, now, rules).place;
const at = (n, time = "18:00") => ({ date: day(n), time });

test("fills the earliest empty evening first", () => {
  const placed = [{ id: "a", date: day(0), time: "18:00" }, { id: "b", date: day(1), time: "18:00" }];
  const out = plan(placed, [{ id: "x", createdAt: 1 }, { id: "y", createdAt: 2 }], NOW);
  assert.deepEqual(out, [{ id: "x", date: day(2), time: "18:00" }, { id: "y", date: day(3), time: "18:00" }]);
});

test("today's evening is skipped once it is too close", () => {
  const out = plan([], [{ id: "x" }], { date: NOW.date, time: "17:45" });
  assert.equal(out[0].date, day(1));
  assert.equal(plan([], [{ id: "x" }], { date: NOW.date, time: "17:20" })[0].date, day(0));
});

test("mornings only after all 30 evenings are full", () => {
  const almost = full(0, 28);
  assert.deepEqual(plan(almost, [{ id: "x" }, { id: "y" }], NOW), [
    { id: "x", date: day(29), time: "18:00" },
    // הערב האחרון התמלא הרגע, ולכן הבא כבר הולך לבוקר הפנוי הקרוב
    { id: "y", date: day(1), time: "08:00" },
  ]);
});

test("today's 08:00 is in the past at 09:00, so the first morning is tomorrow", () => {
  const out = plan(full(0, 29), [{ id: "x" }], NOW);
  assert.deepEqual(out, [{ id: "x", date: day(1), time: "08:00" }]);
});

test("a day with two posts has no free morning", () => {
  const placed = [...full(0, 29), { id: "z", date: day(1), time: "20:00" }];
  assert.equal(plan(placed, [{ id: "x" }], NOW)[0].date, day(2));
});

test("an untimed post counts as the evening", () => {
  const placed = full(0, 29).filter((p) => p.date !== day(5)).concat({ id: "n", date: day(5), time: null });
  assert.deepEqual(A.slotOrder(placed, NOW, A.DEFAULT_RULES, 1), [{ id: "", ...at(1, "08:00") }]);
});

test("same topic goes as far as possible from its twin", () => {
  // מחר יש פוסט על הילה; בשורה: הילה (ותיק) ושמש. הערב הקרוב מקבל את השמש
  const placed = [{ id: "a", date: day(0), time: "18:00", topic: "הילה" }];
  const out = plan(placed, [{ id: "aura", topic: "הילה", createdAt: 1 }, { id: "sun", topic: "שמש", createdAt: 2 }], NOW);
  assert.deepEqual(out.map((o) => o.id), ["sun", "aura"]);
});

test("ties keep the oldest video first", () => {
  const out = plan([], [{ id: "new", topic: "א", createdAt: 5 }, { id: "old", topic: "ב", createdAt: 1 }], NOW);
  assert.equal(out[0].id, "old");
});

test("topics compare loosely (geresh, spaces, case)", () => {
  assert.equal(A.topicKey(" צ׳אקרות "), A.topicKey("צ'אקרות"));
});

test("pool spreads two pairs of topics", () => {
  const pool = [
    { id: "c1", topic: "צ'אקרות", createdAt: 1 }, { id: "c2", topic: "צ'אקרות", createdAt: 2 },
    { id: "m1", topic: "מדיטציה", createdAt: 3 }, { id: "m2", topic: "מדיטציה", createdAt: 4 },
  ];
  assert.deepEqual(plan([], pool, NOW).map((o) => o.id), ["c1", "m1", "c2", "m2"]);
});

test("wantsAutomation: keyword or a comment call, only on Meta", () => {
  assert.equal(A.wantsAutomation({ intake: { keyword: "לב" }, platforms: ["instagram"] }), true);
  assert.equal(A.wantsAutomation({ intake: { keyword: "לב" }, platforms: ["tiktok"] }), false);
  assert.equal(A.wantsAutomation({ caption: 'תגיבו "שיר" ואשלח לכם', platforms: ["facebook"] }), true);
  assert.equal(A.wantsAutomation({ caption: "תכתבו לי את המילה \"מדריך\" ואשלח", platforms: ["instagram"] }), true);
  assert.equal(A.wantsAutomation({ caption: "תכתבו לי בתגובות מה הרגשתם", platforms: ["instagram"] }), false);
  assert.equal(A.wantsAutomation({ caption: "הלב שלכם הוא לא רק משאבה", platforms: ["instagram"] }), false);
});

test("the leftovers don't bunch up at the end", () => {
  // הילה עלתה אתמול; שתי הילות בשורה עם חמישה אחרים. בלי השלב השני הן נוחתות בשני הימים האחרונים
  const placed = [{ id: "old", date: day(-1), time: "18:00", topic: "הילה" }];
  const pool = ["א", "ב", "ג", "ד", "ה"].map((t, i) => ({ id: t, topic: t, createdAt: i }))
    .concat([{ id: "aura1", topic: "הילה", createdAt: 10 }, { id: "aura2", topic: "הילה", createdAt: 11 }]);
  const out = plan(placed, pool, NOW);
  const d = (id) => out.find((o) => o.id === id).date;
  const gap = Math.abs(A.dayDiff(d("aura1"), d("aura2")));
  assert.ok(gap >= 3, `aura posts ${gap} days apart`);
  assert.ok(A.dayDiff(d("aura1"), day(-1)) >= 3 && A.dayDiff(d("aura2"), day(-1)) >= 3);
});

test("a post still missing its automation only goes to a slot 48h+ away", () => {
  // עכשיו 09:00 ב-14; 18:00 ב-15 הוא 33 שעות, 18:00 ב-16 הוא 57 שעות
  const out = plan(full(0, 0), [{ id: "kw", needsAuto: true, auto: true, createdAt: 1 }, { id: "plain", createdAt: 2 }], NOW);
  assert.deepEqual(out, [{ id: "plain", date: day(1), time: "18:00" }, { id: "kw", date: day(2), time: "18:00" }]);
});

test("a too-close slot stays empty rather than take a post missing its automation", () => {
  const out = plan(full(0, 0), [{ id: "kw", needsAuto: true, auto: true }], NOW);
  assert.deepEqual(out, [{ id: "kw", date: day(2), time: "18:00" }]);
});

test("posts with automations spread apart", () => {
  const pool = [{ id: "a1", auto: true, createdAt: 1 }, { id: "a2", auto: true, createdAt: 2 },
    { id: "p1", createdAt: 3 }, { id: "p2", createdAt: 4 }];
  const out = plan([], pool, NOW);
  const d = (id) => out.find((o) => o.id === id).date;
  assert.ok(Math.abs(A.dayDiff(d("a1"), d("a2"))) >= 2, out.map((o) => o.id).join());
});

// ── שכבות, שעות והזזה (26.10.2026) ──

test("layers: one post a day for X days, then a second one from the nearest day", () => {
  const pool = ["a", "b", "c", "d", "e"].map((id, i) => ({ id, createdAt: i }));
  // היום ב-08:00 כבר עבר, ולכן השני הראשון הוא מחר בבוקר
  assert.deepEqual(plan([], pool, NOW, { days: 3, times: ["18:00", "08:00"] }).map((o) => `${o.date} ${o.time}`),
    [at(0), at(1), at(2), at(1, "08:00"), at(2, "08:00")].map((s) => `${s.date} ${s.time}`));
});

test("Guy's hours: first, second, third — and past the list, the farthest hour", () => {
  const rules = { days: 1, times: ["12:00", "19:00", "09:00"] };
  // עכשיו 09:00: המשבצת של 09:00 עברה. הרביעי הולך לשעה הכי רחוקה מ-09, 12 ו-19
  assert.deepEqual(plan([], ["a", "b", "c"].map((id, i) => ({ id, createdAt: i })), NOW, rules).map((o) => o.time), ["12:00", "19:00", "15:30"]);
});

test("an hour already taken on that day is skipped", () => {
  const out = plan([{ id: "g", date: day(1), time: "17:30" }, ...full(0, 0), ...full(2, 29)], [{ id: "x" }], NOW);
  // ביום 1 יש פוסט ב-17:30, וזה כבר הראשון שלו. 18:00 צמוד אליו, ולכן השני הוא 08:00
  assert.deepEqual(out, [{ id: "x", ...at(1, "08:00") }]);
});

test("normalizeRules cleans what comes from the screen", () => {
  assert.deepEqual(A.normalizeRules({ days: "7", times: ["8:00", "18:00", "08:00", "25:00", "x"] }), { days: 7, times: ["08:00", "18:00"], maxPerDay: 0 });
  assert.deepEqual(A.normalizeRules({ days: 0, times: [] }), { days: 1, times: ["18:00", "08:00"], maxPerDay: 0 });
  assert.equal(A.normalizeRules({ maxPerDay: "2" }).maxPerDay, 2);
  assert.equal(A.normalizeRules({ maxPerDay: "" }).maxPerDay, 0);
  assert.equal(A.normalizeRules({ maxPerDay: 99 }).maxPerDay, A.MAX_PER_DAY);
  assert.deepEqual(A.normalizeRules(null), A.DEFAULT_RULES);
  assert.equal(A.normalizeRules({ days: 500 }).days, A.MAX_DAYS);
});

test("a post the system placed moves up to fill an empty day", () => {
  const movable = [{ id: "m1", ...at(1), createdAt: 1 }, { id: "m2", ...at(2), createdAt: 2 }, { id: "m4", ...at(4), createdAt: 3 }];
  const { place, move } = A.planLayout([], movable, [], NOW);
  // יום 3 ריק: הרחוק ביותר עובר אליו, והשאר נשארים. היום (9 שעות) קרוב מדי להזזה
  assert.deepEqual(place, []);
  assert.deepEqual(move, [{ id: "m4", ...at(3), from: at(4) }]);
});

test("a full plan doesn't move anything (no churn every 5 minutes)", () => {
  const movable = [1, 2, 3].map((n) => ({ id: `m${n}`, ...at(n), createdAt: n }));
  const { place, move } = A.planLayout(full(0, 0), movable, [{ id: "new", createdAt: 9 }], NOW);
  assert.deepEqual(move, []);
  assert.deepEqual(place, [{ id: "new", ...at(4) }]);
});

test("fewer days pull posts into a second slot, never inside the next 24 hours", () => {
  const now = { date: NOW.date, time: "07:00" };
  const movable = [1, 2, 3, 4].map((n) => ({ id: `m${n}`, ...at(n), createdAt: n }));
  const { move } = A.planLayout([], movable, [], now, { days: 3, times: ["18:00", "08:00"] });
  // היום ב-08:00 וב-18:00 פחות מ-24 שעות — שם לא מזיזים. מחר ב-08:00 זה 25 שעות
  assert.deepEqual(move, [{ id: "m3", ...at(1, "08:00"), from: at(3) }, { id: "m4", ...at(2, "08:00"), from: at(4) }]);
});

test("Guy's example: 30 videos, 7 days, 2 a day — the rest go to the next periods", () => {
  const now = { date: NOW.date, time: "07:00" };
  const pool = Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, createdAt: i }));
  const out = plan([], pool, now, { days: 7, times: ["18:00", "08:00"], maxPerDay: 2 });
  assert.equal(out.length, 30);
  const perDay = {};
  for (const o of out) perDay[o.date] = (perDay[o.date] || 0) + 1;
  for (let i = 0; i < 14; i++) assert.equal(perDay[day(i)], 2, `day ${i}`);
  assert.equal(perDay[day(14)], 1);
  assert.equal(perDay[day(15)], 1);
  assert.equal(Object.keys(perDay).length, 16);
  // תקופה 1 מתמלאת לגמרי (שתי שכבות) לפני שנוגעים ביום 8
  assert.deepEqual(out.slice(0, 14).map((o) => A.dayDiff(o.date, now.date)).sort((a, b) => a - b), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
});

test("a day already at the maximum gets nothing more", () => {
  const placed = [{ id: "g1", date: day(1), time: "12:00" }, { id: "g2", date: day(1), time: "20:00" }];
  const out = plan(placed, [{ id: "a" }, { id: "b" }, { id: "c" }], NOW, { days: 2, times: ["18:00", "08:00"], maxPerDay: 2 });
  assert.ok(!out.some((o) => o.date === day(1)), JSON.stringify(out));
});

test("a moved post with no room stays where it is", () => {
  // X = יום אחד, והיום קרוב מדי להזזה
  const { move } = A.planLayout([], [{ id: "m", ...at(5) }], [], NOW, { days: 1, times: ["18:00"] });
  assert.deepEqual(move, []);
});

test("hoursUntil", () => {
  assert.equal(A.hoursUntil(day(1), "18:00", NOW), 33);
  assert.equal(A.hoursUntil(day(0), "08:00", NOW), -1);
});

test("guard: never lets a post that wants an automation go up without one", () => {
  const T = Date.parse("2026-10-16T15:00:00Z");
  const g = (o) => A.guardVerdict({ wants: true, created: false, pending: false, sentAt: T - 3600e3, publishAt: T + 86400e3, now: T, ...o });
  assert.match(g({}), /אין לו אוטומציה/);                                       // no link at all
  assert.equal(g({ sentAt: T - 5 * 60e3 }), null);                              // just scheduled, the link screen is open
  assert.equal(g({ pending: true }), null);                                     // armed, the worker will create it
  assert.match(g({ pending: true, publishAt: T + 60e3 }), /לא נוצרה/);          // armed but not created 1 min before
  assert.equal(g({ created: true, publishAt: T + 60e3 }), null);                // created — fine
  assert.equal(g({ wants: false }), null);                                      // doesn't want one
  assert.equal(g({ publishAt: T - 1 }), null);                                  // already published
  assert.match(g({ sentAt: 0 }), /אין לו אוטומציה/);                            // scheduled before the guard existed
});

// ── סרטונים בלי דיבור לסירוגין עם סרטונים שגיא מדבר בהם (22.12.2026) ──

const some = (kind, n, prefix = kind[0], created = 0) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, kind, createdAt: created + i }));
const ONE = { days: 30, times: ["18:00"], maxPerDay: 1 };
const letters = (rows, from, to) => Array.from({ length: to - from + 1 }, (_, i) => {
  const r = rows.find((x) => x.date === day(from + i));
  return r ? (r.kind === "silent" ? "S" : "T") : ".";
}).join("");
/** מריץ את התוכנית ומחזיר את הלוח אחריה */
const apply = (fixed, movable, pool, now = NOW, rules = ONE) => {
  const { place, move } = A.planLayout(fixed, movable, pool, now, rules);
  const all = [...movable, ...pool];
  const to = new Map([...place, ...move].map((a) => [a.id, a]));
  return { place, move, board: all.filter((x) => x.date || to.has(x.id)).map((x) => ({ ...x, ...(to.has(x.id) ? { date: to.get(x.id).date, time: to.get(x.id).time } : {}) })) };
};
const noPairs = (rows) => {
  const d = rows.filter((r) => r.kind === "silent").map((r) => r.date).sort();
  for (let i = 1; i < d.length; i++) assert.ok(A.dayDiff(d[i], d[i - 1]) > 1, `silent on ${d[i - 1]} and ${d[i]}`);
};

test("silent videos alone leave an empty day between them", () => {
  assert.equal(letters(apply([], [], some("silent", 5)).board, 0, 9), "S.S.S.S.S.");
});

test("talking videos that arrive later fill the gaps", () => {
  const first = apply([], [], some("silent", 5)).board;
  // יומיים אחרי: הראשון עלה, השאר שובצו
  const now = { date: day(2), time: "09:00" };
  const past = first.filter((r) => r.date <= day(2)), rest = first.filter((r) => r.date > day(2));
  const out = apply(past, rest, some("talking", 5, "t", 100), now);
  noPairs([...past, ...out.board]);
  assert.equal(letters([...past, ...out.board], 0, 10), "S.STSTSTTST");
});

test("silent videos that arrive after talking ones are mixed in", () => {
  const first = apply([], [], some("talking", 5)).board;
  const locked = first.filter((r) => r.date === day(0)), rest = first.filter((r) => r.date > day(0));
  const out = apply(locked, rest, some("silent", 5, "s", 100));
  noPairs(out.board);
  assert.equal(letters([...locked, ...out.board], 0, 9), "TSTSTSTSTS");
});

test("a few silent ones spread evenly between many talking ones", () => {
  const out = apply([], [], [...some("silent", 3), ...some("talking", 9)]);
  assert.equal(letters(out.board, 0, 11), "TSTTTSTTTSTT");
});

test("running again changes nothing, also on the following days", () => {
  let board = apply([], [], [...some("silent", 4), ...some("talking", 7)]).board;
  for (let d = 0; d < 11; d++) {
    const now = { date: day(d), time: "19:00" };
    const lock = (r) => A.hoursUntil(r.date, r.time, now) < A.LOCK_HOURS;
    const again = A.planLayout(board.filter(lock), board.filter((r) => !lock(r)), [], now, ONE);
    assert.deepEqual(again, { place: [], move: [] }, `day ${d}`);
  }
});

test("a silent video already published yesterday keeps today free of another", () => {
  const out = apply([{ id: "p", date: day(-1), time: "18:00", kind: "silent" }], [], some("silent", 1));
  assert.equal(out.board[0].date, day(1));
});

test("random mixes: never two silent days in a row, nobody lost, no double slot, stable", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let t = 0; t < 400; t++) {
    const rules = { days: 20 + rnd(20), times: ["17:00", "08:00"], maxPerDay: 1 + rnd(2) };
    const fixed = Array.from({ length: rnd(5) }, (_, i) => ({ id: `f${i}`, date: day(1 + i * 4), time: "17:00", kind: rnd(3) ? null : "silent" }));
    let board = [];
    for (let wave = 0; wave < 3; wave++) {
      const pool = [...some("silent", rnd(6), `s${wave}-`, wave * 100), ...some("talking", rnd(6), `t${wave}-`, wave * 100 + 50)];
      const now = { date: NOW.date, time: "09:00" };
      const near = (r) => A.hoursUntil(r.date, r.time, now) < A.LOCK_HOURS;
      const locked = board.filter(near), mov = board.filter((r) => !near(r));
      const out = apply([...fixed, ...locked], mov, pool, now, rules);
      board = [...locked, ...out.board];
      const every = [...fixed, ...board];
      noPairs(every);
      assert.equal(out.board.length, mov.length + pool.length);
      assert.equal(new Set(every.map((r) => `${r.date} ${r.time}`)).size, every.length);
      const again = A.planLayout([...fixed, ...board.filter(near)], board.filter((r) => !near(r)), [], now, rules);
      assert.deepEqual(again, { place: [], move: [] });
    }
  }
});

test("an unapproved description holds the video", () => {
  assert.equal(A.needsCaption({ intake: {}, captionApproval: "pending" }), true);
  assert.equal(A.needsCaption({ intake: {}, captionApproval: "approved" }), false);
  assert.equal(A.needsCaption({ intake: {} }), false);
});
