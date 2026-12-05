-- ── מעקב טלפוני אחרי מתעניינים, ורשימת נרשמים עם סכום ──────────────────────
--
-- דף האירוע הפך לשלוש לשוניות: מתעניינים | נרשמים | מסע לקוח. הטבלה של
-- המתעניינים היא כלי עבודה לשיחות טלפון — סטטוס התקשרות, מתי לחזור, ומה
-- עלה בשיחה. הנרשמים מקבלים סכום ומקור תשלום שגיא מקליד ידנית.
--
-- הכל יושב על event_registrations ולא בטבלה חדשה: אותה שורה עוברת ממתעניין
-- לנרשם, והמידע שנאסף בשיחה צריך לעבור איתה.
--
--   lead_status    — טקסט חופשי ולא enum. רוב הערכים באים מ-lead_statuses,
--                    אבל גיא ביקש במפורש גם כתיבה חופשית ("אחרי החגים").
--                    "ריטריט הבא" ו"לא רלוונטי" מוציאים את הליד מהרשימה
--                    הפעילה לתת-לשונית משלהם (בקוד, לא כאן).
--   callback_on    — היום לחזור אליו, ו-callback_time השעה (לא חובה).
--                    שני שדות ולא timestamptz: "לחזור ביום שני" בלי שעה הוא
--                    ערך לגיטימי, ותאריך בלי אזור זמן לא זז בין ישראל ל-UTC.
--   notes          — "מידע" אצל המתעניינים, "הערות" אצל הנרשמים. אותה עמודה,
--                    כדי שמה שנכתב בשיחה יעבור עם הליד כשהוא נרשם.
--   amount         — בשקלים, ידני.
--   payment_method — אחד מחמישה.

alter table event_registrations
  add column if not exists lead_status text not null default 'ליד חדש',
  add column if not exists callback_on date,
  add column if not exists callback_time time,
  add column if not exists notes text,
  add column if not exists amount numeric(10, 2) check (amount is null or amount >= 0),
  add column if not exists payment_method text
    check (payment_method is null or payment_method in ('העברה', 'ביט', 'פייבוקס', 'אשראי', 'מזומן'));

-- ── רשימת הסטטוסים ──────────────────────────────────────────────────────────
--
-- אחת לכל האירועים, וניתנת לעריכה מהתפריט עצמו. fixed = הסטטוסים שהקוד
-- נשען עליהם ולכן אי אפשר לשנות להם שם או למחוק אותם: "ליד חדש" הוא ברירת
-- המחדל, "לחזור אליו" פותח את שדות היום והשעה, ו"ריטריט הבא" ו"לא רלוונטי"
-- מוציאים את הליד מהרשימה הפעילה.

create table if not exists lead_statuses (
  label text primary key check (length(trim(label)) between 1 and 40),
  tone text not null default 'neutral'
    check (tone in ('neutral', 'blue', 'purple', 'yellow', 'orange', 'red', 'green')),
  position integer not null default 0,
  fixed boolean not null default false,
  created_at timestamptz not null default now()
);

insert into lead_statuses (label, tone, position, fixed) values
  ('ליד חדש',    'neutral', 0, true),
  ('אין מענה',   'purple',  1, false),
  ('לחזור אליו', 'yellow',  2, true),
  ('ריטריט הבא', 'orange',  3, true),
  ('לא רלוונטי', 'red',     4, true)
on conflict (label) do nothing;

alter table lead_statuses enable row level security;
drop policy if exists "team reads lead statuses" on lead_statuses;
drop policy if exists "team writes lead statuses" on lead_statuses;
create policy "team reads lead statuses"  on lead_statuses for select to authenticated using (true);
create policy "team writes lead statuses" on lead_statuses for all    to authenticated using (true) with check (true);

comment on table lead_statuses is
  'סטטוסי ההתקשרות עם מתעניינים באירוע. fixed = הקוד נשען עליו, אין לשנות שם או למחוק.';
