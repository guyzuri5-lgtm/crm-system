-- 0065: הודעות אינסטגרם (DM) בתוך ה-CRM.
--
-- גיא רצה לראות מי כתב לו או הגיב לסטורי בלי לפתוח את אינסטגרם. מטא שולחת
-- כל הודעה ל-/api/webhooks/instagram, והיא נשמרת כאן; משם יוצאת התראה לטלפון,
-- והמסך /instagram מציג את השיחות.
--
-- ig_threads  — שיחה אחת לכל אדם (igsid = המזהה שאינסטגרם נותן לו מול החשבון שלנו)
-- ig_messages — ההודעות עצמן, בשני הכיוונים. mid ייחודי: מטא חוזרת על webhook
--               שלא נענה מהר, והודעה כפולה הייתה מקפיצה שתי התראות.
--
-- בטוח להריץ שוב.

create table if not exists ig_threads (
  igsid              text primary key,
  username           text,
  name               text,
  profile_pic        text,
  /** מתי נשלפו השם והתמונה. ריק = עוד לא, או שהשליפה נכשלה */
  profile_fetched_at timestamptz,
  last_message_at    timestamptz,
  last_preview       text,
  /** ההודעה האחרונה *מהאדם*. ממנה נספר חלון 24 השעות שבו אפשר לענות */
  last_inbound_at    timestamptz,
  unread_count       integer not null default 0,
  created_at         timestamptz not null default now()
);

create index if not exists ig_threads_recent_idx on ig_threads (last_message_at desc);

create table if not exists ig_messages (
  id          uuid primary key default gen_random_uuid(),
  mid         text not null unique,
  igsid       text not null references ig_threads (igsid) on delete cascade,
  direction   text not null check (direction in ('in', 'out')),
  /** text | story_reply | story_mention | image | video | audio | share | reel | other */
  kind        text not null default 'text',
  text        text,
  /** הסטורי שעליו הגיבו, או שבו תייגו. הכתובת של מטא פגה אחרי זמן מה */
  story_url   text,
  /** תמונה/סרטון/הקלטה שצורפו */
  media_url   text,
  sent_at     timestamptz not null,
  raw         jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists ig_messages_thread_idx on ig_messages (igsid, sent_at desc);

alter table ig_threads enable row level security;
alter table ig_messages enable row level security;

-- בלי policy בכוונה: הכל נקרא ונכתב מהשרת (service role).

comment on table ig_threads is 'שיחות אינסטגרם (DM). נכתב מה-webhook, נקרא מהשרת בלבד.';
comment on table ig_messages is 'הודעות אינסטגרם בשני הכיוונים. mid ייחודי נגד כפילויות.';
