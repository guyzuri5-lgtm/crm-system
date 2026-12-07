"use client";

import Link from "next/link";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  LEAD_CALLBACK,
  LEAD_IRRELEVANT,
  LEAD_NEW,
  LEAD_NEXT_RETREAT,
  LEAD_STATUS_TONES,
  PARKED_LEAD_STATUSES,
  PAYMENT_METHODS,
  type LeadStatus,
  type LeadStatusTone,
} from "@/lib/supabase/database.types";
import type { ActionResult } from "@/lib/action-result";
import {
  addLeadCallAction,
  deleteLeadCallAction,
  deleteLeadStatusAction,
  registerLeadAction,
  saveLeadStatusAction,
  updateLeadAction,
  updateLeadCallAction,
  updateRegistrantAction,
  type LeadPatch,
} from "./lead-actions";

/**
 * שלוש הלשוניות של דף האירוע: מתעניינים | נרשמים | מסע לקוח.
 *
 * הטבלאות הן כלי עבודה לשיחות טלפון, ולכן כל שינוי מוצג מיד ונשלח לשרת
 * ברקע. אם השמירה נכשלה, השורה חוזרת למצבה ומופיעה הודעה עם הסיבה.
 *
 * "מתעניינים" = כל מי שעוד לא שילם (interested / registered). "נרשמים" =
 * שלב paid: מי שגיא סימן "נרשם", או מי ששילם בגרואו.
 */

/** שיחה אחת ביומן (0064). at = הרגע שנשמרה, ISO. */
export type BoardCall = {
  id: string;
  answered: boolean;
  note: string;
  at: string;
};

export type BoardLead = {
  id: string;
  contactId: string;
  name: string;
  phone: string | null;
  status: string;
  callbackOn: string | null;
  callbackTime: string | null;
  /** "מידע" מלפני היומן. נשאר להצגה ולעריכה, ואינו נספר כשיחה. */
  notes: string;
  /** מהישנה לחדשה. מספר השיחה = המקום ברשימה. */
  calls: BoardCall[];
  answers: { label: string; answer: string; question: string }[];
  /** "5.12 · 08:33" — מעוצב בשרת, בשעון ישראל */
  enteredAt: string;
};

export type BoardRegistrant = {
  id: string;
  contactId: string;
  name: string;
  phone: string | null;
  amount: string;
  method: string;
  notes: string;
};

type Tab = "leads" | "regs" | "journey";

// ── צבעים ───────────────────────────────────────────────────────────────────

/**
 * הגוון של התג (משטח בהיר, טקסט ומסגרת בצבע) והגוון של השורה. לשורה צבע
 * בוהק ולא אסימוני ה-nav של המערכת: הצהוב והכתום שם כהים (חרדל, חלודה),
 * וגיא ביקש שאפשר יהיה להבדיל בין הסטטוסים במבט.
 */
const TONE_FG: Record<LeadStatusTone, string> = {
  neutral: "var(--muted)",
  blue: "var(--nav-blue)",
  purple: "var(--nav-purple)",
  yellow: "var(--warn)",
  orange: "var(--nav-coral)",
  red: "var(--danger)",
  green: "var(--ok)",
};
const ROW_HUE: Record<LeadStatusTone, string | null> = {
  neutral: null, // ליד חדש: שורה לבנה
  blue: "#3b82f6",
  purple: "#8b5cf6",
  yellow: "#facc15",
  orange: "#f97316",
  red: "#ef4444",
  green: "#22c55e",
};
const FREE_FG = "var(--primary)";

/** "לא ענה" על ליד חדש מעביר אותו לסטטוס הזה — אם הוא עדיין ברשימה. */
const LEAD_NO_ANSWER = "אין מענה";

function toneOf(statuses: LeadStatus[], label: string): LeadStatusTone | null {
  return statuses.find((s) => s.label === label)?.tone ?? null;
}

// ── הלוח ────────────────────────────────────────────────────────────────────

export function EventBoard({
  eventId,
  initialLeads,
  initialRegistrants,
  initialStatuses,
  callsMissing,
  journey,
}: {
  eventId: string;
  initialLeads: BoardLead[];
  initialRegistrants: BoardRegistrant[];
  initialStatuses: LeadStatus[];
  /** טבלת היומן עוד לא קיימת: 0064 לא רץ */
  callsMissing: boolean;
  journey: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("leads");
  /** null = "הכל": כל מי שבטיפול, בלי ריטריט הבא ולא רלוונטי */
  const [filter, setFilter] = useState<string | null>(null);
  const [leads, setLeads] = useState(initialLeads);
  const [regs, setRegs] = useState(initialRegistrants);
  const [statuses, setStatuses] = useState(initialStatuses);
  const [confirming, setConfirming] = useState<BoardLead | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void; error?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // הנתונים מהשרת מתחלפים אחרי revalidate — מסנכרנים, כדי שלא תישאר
  // גרסה מקומית ישנה אחרי שמישהו (או גרואו) שינה משהו.
  // (התבנית של React ל"איפוס מצב כשה-prop משתנה" — בזמן רינדור, לא ב-effect)
  const [synced, setSynced] = useState({ initialLeads, initialRegistrants, initialStatuses });
  if (
    synced.initialLeads !== initialLeads ||
    synced.initialRegistrants !== initialRegistrants ||
    synced.initialStatuses !== initialStatuses
  ) {
    setSynced({ initialLeads, initialRegistrants, initialStatuses });
    setLeads(initialLeads);
    setRegs(initialRegistrants);
    setStatuses(initialStatuses);
  }

  function showToast(next: { text: string; undo?: () => void; error?: boolean }) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(next);
    toastTimer.current = setTimeout(() => setToast(null), next.error ? 9000 : 6000);
  }

  /** מריץ פעולה, ואם נכשלה — מחזיר את המצב הקודם ומציג את הסיבה. */
  async function run(action: Promise<ActionResult>, rollback: () => void) {
    const result = await action;
    if (!result.ok) {
      rollback();
      showToast({ text: result.error, error: true });
    }
  }

  function patchLead(lead: BoardLead, patch: Partial<BoardLead>, server: LeadPatch) {
    const before = lead;
    setLeads((all) => all.map((l) => (l.id === lead.id ? { ...l, ...patch } : l)));
    void run(updateLeadAction(lead.id, eventId, server), () =>
      setLeads((all) => all.map((l) => (l.id === lead.id ? before : l)))
    );
  }

  function setCalls(leadId: string, change: (calls: BoardCall[]) => BoardCall[]) {
    setLeads((all) => all.map((l) => (l.id === leadId ? { ...l, calls: change(l.calls) } : l)));
  }

  /**
   * שיחה חדשה ביומן. מוצגת מיד; התאריך שמוצג הוא של הדפדפן, ובטעינה הבאה
   * מתחלף בזה שנרשם בשרת (שניהם אותו רגע).
   */
  function addCall(lead: BoardLead, answered: boolean, note: string) {
    const call: BoardCall = { id: crypto.randomUUID(), answered, note: note.trim(), at: new Date().toISOString() };
    const number = lead.calls.length + 1;
    setCalls(lead.id, (calls) => [...calls, call]);

    // ליד חדש שלא ענה עובר ל"אין מענה" — כך הצבע של השורה כבר אומר שניסו
    const moveTo =
      !answered && lead.status === LEAD_NEW && statuses.some((st) => st.label === LEAD_NO_ANSWER)
        ? LEAD_NO_ANSWER
        : null;
    if (moveTo) patchLead(lead, { status: moveTo }, { lead_status: moveTo });

    void run(addLeadCallAction(call.id, lead.id, eventId, answered, call.note), () =>
      setCalls(lead.id, (calls) => calls.filter((c) => c.id !== call.id))
    );
    showToast({
      text: `נרשמה שיחה ${number}${answered ? "" : " · לא ענה"}${moveTo ? ` · הסטטוס: ${moveTo}` : ""}`,
      undo: () => {
        setCalls(lead.id, (calls) => calls.filter((c) => c.id !== call.id));
        void run(deleteLeadCallAction(call.id, eventId), () =>
          setCalls(lead.id, (calls) => [...calls, call].sort((a, b) => a.at.localeCompare(b.at)))
        );
        if (moveTo) patchLead({ ...lead, status: moveTo }, { status: lead.status }, { lead_status: lead.status });
      },
    });
  }

  function editCall(lead: BoardLead, call: BoardCall, note: string) {
    setCalls(lead.id, (calls) => calls.map((c) => (c.id === call.id ? { ...c, note } : c)));
    void run(updateLeadCallAction(call.id, eventId, note), () =>
      setCalls(lead.id, (calls) => calls.map((c) => (c.id === call.id ? call : c)))
    );
  }

  function changeStatus(lead: BoardLead, status: string) {
    patchLead(lead, { status }, { lead_status: status });
    if (PARKED_LEAD_STATUSES.includes(status)) {
      showToast({
        text: `${lead.name} הועבר ל${status === LEAD_IRRELEVANT ? "לא רלוונטיים" : "ריטריט הבא"}`,
        undo: () => patchLead({ ...lead, status }, { status: lead.status }, { lead_status: lead.status }),
      });
    }
  }

  function register(lead: BoardLead, amount: string, method: string) {
    setConfirming(null);
    setLeads((all) => all.filter((l) => l.id !== lead.id));
    const reg: BoardRegistrant = {
      id: lead.id,
      contactId: lead.contactId,
      name: lead.name,
      phone: lead.phone,
      amount,
      method,
      notes: lead.notes,
    };
    setRegs((all) => [...all, reg]);
    void run(registerLeadAction(lead.id, eventId, amount, method), () => {
      setRegs((all) => all.filter((r) => r.id !== lead.id));
      setLeads((all) => [lead, ...all]);
    });
  }

  function patchRegistrant(reg: BoardRegistrant, patch: Partial<BoardRegistrant>) {
    const before = reg;
    setRegs((all) => all.map((r) => (r.id === reg.id ? { ...r, ...patch } : r)));
    void run(
      updateRegistrantAction(reg.id, eventId, {
        amount: patch.amount,
        payment_method: patch.method,
        notes: patch.notes,
      }),
      () => setRegs((all) => all.map((r) => (r.id === reg.id ? before : r)))
    );
  }

  const active = leads.filter((l) => !PARKED_LEAD_STATUSES.includes(l.status));
  const next = leads.filter((l) => l.status === LEAD_NEXT_RETREAT);
  const irrelevant = leads.filter((l) => l.status === LEAD_IRRELEVANT);
  const chips = statuses.filter((st) => !PARKED_LEAD_STATUSES.includes(st.label));

  return (
    <div className="flex flex-col gap-4">
      <nav className="mb-1 flex gap-1 overflow-x-auto [scrollbar-width:none] border-b border-[var(--border)] sm:gap-2">
        <TabButton current={tab === "leads"} onClick={() => setTab("leads")} label="מתעניינים" count={leads.length} />
        <TabButton current={tab === "regs"} onClick={() => setTab("regs")} label="נרשמים" count={regs.length} />
        <TabButton current={tab === "journey"} onClick={() => setTab("journey")} label="מסע לקוח" />
      </nav>

      {tab === "leads" && (
        <>
          {/* שורה אחת של סינון. "הכל" = מי שבטיפול. ריטריט הבא ולא רלוונטי
              נדחפים לקצה השני של השורה — "בצד" — ולא נספרים ב"הכל". */}
          <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&>*]:shrink-0">
            <FilterChip active={filter === null} onClick={() => setFilter(null)} label="הכל" count={active.length} />
            {chips.map((s) => (
              <FilterChip
                key={s.label}
                active={filter === s.label}
                onClick={() => setFilter(filter === s.label ? null : s.label)}
                label={s.label}
                tone={s.tone}
                count={active.filter((l) => l.status === s.label).length}
              />
            ))}
            <div className="ms-auto flex items-center gap-2">
              <span className="text-[11px] font-medium text-[var(--subtle)]">בצד</span>
              <FilterChip
                active={filter === LEAD_NEXT_RETREAT}
                onClick={() => setFilter(filter === LEAD_NEXT_RETREAT ? null : LEAD_NEXT_RETREAT)}
                label={LEAD_NEXT_RETREAT}
                tone={toneOf(statuses, LEAD_NEXT_RETREAT) ?? "orange"}
                count={next.length}
                quiet
              />
              <FilterChip
                active={filter === LEAD_IRRELEVANT}
                onClick={() => setFilter(filter === LEAD_IRRELEVANT ? null : LEAD_IRRELEVANT)}
                label={LEAD_IRRELEVANT}
                tone={toneOf(statuses, LEAD_IRRELEVANT) ?? "red"}
                count={irrelevant.length}
                quiet
              />
            </div>
          </div>

          {filter === LEAD_NEXT_RETREAT ? (
            <ParkedTable
              leads={next}
              onPatch={patchLead}
              empty={'מי שיסומן "ריטריט הבא" יעבור לכאן.'}
              note="אלה האנשים לפנות אליהם כשנפתח הריטריט הבא. הם לא מקבלים הודעות ממסע המתעניינים של האירוע הזה."
            />
          ) : filter === LEAD_IRRELEVANT ? (
            <ParkedTable
              leads={irrelevant}
              onPatch={patchLead}
              empty={'מי שיסומן "לא רלוונטי" יעבור לכאן.'}
              note="מי שכאן לא מקבל הודעות ממסע המתעניינים."
            />
          ) : (
            <LeadsTable
              leads={
                filter === LEAD_CALLBACK
                  ? active.filter((l) => l.status === filter).sort(byCallback)
                  : filter
                    ? active.filter((l) => l.status === filter)
                    : active
              }
              anyLeads={active.length > 0}
              statuses={statuses}
              setStatuses={setStatuses}
              onStatus={changeStatus}
              onPatch={patchLead}
              onRegister={setConfirming}
              onError={(text) => showToast({ text, error: true })}
              calls={{ missing: callsMissing, onAdd: addCall, onEdit: editCall }}
            />
          )}
        </>
      )}

      {tab === "regs" && <RegistrantsTable regs={regs} onPatch={patchRegistrant} />}

      {/* המסע מרונדר בשרת ונשאר במקומו גם כשהלשונית מוסתרת — מעבר בין
          לשוניות לא טוען אותו מחדש. */}
      <div hidden={tab !== "journey"}>{journey}</div>

      {confirming && (
        <ConfirmRegister
          lead={confirming}
          onCancel={() => setConfirming(null)}
          onConfirm={(amount, method) => register(confirming, amount, method)}
        />
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-2.5 text-sm shadow-lg"
          style={
            toast.error
              ? { background: "var(--danger)", color: "var(--background)" }
              : { background: "var(--foreground)", color: "var(--background)" }
          }
        >
          {toast.text}
          {toast.undo && (
            <button
              className="font-semibold underline"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              ביטול
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function TabButton({ current, onClick, label, count }: { current: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button
      type="button"
      // הלשונית הפעילה: רקע בגוון הראשי, קו עבה ותווית כהה — ניכרת במבט.
      // השאר שקטות: בלי רקע, ותווית אפורה.
      className={`tab inline-flex shrink-0 items-center gap-1.5 rounded-t-xl !border-b-[3px] !px-3 !py-2 text-sm font-semibold sm:gap-2 sm:!px-5 sm:!py-2.5 sm:text-base ${
        current ? "bg-[var(--primary-soft)]" : "hover:bg-[var(--surface-sunken)]"
      }`}
      aria-current={current ? "page" : undefined}
      onClick={onClick}
    >
      {label}
      {count !== undefined && (
        <span
          className={`min-w-[24px] rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${
            current ? "bg-[var(--primary)] text-[var(--on-primary)]" : "bg-[var(--surface-sunken)] text-[var(--muted)]"
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

// ── מתעניינים ───────────────────────────────────────────────────────────────

type CallsApi = {
  /** טבלת היומן עוד לא קיימת: 0064 לא רץ */
  missing: boolean;
  onAdd: (lead: BoardLead, answered: boolean, note: string) => void;
  onEdit: (lead: BoardLead, call: BoardCall, note: string) => void;
};

function LeadsTable({
  leads,
  anyLeads,
  statuses,
  setStatuses,
  onStatus,
  onPatch,
  onRegister,
  onError,
  calls,
}: {
  leads: BoardLead[];
  anyLeads: boolean;
  statuses: LeadStatus[];
  setStatuses: (s: LeadStatus[]) => void;
  onStatus: (lead: BoardLead, status: string) => void;
  onPatch: (lead: BoardLead, patch: Partial<BoardLead>, server: LeadPatch) => void;
  onRegister: (lead: BoardLead) => void;
  onError: (text: string) => void;
  calls: CallsApi;
}) {
  // יומן אחד פתוח בכל פעם: עובדים על מתעניין אחד, ושני יומנים פתוחים דוחפים
  // את שאר הרשימה מחוץ למסך.
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = leads;

  if (!leads.length) {
    return (
      <div className="card text-center text-sm text-[var(--muted)]">
        {anyLeads
          ? "אין כרגע אף אחד בסטטוס הזה."
          : "אין כרגע מתעניינים בטיפול. לידים מטופס במטא ומדף ההרשמה ייכנסו לכאן מעצמם."}
      </div>
    );
  }

  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div className="flex flex-col gap-3">
      {calls.missing && (
        <div className="card text-sm" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
          יומן השיחות עוד לא פעיל. יש להריץ את supabase/migrations/0064_lead_calls.sql ב-SQL editor של Supabase.
        </div>
      )}
      {/* בטלפון: כרטיס לכל מתעניין. הטבלה ברוחב 1180 פיקסלים, ובמסך צר
          "נרשם" ו"מידע" נשארו מחוץ למסך, מאחורי גלילה הצידה. */}
      <div className="flex flex-col gap-2 md:hidden">
        {shown.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            statuses={statuses}
            setStatuses={setStatuses}
            onStatus={onStatus}
            onPatch={onPatch}
            onRegister={onRegister}
            onError={onError}
            calls={calls}
            open={openId === lead.id}
            onToggle={() => toggle(lead.id)}
          />
        ))}
      </div>
      <div className="table-wrap hidden md:block">
        <table className="w-full min-w-[1180px]">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className="th">שם</th>
              <th className="th">טלפון</th>
              <th className="th">סטטוס</th>
              <th className="th w-[150px]">שיחות</th>
              <th className="th w-[40%]">מידע</th>
              <th className="th">נכנס</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {shown.map((lead) => {
              const tone = toneOf(statuses, lead.status);
              // סטטוס חופשי (לא מהרשימה): שורה לבנה, ופס בצבע הראשי
              const hue = tone ? ROW_HUE[tone] : null;
              const open = openId === lead.id;
              const rowBg = hue ? `color-mix(in oklab, ${hue} 24%, var(--surface))` : "var(--surface)";
              const edge = `inset -5px 0 0 ${hue ?? (tone ? "var(--border)" : FREE_FG)}`;
              return (
                <Fragment key={lead.id}>
                  <tr
                    className={`align-middle ${open ? "" : "border-b border-[var(--border)] last:border-0"}`}
                    // כל השורה בגוון הסטטוס, כדי שהרשימה תיסרק בעין לפי צבע
                    style={{ background: rowBg }}
                  >
                    <td className="td whitespace-nowrap py-1.5 font-medium" style={{ boxShadow: edge }}>
                      <Link href={`/contacts/${lead.contactId}`} className="hover:underline">
                        {lead.name}
                      </Link>
                    </td>
                    <td className="td whitespace-nowrap py-1.5" dir="ltr">
                      {lead.phone ? (
                        <a href={`tel:${lead.phone}`} className="text-[var(--muted)] hover:text-[var(--primary)]">
                          {lead.phone}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="td py-1.5">
                      <StatusPicker
                        lead={lead}
                        statuses={statuses}
                        setStatuses={setStatuses}
                        onStatus={(status) => onStatus(lead, status)}
                        onCallback={(on, time) =>
                          onPatch(lead, { callbackOn: on, callbackTime: time }, { callback_on: on, callback_time: time })
                        }
                        onError={onError}
                      />
                    </td>
                    <td className="td py-1.5">
                      <CallsButton lead={lead} open={open} onClick={() => toggle(lead.id)} />
                    </td>
                    <td className="td py-1.5">
                      <div className="flex items-center gap-2">
                        <FormAnswers answers={lead.answers} />
                        <div className="min-w-0 flex-1">
                          <LastCall lead={lead} />
                        </div>
                      </div>
                    </td>
                    <td className="td whitespace-nowrap py-1.5 text-xs tabular-nums text-[var(--muted)]">
                      {lead.enteredAt}
                    </td>
                    <td className="td py-1.5">
                      <button
                        type="button"
                        className="btn-secondary h-7 whitespace-nowrap px-2.5 text-[12.5px]"
                        onClick={() => onRegister(lead)}
                      >
                        ✓ נרשם
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-[var(--border)] last:border-0" style={{ background: rowBg }}>
                      <td colSpan={7} className="px-4 pt-0 pb-3" style={{ boxShadow: edge }}>
                        <CallLog lead={lead} calls={calls} onPatch={onPatch} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hidden text-xs text-[var(--subtle)] md:block">
        כל שינוי נשמר מיד. לחיצה על עמודת ״שיחות״ פותחת את היומן: כל סיכום נשמר כשיחה חדשה עם התאריך והשעה.
        ״נרשם״ מעביר את הליד ללשונית הנרשמים, יחד עם המידע שנאסף עליו, ועוצר את מסע המתעניינים שלו.
      </p>
    </div>
  );
}

// ── יומן השיחות ─────────────────────────────────────────────────────────────

const ISRAEL_TZ = "Asia/Jerusalem";

/** "5.12 · 14:20" בשעון ישראל — כמו "נכנס", כדי שהשניים ייקראו אותו דבר. */
function callWhen(iso: string): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", timeZone: ISRAEL_TZ }).format(date);
  const time = new Intl.DateTimeFormat("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: ISRAEL_TZ,
  }).format(date);
  return `${day} · ${time}`;
}

/** "היום" / "אתמול" / "לפני 3 ימים" — לפי ימי לוח בישראל, לא לפי 24 שעות. */
function callAgo(iso: string, now: Date): string {
  const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ISRAEL_TZ }).format(d);
  const days = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(new Date(iso)))) / 86_400_000);
  if (days <= 0) return "היום";
  if (days === 1) return "אתמול";
  if (days === 2) return "לפני יומיים";
  return `לפני ${days} ימים`;
}

/** התא של עמודת "שיחות": כמה, ומתי האחרונה. הלחיצה עליו פותחת את היומן. */
function CallsButton({ lead, open, onClick }: { lead: BoardLead; open: boolean; onClick: () => void }) {
  const last = lead.calls.at(-1);
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-start transition-colors hover:border-[var(--primary)]"
      style={
        open
          ? { borderColor: "var(--primary)", background: "var(--primary-soft)" }
          : { borderColor: "var(--border-strong)", background: "var(--surface)" }
      }
    >
      <span className="flex min-w-0 items-center gap-2">
        {/* המספר גדול: בסריקה של הרשימה זה מה שמחפשים */}
        <span
          className="min-w-[1.25ch] text-center font-[family-name:var(--font-display)] text-[22px] leading-none font-semibold tabular-nums"
          style={{ color: lead.calls.length ? "var(--foreground)" : "var(--subtle)" }}
        >
          {lead.calls.length}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-xs text-[var(--muted)]">{lead.calls.length === 1 ? "שיחה" : "שיחות"}</span>
          <span className="truncate text-xs text-[var(--muted)]" suppressHydrationWarning>
            {last ? `אחרונה ${callAgo(last.at, new Date())}` : "עוד לא התקשרת"}
          </span>
        </span>
      </span>
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        className={`h-3 w-3 shrink-0 text-[var(--primary)] transition-transform ${open ? "rotate-180" : ""}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2.5 4.5 6 8l3.5-3.5" />
      </svg>
    </button>
  );
}

function CallTag({ answered }: { answered: boolean }) {
  return (
    <span
      className="whitespace-nowrap rounded-full px-2 py-px text-[11.5px] font-semibold"
      style={
        answered
          ? { background: "var(--ok-soft)", color: "var(--ok)" }
          : { background: "var(--warn-soft)", color: "var(--warn)" }
      }
    >
      {answered ? "ענה" : "לא ענה"}
    </span>
  );
}

/** עמודת "מידע": השיחה האחרונה. בלי שיחות — המידע מלפני היומן. */
function LastCall({ lead }: { lead: BoardLead }) {
  const last = lead.calls.at(-1);
  if (!last) {
    return (
      <p className="line-clamp-2 px-2 text-sm leading-snug text-[var(--muted)]">
        {lead.notes || <span className="text-[var(--subtle)]">—</span>}
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-2">
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--muted)]">
        <span className="whitespace-nowrap tabular-nums">
          שיחה {lead.calls.length} · {callWhen(last.at)}
        </span>
        <CallTag answered={last.answered} />
      </span>
      {last.note && <p className="line-clamp-2 text-sm leading-snug">{last.note}</p>}
    </div>
  );
}

/**
 * היומן הפתוח: כל השיחות, החדשה למעלה, ותיבה לשיחה הבאה. כל שמירה מוסיפה
 * שיחה ולא דורסת את הקודמות. "לא ענה" נרשם בלחיצה אחת, בלי לכתוב.
 */
function CallLog({
  lead,
  calls,
  onPatch,
}: {
  lead: BoardLead;
  calls: CallsApi;
  onPatch: (lead: BoardLead, patch: Partial<BoardLead>, server: LeadPatch) => void;
}) {
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const next = lead.calls.length + 1;
  const now = new Date();

  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.max(el.scrollHeight, 88)}px`;
    }
  }, [draft]);

  function save(answered: boolean) {
    if (answered && !draft.trim()) return;
    calls.onAdd(lead, answered, draft);
    setDraft("");
  }

  return (
    <div className="grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:gap-6">
      <div className="flex min-w-0 flex-col">
        <span className="mb-2 text-xs font-semibold text-[var(--muted)]">
          {lead.calls.length ? "יומן שיחות · החדשה למעלה" : "יומן שיחות"}
        </span>
        {!lead.calls.length && (
          <p className="py-1 text-sm text-[var(--subtle)]">עוד אין שיחות. השיחה הראשונה שתשמור תופיע כאן כ״שיחה 1״.</p>
        )}
        <ol className="flex flex-col">
          {lead.calls
            .map((call, i) => ({ call, number: i + 1 }))
            .reverse()
            .map(({ call, number }) => (
              <li key={call.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums"
                    style={
                      call.answered
                        ? { background: "var(--primary-soft)", color: "var(--primary)" }
                        : { background: "var(--surface-sunken)", color: "var(--muted)" }
                    }
                  >
                    {number}
                  </span>
                  <span className="min-h-2 w-0.5 flex-1 bg-[var(--border)]" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <b>שיחה {number}</b>
                    <span className="tabular-nums text-[var(--muted)]">{callWhen(call.at)}</span>
                    <CallTag answered={call.answered} />
                    <span className="text-xs text-[var(--subtle)]" suppressHydrationWarning>
                      {callAgo(call.at, now)}
                    </span>
                  </div>
                  <div className="-mx-2">
                    <NotesCell
                      value={call.note}
                      placeholder={call.answered ? "מה עלה בשיחה…" : "+ הערה"}
                      onSave={(note) => calls.onEdit(lead, call, note)}
                    />
                  </div>
                </div>
              </li>
            ))}
        </ol>
        {lead.notes && (
          <div className="mt-1 border-t border-[var(--border)] pt-2">
            <span className="text-xs font-semibold text-[var(--muted)]">מידע מלפני היומן</span>
            <div className="-mx-2">
              <NotesCell
                value={lead.notes}
                placeholder="מידע…"
                onSave={(notes) => onPatch(lead, { notes }, { notes })}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5 border-[var(--border)] md:border-s md:ps-6">
        <label htmlFor={`call-${lead.id}`} className="text-[13px] font-semibold">
          שיחה {next} <span className="font-normal text-[var(--muted)]">· התאריך והשעה נרשמים לבד</span>
        </label>
        <textarea
          id={`call-${lead.id}`}
          ref={ref}
          value={draft}
          disabled={calls.missing}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save(true);
            }
          }}
          placeholder="מה עלה בשיחה…"
          className="input min-h-[88px] resize-none overflow-hidden leading-normal"
        />
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-primary h-11 flex-1 justify-center md:flex-none md:px-5"
            disabled={calls.missing || !draft.trim()}
            onClick={() => save(true)}
          >
            שמור סיכום
          </button>
          <button
            type="button"
            className="btn-secondary h-11 flex-1 justify-center md:flex-none md:px-4"
            style={{ color: "var(--warn)" }}
            disabled={calls.missing}
            onClick={() => save(false)}
          >
            לא ענה
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[var(--subtle)]">
          ״לא ענה״ רושם שיחה בלי שצריך לכתוב כלום. כל שמירה מוסיפה שיחה חדשה ולא דורסת את הקודמות.
        </p>
      </div>
    </div>
  );
}

/** "054-123-4567" → "972541234567", לקישור wa.me. null אם אינו נראה כנייד. */
function waLink(phone: string | null): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = `972${digits.slice(1)}`;
  if (digits.length < 11 || digits.length > 16) return null;
  return `https://wa.me/${digits}`;
}

/**
 * מתעניין אחד בטלפון. אותם נתונים ואותה שמירה כמו שורת הטבלה, בסדר של
 * שיחה: מי, איפה הוא עומד, מה ידוע עליו, ושלוש פעולות בגודל אגודל.
 */
function LeadCard({
  lead,
  statuses,
  setStatuses,
  onStatus,
  onPatch,
  onRegister,
  onError,
  calls,
  open,
  onToggle,
}: {
  lead: BoardLead;
  statuses: LeadStatus[];
  setStatuses: (s: LeadStatus[]) => void;
  onStatus: (lead: BoardLead, status: string) => void;
  onPatch: (lead: BoardLead, patch: Partial<BoardLead>, server: LeadPatch) => void;
  onRegister: (lead: BoardLead) => void;
  onError: (text: string) => void;
  calls: CallsApi;
  open: boolean;
  onToggle: () => void;
}) {
  const tone = toneOf(statuses, lead.status);
  const hue = tone ? ROW_HUE[tone] : null;
  const wa = waLink(lead.phone);
  return (
    <div
      className="rounded-xl border border-[var(--border)] p-3"
      style={{
        background: hue ? `color-mix(in oklab, ${hue} 12%, var(--surface))` : "var(--surface)",
        boxShadow: `inset -4px 0 0 ${hue ?? (tone ? "var(--border-strong)" : FREE_FG)}`,
      }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <Link href={`/contacts/${lead.contactId}`} className="truncate text-[15px] font-semibold hover:underline">
          {lead.name}
        </Link>
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--subtle)]">{lead.enteredAt}</span>
      </div>

      <div className="mt-2">
        <StatusPicker
          lead={lead}
          statuses={statuses}
          setStatuses={setStatuses}
          onStatus={(status) => onStatus(lead, status)}
          onCallback={(on, time) =>
            onPatch(lead, { callbackOn: on, callbackTime: time }, { callback_on: on, callback_time: time })
          }
          onError={onError}
          wrap
        />
      </div>

      {lead.answers.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {lead.answers.map((a) => {
            const v = verdict(a.answer);
            return (
              <span
                key={a.question}
                className="inline-flex max-w-full items-center gap-1 rounded-md bg-[var(--surface)] px-1.5 py-0.5 text-[11px] ring-1 ring-[var(--border)] ring-inset"
              >
                <span className="shrink-0 text-[var(--muted)]">{a.label}:</span>
                <b className="truncate" style={{ color: v.color }}>
                  {v.word}
                </b>
              </span>
            );
          })}
        </div>
      )}

      <div className="mt-2">
        <CallsButton lead={lead} open={open} onClick={onToggle} />
      </div>
      {open ? (
        <div className="-mx-1 mt-2">
          <CallLog lead={lead} calls={calls} onPatch={onPatch} />
        </div>
      ) : (
        (lead.calls.length > 0 || lead.notes) && (
          <div className="-mx-2 mt-1.5">
            <LastCall lead={lead} />
          </div>
        )
      )}

      <div className="mt-2 flex gap-2">
        {lead.phone && (
          <a href={`tel:${lead.phone}`} className="btn-secondary h-10 flex-1 justify-center text-sm">
            חיוג
          </a>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className="btn-secondary h-10 flex-1 justify-center text-sm">
            וואטסאפ
          </a>
        )}
        <button
          type="button"
          className="btn-secondary h-10 flex-1 justify-center text-sm font-semibold"
          style={{ color: "var(--ok)" }}
          onClick={() => onRegister(lead)}
        >
          ✓ נרשם
        </button>
      </div>
    </div>
  );
}

/**
 * צ'יפ סינון: נקודה בצבע הסטטוס — אותו צבע של השורות בטבלה — כך שהשורה
 * העליונה היא גם המקרא. נבחר = רקע בגוון הסטטוס ומסגרת בצבעו.
 * quiet = הקבוצה שבצד: בלי מסגרת עד שבוחרים בה.
 */
function FilterChip({
  active,
  onClick,
  label,
  count,
  tone,
  quiet,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  tone?: LeadStatusTone;
  quiet?: boolean;
}) {
  const color = tone ? TONE_FG[tone] : "var(--primary)";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-8 items-center gap-2 rounded-full border ps-3 pe-1.5 text-[13px] font-medium transition-[background-color,border-color,color] duration-150 ${
        active
          ? "text-[var(--foreground)]"
          : quiet
            ? "border-transparent text-[var(--muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--foreground)]"
            : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
      }`}
      style={
        active
          ? {
              background: `color-mix(in oklab, ${color} 13%, var(--surface))`,
              borderColor: `color-mix(in oklab, ${color} 55%, var(--surface))`,
            }
          : undefined
      }
    >
      {tone && <i className="block size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />}
      {label}
      <span
        className="min-w-[22px] rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular-nums"
        style={{
          background: active ? `color-mix(in oklab, ${color} 22%, var(--surface))` : "var(--surface-sunken)",
          color: active ? "var(--foreground)" : "var(--subtle)",
        }}
      >
        {count}
      </span>
    </button>
  );
}

/** תשובות טופס הלידים: תווית קצרה וכן/לא בצבע, השאלה המלאה בריחוף. */
function FormAnswers({ answers }: { answers: BoardLead["answers"] }) {
  if (!answers.length) return null;
  return (
    <div className="flex shrink-0 flex-col items-start gap-0.5">
      {answers.map((a) => {
        const v = verdict(a.answer);
        return (
          <span
            key={a.question}
            title={`${a.question}\n← ${a.answer}`}
            className="inline-flex max-w-[220px] items-center gap-1 rounded-md bg-[var(--surface)] px-1.5 py-0.5 text-[11px] ring-1 ring-[var(--border)] ring-inset"
          >
            <span className="shrink-0 text-[var(--muted)]">{a.label}:</span>
            <b className="truncate" style={{ color: v.color }}>
              {v.word}
            </b>
          </span>
        );
      })}
    </div>
  );
}

function verdict(answer: string): { word: string; color: string } {
  // "לא בטוח" לפני "לא": אחרת הוא נתפס כ"לא" אדום
  if (/אשמח להבין|לא בטוח|אולי/.test(answer)) return { word: "לא בטוח", color: "var(--warn)" };
  if (answer.startsWith("כן")) return { word: "כן", color: "var(--ok)" };
  if (answer.startsWith("לא")) return { word: "לא", color: "var(--danger)" };
  return { word: answer, color: "var(--foreground)" };
}

/** תג סטטוס שנפתח לתפריט: רשימה, כתיבה חופשית, ועריכת הרשימה. */
// ── מתי לחזור ───────────────────────────────────────────────────────────────

/**
 * חלק ביום נשמר בעמודת השעה הקיימת (callback_time) כשעה קבועה — כך אין צורך
 * במיגרציה, והמיון לפי תאריך ואז שעה ממיין גם לפי בוקר→צהריים→ערב. שעה ישנה
 * שהוקלדה לפני כן משויכת לחלק שהיא נופלת בו.
 */
const DAY_PARTS = [
  { key: "morning", label: "בוקר", time: "09:00" },
  { key: "noon", label: "צהריים", time: "13:00" },
  { key: "evening", label: "ערב", time: "19:00" },
] as const;

function dayPartOf(time: string | null): (typeof DAY_PARTS)[number]["key"] | null {
  if (!time) return null;
  const hour = Number(time.slice(0, 2));
  if (hour < 12) return "morning";
  if (hour < 17) return "noon";
  return "evening";
}

/** "2026-12-07" של היום בשעון ישראל — אותה צורה של שדה התאריך. */
function todayInIsrael(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ISRAEL_TZ }).format(new Date());
}

function overdue(on: string | null): boolean {
  return !!on && on < todayInIsrael();
}

/** "לחזור אליו": הקרוב ביותר למעלה. בלי תאריך — בסוף, לפי סדר הכניסה. */
function byCallback(a: BoardLead, b: BoardLead): number {
  const day = (a.callbackOn ?? "9999-99-99").localeCompare(b.callbackOn ?? "9999-99-99");
  if (day) return day;
  return (a.callbackTime ?? "99:99").localeCompare(b.callbackTime ?? "99:99");
}

function StatusPicker({
  lead,
  statuses,
  setStatuses,
  onStatus,
  onCallback,
  onError,
  wrap = false,
}: {
  lead: BoardLead;
  statuses: LeadStatus[];
  setStatuses: (s: LeadStatus[]) => void;
  onStatus: (status: string) => void;
  onCallback: (on: string | null, time: string | null) => void;
  onError: (text: string) => void;
  /** בכרטיס צר: שדות "לחזור אליו" יורדים שורה במקום לדחוק את התג */
  wrap?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [free, setFree] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false);
        setEditing(false);
      }
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const tone = toneOf(statuses, lead.status);
  const fg = tone ? TONE_FG[tone] : FREE_FG;

  function pick(status: string) {
    setOpen(false);
    if (status !== lead.status) onStatus(status);
  }

  return (
    <div ref={ref} className={`relative flex items-center gap-1.5 whitespace-nowrap ${wrap ? "flex-wrap" : ""}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex max-w-[160px] items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold"
        // על שורה צבועה התג עומד על משטח בהיר, אחרת הוא נבלע ברקע של עצמו
        style={{ color: fg, boxShadow: `inset 0 0 0 1px ${fg}` }}
      >
        <i aria-hidden className="block size-1.5 shrink-0 rounded-full" style={{ background: fg }} />
        <span className="truncate">{lead.status}</span>
        <span aria-hidden className="opacity-60">
          ▾
        </span>
      </button>

      {lead.status === LEAD_CALLBACK && (
        // יום, ולידו חלק ביום — לא שעה מדויקת. "לחזור ביום שני" בלי חלק ביום
        // הוא תשובה לגיטימית, ולכן שני השדות נפרדים.
        <div className="flex items-center gap-1">
          <input
            type="date"
            value={lead.callbackOn ?? ""}
            onChange={(e) => onCallback(e.target.value || null, lead.callbackTime)}
            className={`input w-[118px] px-1.5 py-0 text-xs ${wrap ? "h-9" : "h-7"}`}
            style={overdue(lead.callbackOn) ? { borderColor: "var(--danger)", color: "var(--danger)" } : undefined}
            title={overdue(lead.callbackOn) ? "התאריך עבר" : undefined}
            aria-label="באיזה יום לחזור אליו"
          />
          <div role="group" aria-label="באיזה חלק של היום" className="flex overflow-hidden rounded-lg border border-[var(--border-strong)]">
            {DAY_PARTS.map((part) => {
              const on = dayPartOf(lead.callbackTime) === part.key;
              return (
                <button
                  key={part.key}
                  type="button"
                  aria-pressed={on}
                  // לחיצה שנייה על החלק שנבחר מנקה אותו
                  onClick={() => onCallback(lead.callbackOn, on ? null : part.time)}
                  // בכרטיס של הטלפון: גובה של אגודל
                  className={`font-medium transition-colors not-last:border-e not-last:border-[var(--border)] ${
                    wrap ? "h-[34px] px-2.5 text-[13px]" : "h-[26px] px-1.5 text-[11.5px]"
                  }`}
                  style={
                    on
                      ? { background: "var(--primary-soft)", color: "var(--primary)", fontWeight: 600 }
                      : { background: "var(--surface)", color: "var(--muted)" }
                  }
                >
                  {part.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {open && (
        <div className="absolute top-full right-0 z-30 mt-1 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 whitespace-normal shadow-lg">
          {!editing ? (
            <>
              {statuses.map((s) => (
                <button
                  type="button"
                  key={s.label}
                  onClick={() => pick(s.label)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-[var(--surface-sunken)]"
                >
                  <i className="block size-2 rounded-full" style={{ background: TONE_FG[s.tone] }} />
                  <span className="flex-1">{s.label}</span>
                  {s.label === lead.status && <span className="text-[var(--primary)]">✓</span>}
                </button>
              ))}
              <div className="my-1 border-t border-[var(--border)]" />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const value = free.trim();
                  if (value) {
                    setFree("");
                    pick(value);
                  }
                }}
                className="flex gap-1 px-1 pb-1"
              >
                <input
                  value={free}
                  onChange={(e) => setFree(e.target.value)}
                  maxLength={40}
                  placeholder="או לכתוב סטטוס חופשי…"
                  className="input h-8 min-w-0 flex-1 text-xs"
                />
                <button type="submit" className="btn-secondary h-8 px-2 text-xs">
                  שמירה
                </button>
              </form>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="w-full rounded-lg px-2 py-1 text-start text-xs text-[var(--primary)] hover:underline"
              >
                עריכת רשימת הסטטוסים
              </button>
            </>
          ) : (
            <StatusEditor statuses={statuses} setStatuses={setStatuses} onDone={() => setEditing(false)} onError={onError} />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * עריכת הרשימה. כל שורה נשמרת ביציאה מהשדה, לחיצה על הנקודה מחליפה צבע.
 * הסטטוסים שהמערכת נשענת עליהם (fixed) — שם קבוע, אבל הצבע ניתן לשינוי.
 */
function StatusEditor({
  statuses,
  setStatuses,
  onDone,
  onError,
}: {
  statuses: LeadStatus[];
  setStatuses: (s: LeadStatus[]) => void;
  onDone: () => void;
  onError: (text: string) => void;
}) {
  const [drafts, setDrafts] = useState(() => statuses.map((s) => s.label));
  const [newLabel, setNewLabel] = useState("");
  const [, startTransition] = useTransition();

  function save(prev: string | null, label: string, tone: LeadStatusTone, optimistic: LeadStatus[]) {
    const before = statuses;
    setStatuses(optimistic);
    startTransition(async () => {
      const result = await saveLeadStatusAction(prev, label, tone);
      if (!result.ok) {
        setStatuses(before);
        setDrafts(before.map((s) => s.label));
        onError(result.error);
      }
    });
  }

  function cycleTone(s: LeadStatus) {
    const i = LEAD_STATUS_TONES.indexOf(s.tone);
    const tone = LEAD_STATUS_TONES[(i + 1) % LEAD_STATUS_TONES.length];
    save(s.label, s.label, tone, statuses.map((x) => (x.label === s.label ? { ...x, tone } : x)));
  }

  function rename(s: LeadStatus, i: number) {
    const label = drafts[i].trim();
    if (!label || label === s.label) {
      setDrafts((d) => d.map((v, j) => (j === i ? s.label : v)));
      return;
    }
    save(s.label, label, s.tone, statuses.map((x) => (x.label === s.label ? { ...x, label } : x)));
  }

  function remove(s: LeadStatus) {
    const before = statuses;
    setStatuses(statuses.filter((x) => x.label !== s.label));
    setDrafts((d) => d.filter((v) => v !== s.label));
    startTransition(async () => {
      const result = await deleteLeadStatusAction(s.label);
      if (!result.ok) {
        setStatuses(before);
        setDrafts(before.map((x) => x.label));
        onError(result.error);
      }
    });
  }

  function add() {
    const label = newLabel.trim();
    if (!label) return;
    setNewLabel("");
    setDrafts((d) => [...d, label]);
    save(null, label, "neutral", [
      ...statuses,
      { label, tone: "neutral", position: statuses.length, fixed: false, created_at: "" },
    ]);
  }

  return (
    <div className="flex flex-col gap-1 p-1">
      {statuses.map((s, i) => (
        <div key={s.label} className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => cycleTone(s)}
            title="החלפת צבע"
            className="grid size-6 shrink-0 place-items-center rounded-md hover:bg-[var(--surface-sunken)]"
          >
            <i className="block size-2.5 rounded-full" style={{ background: TONE_FG[s.tone] }} />
          </button>
          <input
            value={drafts[i] ?? s.label}
            disabled={s.fixed}
            onChange={(e) => setDrafts((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
            onBlur={() => rename(s, i)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            maxLength={40}
            className="input h-7 min-w-0 flex-1 text-xs disabled:opacity-70"
          />
          {s.fixed ? (
            <span className="w-5" title="סטטוס קבוע — המערכת נשענת עליו" />
          ) : (
            <button
              type="button"
              onClick={() => remove(s)}
              className="w-5 text-sm text-[var(--danger)]"
              aria-label={`מחיקת ${s.label}`}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="mt-1 flex gap-1"
      >
        <input
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          maxLength={40}
          placeholder="סטטוס חדש…"
          className="input h-7 min-w-0 flex-1 text-xs"
        />
        <button type="submit" className="btn-secondary h-7 px-2 text-xs">
          הוספה
        </button>
      </form>
      <button type="button" onClick={onDone} className="btn-secondary mt-1 h-7 text-xs">
        סיום
      </button>
    </div>
  );
}

/**
 * תיבת טקסט שנראית כמו טקסט רגיל עד שלוחצים עליה, וגדלה עם התוכן.
 * נשמרת ביציאה מהשדה, לא בכל הקשה.
 */
function NotesCell({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [draft]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft)}
      placeholder={placeholder}
      className="block w-full resize-none overflow-hidden rounded-md border border-transparent bg-transparent px-2 py-0.5 text-sm leading-snug text-[var(--foreground)] transition-colors placeholder:text-[var(--subtle)] hover:border-[var(--border)] focus:border-[var(--primary)] focus:bg-[var(--surface)] focus:outline-none"
    />
  );
}

// ── ריטריט הבא / לא רלוונטיים ─────────────────────────────────────────────

function ParkedTable({
  leads,
  onPatch,
  empty,
  note,
}: {
  leads: BoardLead[];
  onPatch: (lead: BoardLead, patch: Partial<BoardLead>, server: LeadPatch) => void;
  empty: string;
  note: string;
}) {
  if (!leads.length) {
    return <div className="card text-center text-sm text-[var(--muted)]">אין כאן אף אחד. {empty}</div>;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="table-wrap">
        <table className="w-full">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className="th">שם</th>
              <th className="th">טלפון</th>
              <th className="th w-1/2 min-w-[200px]">מידע</th>
              <th className="th">נכנס</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => (
              <tr key={lead.id} className="tr-hover border-b border-[var(--border)] align-top last:border-0">
                <td className="td font-medium">
                  <Link href={`/contacts/${lead.contactId}`} className="hover:underline">
                    {lead.name}
                  </Link>
                </td>
                <td className="td whitespace-nowrap text-[var(--muted)]" dir="ltr">
                  {lead.phone ?? "—"}
                </td>
                <td className="td">
                  <FormAnswers answers={lead.answers} />
                  <NotesCell
                    value={lead.notes}
                    placeholder="מה עלה בשיחה…"
                    onSave={(notes) => onPatch(lead, { notes }, { notes })}
                  />
                </td>
                <td className="td whitespace-nowrap text-xs tabular-nums text-[var(--muted)]">{lead.enteredAt}</td>
                <td className="td">
                  <button
                    type="button"
                    className="btn-ghost whitespace-nowrap text-xs"
                    onClick={() => onPatch(lead, { status: LEAD_NEW }, { lead_status: LEAD_NEW })}
                  >
                    החזרה למתעניינים
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[var(--subtle)]">{note}</p>
    </div>
  );
}

// ── נרשמים ──────────────────────────────────────────────────────────────────

function RegistrantsTable({
  regs,
  onPatch,
}: {
  regs: BoardRegistrant[];
  onPatch: (reg: BoardRegistrant, patch: Partial<BoardRegistrant>) => void;
}) {
  if (!regs.length) {
    return (
      <div className="card text-center text-sm text-[var(--muted)]">
        עוד אין נרשמים. לחיצה על ״נרשם״ ברשימת המתעניינים, או תשלום בגרואו, מעבירים לכאן.
      </div>
    );
  }
  const total = regs.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const missing = regs.filter((r) => !Number(r.amount)).length;

  return (
    <div className="table-wrap">
      <table className="w-full">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className="th">שם</th>
            <th className="th">טלפון</th>
            <th className="th w-[120px]">סכום</th>
            <th className="th w-[130px]">מקור תשלום</th>
            <th className="th w-[45%] min-w-[200px]">הערות</th>
          </tr>
        </thead>
        <tbody>
          {regs.map((r) => (
            <tr key={r.id} className="tr-hover border-b border-[var(--border)] align-top">
              <td className="td font-medium">
                <Link href={`/contacts/${r.contactId}`} className="hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className="td whitespace-nowrap text-[var(--muted)]" dir="ltr">
                {r.phone ?? "—"}
              </td>
              <td className="td">
                <AmountInput value={r.amount} onSave={(amount) => onPatch(r, { amount })} />
              </td>
              <td className="td">
                <select
                  value={r.method}
                  onChange={(e) => onPatch(r, { method: e.target.value })}
                  className="input h-8 w-full py-0"
                  aria-label="מקור תשלום"
                >
                  <option value="">בחירה…</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </td>
              <td className="td">
                <NotesCell value={r.notes} placeholder="הערות…" onSave={(notes) => onPatch(r, { notes })} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-[var(--surface-sunken)]">
            <td className="td font-semibold" colSpan={2}>
              {regs.length} נרשמים
              {missing > 0 && (
                <span className="ms-2 text-xs font-normal text-[var(--warn)]">· {missing} בלי סכום</span>
              )}
            </td>
            <td className="td font-semibold tabular-nums" colSpan={3}>
              ₪{total.toLocaleString("he-IL")}{" "}
              <span className="text-xs font-normal text-[var(--muted)]">הכנסות צפויות עד עכשיו</span>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function AmountInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-[var(--subtle)]">
        ₪
      </span>
      <input
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ""))}
        onBlur={() => draft !== value && onSave(draft)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder="0"
        className="input h-8 w-full pr-6 tabular-nums"
        aria-label="סכום"
      />
    </div>
  );
}

// ── אישור "נרשם" ────────────────────────────────────────────────────────────

function ConfirmRegister({
  lead,
  onCancel,
  onConfirm,
}: {
  lead: BoardLead;
  onCancel: () => void;
  onConfirm: (amount: string, method: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div role="dialog" aria-modal="true" className="card flex w-full max-w-[420px] flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold">לסמן את {lead.name} כנרשם?</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            הוא יעבור ללשונית הנרשמים, יחד עם המידע שכתבת עליו, ויפסיק לקבל הודעות ממסע המתעניינים.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="field-label">
            סכום ששילם
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-[var(--subtle)]">
                ₪
              </span>
              <input
                autoFocus
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="אפשר גם אחר כך"
                className="input w-full pr-6"
              />
            </div>
          </label>
          <label className="field-label">
            מקור תשלום
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="input w-full">
              <option value="">בחירה…</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            ביטול
          </button>
          <button type="button" className="btn-primary" onClick={() => onConfirm(amount, method)}>
            ✓ כן, נרשם
          </button>
        </div>
      </div>
    </div>
  );
}
