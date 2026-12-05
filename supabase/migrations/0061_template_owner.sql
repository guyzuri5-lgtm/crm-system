-- ── לכל אירוע ולכל קורס — התבניות שלו ───────────────────────────────────────
--
-- עד עכשיו כל התבניות ישבו ברשימה אחת, וכשבנו מסע לריטריט ראו גם את
-- התבניות של הקורס הדיגיטלי. מעכשיו תבנית יכולה להיות שייכת לאירוע אחד או
-- לקורס אחד, ומסע של אירוע מציג רק את התבניות של האירוע.
--
--   event_id / course_id — הבעלים. שניהם ריקים = תבנית כללית (כללי אוטומציה,
--                          כרטיס איש הקשר, מסעות שלא שייכים לאירוע או לקורס).
--                          לכל היותר אחד מהם מלא.
--
-- set null ולא cascade: מחיקת אירוע לא אמורה למחוק נוסח שאולי עדיין משמש
-- מסע או כלל. התבנית פשוט חוזרת להיות כללית.

alter table message_templates
  add column if not exists event_id uuid references events (id) on delete set null,
  add column if not exists course_id uuid references courses (id) on delete set null;

alter table message_templates drop constraint if exists message_templates_one_owner;
alter table message_templates
  add constraint message_templates_one_owner check (event_id is null or course_id is null);

create index if not exists message_templates_event_idx on message_templates (event_id) where event_id is not null;
create index if not exists message_templates_course_idx on message_templates (course_id) where course_id is not null;

-- ── שיוך התבניות הקיימות ────────────────────────────────────────────────────
--
-- תבנית שכל השימושים שלה הם באירוע אחד בלבד עוברת לאותו אירוע, וכך גם לקורס.
-- תבנית שמשמשת בשני מקומות שונים, או בכלל אוטומציה, או בשום מקום — נשארת
-- כללית. כך אף כרטיסייה קיימת לא מאבדת את התבנית שלה מהרשימה.

with uses as (
  select s.template_id,
         nullif(j.entry_value ->> 'event_id', '') as event_id,
         nullif(j.entry_value ->> 'course_id', '') as course_id
  from journey_steps s
  join journeys j on j.id = s.journey_id
  union all
  select r.template_id, r.event_id::text, null
  from event_reminders r
  union all
  select a.action_template_id, null, null
  from automation_rules a
),
owners as (
  select template_id,
         count(distinct coalesce('e:' || event_id, 'c:' || course_id, 'general')) as owner_count,
         max(event_id) as event_id,
         max(course_id) as course_id
  from uses
  group by template_id
)
update message_templates t
set event_id = case when o.event_id is not null then o.event_id::uuid end,
    course_id = case when o.event_id is null and o.course_id is not null then o.course_id::uuid end
from owners o
where o.template_id = t.id
  and o.owner_count = 1
  and (o.event_id is not null or o.course_id is not null)
  and t.event_id is null
  and t.course_id is null
  -- מסע שמצביע על אירוע שנמחק היה מפיל את כל העדכון על המפתח הזר.
  and (o.event_id is null or exists (select 1 from events e where e.id::text = o.event_id))
  and (o.event_id is not null or exists (select 1 from courses c where c.id::text = o.course_id));
