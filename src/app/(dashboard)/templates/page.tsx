import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyTeamMember } from "@/lib/dal";
import { TemplateLibrary } from "@/components/template-library";
import {
  GENERAL_OWNER,
  loadTemplateCatalog,
  placeholdersFor,
  scopeTemplates,
  type TemplateOwner,
} from "@/lib/template-scope";

export const dynamic = "force-dynamic";

/**
 * תבניות הודעה — וואטסאפ ומייל, מקובצות לפי מי שהן שייכות לו (0061).
 *
 * כל אירוע וכל קורס מחזיקים את התבניות שלהם, ומסע של אירוע מציג רק אותן.
 * העמוד הזה הוא המבט על הכל: כל קבוצה נערכת כאן, ותבנית חדשה לאירוע נוצרת
 * בדרך כלל מדף האירוע עצמו. מה שנוצר כאן בראש העמוד הוא תבנית כללית — לכללי
 * אוטומציה, לכרטיס איש הקשר ולמסעות שלא שייכים לאירוע או לקורס.
 *
 * עד 24.11.2026 תבנית וואטסאפ הייתה ישות של מטא שחיכתה לאישור. מאז הוואטסאפ
 * יוצא דרך הגשר, ותבנית וואטסאפ היא טקסט רגיל כמו תבנית מייל.
 */
export default async function TemplatesPage() {
  await verifyTeamMember();

  const db = supabaseAdmin();
  const [catalog, eventsRes, coursesRes] = await Promise.all([
    loadTemplateCatalog(),
    db.from("events").select("id, name").order("starts_at", { ascending: false }),
    db.from("courses").select("id, name").order("name"),
  ]);
  if (eventsRes.error) throw eventsRes.error;
  if (coursesRes.error) throw coursesRes.error;

  const groups: { key: string; owner: TemplateOwner; label: string; href: string }[] = [
    ...(eventsRes.data ?? []).map((e) => ({
      key: `e-${e.id}`,
      owner: { eventId: e.id, courseId: null },
      label: e.name,
      href: `/events/${e.id}`,
    })),
    ...(coursesRes.data ?? []).map((c) => ({
      key: `c-${c.id}`,
      owner: { eventId: null, courseId: c.id },
      label: c.name,
      href: `/courses/${c.id}`,
    })),
  ];
  const withTemplates = catalog.migrated
    ? groups
        .map((g) => ({ ...g, templates: scopeTemplates(catalog, g.owner) }))
        .filter((g) => g.templates.length > 0)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="h-page">
        <div>
          <h1>תבניות הודעה</h1>
          <p>
            נוסחים שמורים לוואטסאפ ולמייל. לכל אירוע ולכל קורס יש תבניות משלו — יוצרים אותן מדף
            האירוע, בלשונית ״מסע לקוח״.
          </p>
        </div>
      </div>

      {!catalog.migrated && (
        <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn)]">
          מיגרציה 0061 עוד לא רצה, ולכן כל התבניות מוצגות כאן יחד ובכל מסע.
        </p>
      )}

      <TemplateLibrary
        templates={scopeTemplates(catalog, GENERAL_OWNER)}
        owner={GENERAL_OWNER}
        ownerLabel="כלליות"
        title="תבניות כלליות"
        note="לא שייכות לאירוע או לקורס: לכללי אוטומציה, לכרטיס איש הקשר ולמסעות כלליים."
        newLabel="תבנית כללית חדשה"
        placeholders={placeholdersFor(GENERAL_OWNER, true)}
        copySources={[]}
      />

      {withTemplates.map((g) => (
        <div key={g.key} className="flex flex-col gap-1">
          <Link href={g.href} className="px-1 text-xs text-[var(--primary)] hover:underline">
            לדף של {g.label} ←
          </Link>
          <TemplateLibrary
            templates={g.templates}
            owner={g.owner}
            ownerLabel={g.label}
            note={g.owner.eventId ? "מופיעות רק במסעות של האירוע הזה." : "מופיעות רק במסעות של הקורס הזה."}
            placeholders={placeholdersFor(g.owner)}
            copySources={[]}
          />
        </div>
      ))}
    </div>
  );
}
