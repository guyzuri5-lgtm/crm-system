-- 0066: תגובות על פוסטים ורילז באינסטגרם.
--
-- גיא ביקש התראה גם על תגובה לפוסט, לא רק על הודעה. התגובות מגיעות מ-Zernio
-- (/api/webhooks/zernio), נשמרות כאן ומוצגות ב-/instagram?v=comments.
--
-- id = המזהה של התגובה באינסטגרם. הוא המפתח הראשי, ולכן webhook שנשלח שוב
-- אינו מקפיץ התראה שנייה.
--
-- בטוח להריץ שוב.

create table if not exists ig_comments (
  id           text primary key,
  text         text,
  /** תשובה לתגובה אחרת, ולא תגובה ישירה לפוסט */
  is_reply     boolean not null default false,
  author_id    text,
  username     text,
  name         text,
  profile_pic  text,
  post_id      text,
  /** תחילת הטקסט של הפוסט, כדי לדעת על איזה פוסט הגיבו. לא תמיד ידוע */
  post_text    text,
  permalink    text,
  commented_at timestamptz not null,
  created_at   timestamptz not null default now()
);

create index if not exists ig_comments_recent_idx on ig_comments (commented_at desc);

alter table ig_comments enable row level security;

-- בלי policy בכוונה: הכל נקרא ונכתב מהשרת (service role).

comment on table ig_comments is 'תגובות על פוסטים באינסטגרם. נכתב מה-webhook של Zernio, נקרא מהשרת בלבד.';
