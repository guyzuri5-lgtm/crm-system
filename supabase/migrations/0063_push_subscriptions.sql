-- 0063: התראות לטלפון על מתעניין חדש.
--
-- כל שורה היא מכשיר אחד שאישר התראות מתוך האפליקציה (הגדרות → התראות).
-- endpoint הוא הכתובת שהדפדפן/אפל/גוגל נתנו למכשיר; p256dh ו-auth הם
-- המפתחות שמצפינים את ההודעה אליו. מכשיר שהסיר את האפליקציה מחזיר 404/410
-- בשליחה, והשורה שלו נמחקת אוטומטית (src/lib/push.ts).
--
-- בטוח להריץ שוב.

create table if not exists push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

alter table push_subscriptions enable row level security;

-- בלי policy בכוונה: הקריאה והכתיבה נעשות מהשרת (service role), ואין גישה
-- מהדפדפן.

comment on table push_subscriptions is
  'מכשירים שאישרו התראות מה-CRM. נכתב ונקרא מהשרת בלבד.';
