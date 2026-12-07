-- 0064: יומן שיחות למתעניינים.
--
-- עד עכשיו כל מה שעלה בשיחות עם מתעניין נכתב לשדה "מידע" אחד (notes), ואחרי
-- כמה שיחות כבר לא היה ברור כמה פעמים התקשרו ומה נאמר בכל פעם. מעכשיו כל
-- סיכום שגיא שומר הוא שורה כאן: שיחה ממוספרת, עם התאריך והשעה שהמערכת רושמת
-- לבד. "לא ענה" נרשם גם הוא כשיחה — ניסיון התקשרות הוא מה שסופרים.
--
--   answered — האם ענה. "לא ענה" נשמר בלי טקסט, או עם הערה קצרה.
--   note     — מה עלה בשיחה.
--
-- השורה תלויה ב-event_registrations ולא באיש הקשר: היומן שייך לאירוע הזה,
-- ועובר עם הליד כשהוא מסומן "נרשם" (אותה שורה, שלב paid).
--
-- notes הישן נשאר במקומו ואינו מומר לשיחה: חלק ממנו הוא "השאיר פרטים באתר"
-- (0062) ולא שיחה, וחלק מערבב כמה שיחות בלי תאריכים. הוא מוצג בתחתית היומן
-- כ"מידע מלפני היומן".
--
-- בטוח להריץ שוב.

create table if not exists lead_calls (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references event_registrations (id) on delete cascade,
  answered        boolean not null default true,
  note            text check (note is null or length(note) <= 4000),
  created_at      timestamptz not null default now()
);

create index if not exists lead_calls_registration_idx on lead_calls (registration_id, created_at);

alter table lead_calls enable row level security;

-- בלי policy בכוונה: הקריאה והכתיבה נעשות מהשרת (service role).

comment on table lead_calls is
  'יומן השיחות עם מתעניין באירוע: שורה לכל שיחה או ניסיון התקשרות.';
