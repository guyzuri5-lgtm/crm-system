import type { StatusColor } from "@/lib/status-colors";

// Hand-written to match supabase/migrations/0001_init.sql (+ 0002, 0003).
//
// Once the project is linked to a real Supabase project, regenerate this from the
// live schema instead of hand-editing it further:
//   npx supabase gen types typescript --project-id <ref> > src/lib/supabase/database.types.ts

// הסטטוסים אינם עוד רשימה קשיחה: מ-0003_statuses.sql הם שורות בטבלת
// contact_statuses שהצוות מנהל מהדשבורד, ו-contacts.status הוא text עם מפתח זר
// לשם הסטטוס. לכן זה string ולא איחוד ליטרלים — הוולידציה עברה מהטיפוסים
// לזמן ריצה, מול בסיס הנתונים (ראו src/lib/statuses.ts).
export type ContactStatus = string;

/** סוגי קלט לשדה איש קשר — נאכפים גם ב-check constraint ב-0006_fields.sql */
export const FIELD_INPUT_TYPES = [
  "text",
  "longtext",
  "number",
  "date",
  "email",
  "phone",
  "url",
] as const;
export type FieldInputType = (typeof FIELD_INPUT_TYPES)[number];

/** builtin = עמודה אמיתית ב-contacts | custom = מפתח בתוך contacts.custom */
export type FieldKind = "builtin" | "custom";

export type InteractionType =
  | "whatsapp_in"
  | "whatsapp_out"
  | "email_out"
  | "manual_note"
  // נוסף ב-0002_quiz.sql — נרשם ביומן איש הקשר כשמישהו ממלא את שאלון הצ'אקרות
  | "quiz_submitted"
  // נוספו ב-0005_booking.sql — קביעת פגישה וביטולה
  | "booking_created"
  | "booking_cancelled"
  // נוסף ב-0013_course_leads.sql — השארת פרטים בדף הנחיתה של קורס המדיטציה.
  // הדף, ה-webhook והטבלה ירדו ב-0041 ואף שורה לא נשאה את הערך הזה מעולם;
  // הוא נשאר ב-enum כי הסרת ערך מ-enum בפוסטגרס דורשת בנייה מחדש של הטיפוס
  // ושל שני ה-views שתלויים בו — סיכון אמיתי בתמורה לניקיון בלבד.
  | "course_lead"
  // נוסף ב-0024_events.sql — הרשמה לאירוע דרך דף ההרשמה הציבורי
  | "event_registered"
  // נוסף ב-0028_courses.sql — הרשמה לקורס דיגיטלי
  | "course_registered"
  // נוסף ב-0052_guide_lead_type.sql — פתיחת מדריך חינמי באתר (/api/leads/website).
  // שורה ראשונה בתוכן = שם המדריך; ממנה נבנית התווית ברשימה ובכרטיס.
  | "guide_lead";

/** סוגי רשומה בשאלון, לפי סדר עולה של "חום" הליד */
export const QUIZ_KINDS = ["anonymous", "lead", "booking_click"] as const;
export type QuizKind = (typeof QUIZ_KINDS)[number];

export const QUIZ_KIND_LABELS: Record<QuizKind, string> = {
  anonymous: "אנונימי",
  lead: "השאיר פרטים",
  booking_click: "יצא לקבוע פגישה",
};

/** מה מכניס איש קשר למסע. כולם ניתנים לזיהוי בשאילתה מהקרון. */
export const JOURNEY_ENTRY_TYPES = [
  "status",
  "quiz",
  "booking",
  // נוסף ב-0024: מתעניין באירוע מסוים — הראשון שדורש *איזה* אירוע, ולכן
  // entry_value נושא event_id בדיוק כפי שהוא נושא status לכניסה לפי סטטוס.
  "event_interest",
  // נוסף ב-0028: אותו דפוס בדיוק, עם course_id ב-entry_value.
  "course_interest",
  // נוסף ב-0034: הראשון שמדבר עם מי שכבר *קנה*, ולכן גם היחיד שמסונן
  // בזמן (ראו enrollForJourney). "שילם" הוא מצב קבוע, ובלי הסינון כל
  // לקוח מאי־פעם היה נכנס למסע ליווי ברגע שהוא נדלק.
  "course_paid",
  // נוסף ב-0044: השאיר פרטים בטופס לידים של מטא, בלי קשר לקורס או לאירוע.
  // entry_value נושא form_id לטופס מסוים, או נשאר ריק — וריק כאן פירושו
  // "כל טופס", בכוונה: אפשר להקים את המסע לפני שהקמפיין עלה, כשעוד אין
  // אף טופס מוכר במערכת.
  "lead_form",
] as const;
export type JourneyEntryType = (typeof JOURNEY_ENTRY_TYPES)[number];

export const JOURNEY_ENTRY_LABELS: Record<JourneyEntryType, string> = {
  status: "נכנס לסטטוס",
  quiz: "מילא את השאלון",
  booking: "קבע פגישה",
  // מ-0039 הכניסה היא כל מי שנרשם ועדיין לא שילם, ולא רק מי שסומן "מתעניין".
  // הטופס הציבורי כותב 'registered', ולכן הניסוח הישן החריג בשקט את כל מי
  // שנרשם מדף נחיתה — כלומר את הקהל שהמסע הזה נועד לו.
  event_interest: "נרשם לאירוע ועדיין לא שילם",
  course_interest: "נרשם לקורס ועדיין לא שילם",
  course_paid: "רכש את הקורס",
  lead_form: "השאיר פרטים בטופס לידים",
};

/**
 * האם השלב רץ. עם stop_on_reply כבוי, שני שלבים עוקבים עם תנאים הפוכים הם
 * שני מסלולים — וזו ההסתעפות.
 */
/**
 * ממה נמדד הזמן של כרטיסייה בודדת.
 *
 * שלושה ולא שניים, כי "בוקר של הפגישה" אינו מרחק ממנה אלא שעה ביום: לפגישה
 * ב-15:00 הבוקר הוא שש שעות לפני, ולפגישה ב-11:00 שעתיים.
 */
export const STEP_TIMINGS = ["relative", "booking_offset", "booking_day_at"] as const;
export type StepTiming = (typeof STEP_TIMINGS)[number];

export const STEP_TIMING_LABELS: Record<StepTiming, string> = {
  relative: "אחרי הכרטיסייה שלפניה",
  booking_offset: "מרחק מהפגישה",
  booking_day_at: "שעה ביום, סביב הפגישה",
};

export const JOURNEY_CONDITIONS = ["always", "if_replied", "if_not_replied"] as const;
export type JourneyCondition = (typeof JOURNEY_CONDITIONS)[number];

export const JOURNEY_CONDITION_LABELS: Record<JourneyCondition, string> = {
  always: "תמיד",
  if_replied: "רק אם ענה",
  if_not_replied: "רק אם לא ענה",
};

export const JOURNEY_STATES = [
  "active",
  "completed",
  "stopped_replied",
  "stopped_manual",
  // שניהם נוספו ב-0039. שניהם "נעצר", ובכל זאת נפרדים: האחד הוא הצלחת המסע
  // והשני סופו, ומסך התוצאות היה משקר אילו קרא לשניהם "סיים".
  "stopped_purchased",
  "stopped_unsubscribed",
] as const;
export type JourneyState = (typeof JOURNEY_STATES)[number];

export const JOURNEY_STATE_LABELS: Record<JourneyState, string> = {
  active: "במסע",
  completed: "סיים",
  stopped_replied: "נעצר — ענה",
  stopped_manual: "נעצר ידנית",
  stopped_purchased: "נעצר — קנה",
  stopped_unsubscribed: "נעצר — הסיר את עצמו",
};

// ── נוספו ב-0022_newsletters.sql ────────────────────────────────────────

/**
 * מצב הניוזלטר. "שלח עכשיו" נכנס כ-scheduled עם scheduled_at=now() ולא כ-sending:
 * השליחה בפועל תמיד דרך הקרון, כדי ששליחה ל-200 איש לא תיחסם על טיימאאוט
 * של הדפדפן.
 */
export const NEWSLETTER_STATUSES = ["draft", "scheduled", "sending", "sent", "canceled"] as const;
export type NewsletterStatus = (typeof NEWSLETTER_STATUSES)[number];

export const NEWSLETTER_STATUS_LABELS: Record<NewsletterStatus, string> = {
  draft: "טיוטה",
  scheduled: "מתוזמן",
  sending: "בשליחה",
  sent: "נשלח",
  canceled: "בוטל",
};

export const NEWSLETTER_RECIPIENT_STATUSES = ["pending", "sent", "failed"] as const;
export type NewsletterRecipientStatus = (typeof NEWSLETTER_RECIPIENT_STATUSES)[number];

/** בלוק תוכן אחד בגוף הניוזלטר, לפי הסדר שבו נערך. */
export type NewsletterBlock =
  | { type: "text"; html: string }
  | { type: "image"; url: string; alt: string }
  /** רק המזהה, לא הכתובת המלאה — במייל אין iframe, ולכן נשלחת תמונה שמקושרת ליוטיוב. */
  | {
      type: "youtube";
      videoId: string;
      caption: string;
      /** כותרת שמופיעה מעל הסרטון במייל, כדי שיהיה ברור במה מדובר. לא חובה. */
      title?: string;
      /**
       * תמונת הסרטון עם כפתור "פליי" צרוב בה (src/lib/youtube-thumb.ts).
       * חסרה בניוזלטרים ישנים — ואז נשלחת תמונת יוטיוב הרגילה.
       */
      thumbUrl?: string;
    }
  /**
   * כפתור: טקסט וכתובת.
   *
   * הבלוק היחיד שמייצר קישור שנועד ללחיצה. כתובת שמודביקה לתוך בלוק טקסט
   * אינה הופכת לקישור — הטקסט עובר כמו שהוא — ולכן היא נראית תקינה בג'ימייל
   * (שמקשר בעצמו) ומתה ב-Outlook. כאן הקישור קיים באמת, ולכן גם נספר.
   */
  | { type: "button"; label: string; url: string };

export const NEWSLETTER_BLOCK_TYPES = ["text", "image", "youtube", "button"] as const;
export type NewsletterBlockType = (typeof NEWSLETTER_BLOCK_TYPES)[number];

/**
 * מי מקבל. statuses = רק אנשי קשר שנמצאים כרגע באחד מהסטטוסים האלה.
 *
 * excludeEvents — מי שהשאיר פרטים לאחד האירועים האלה (בכל שלב: מתעניין,
 * נרשם או שילם) לא מקבל, גם אם הוא בקהל. השם נשמר לצד המזהה כתמונת מצב,
 * כדי שההיסטוריה תדע להציג "בלי ריטריט אפריל" גם אחרי שהאירוע נמחק.
 * לא חובה: ניוזלטרים מלפני השדה הזה פשוט לא החריגו כלום.
 */
export type NewsletterAudience = ({ type: "all" } | { type: "statuses"; statuses: string[] }) & {
  excludeEvents?: { id: string; name: string }[];
};

// ── נוספו ב-0024_events.sql ─────────────────────────────────────────────

/**
 * שלב ההרשמה לאירוע, לפי סדר עולה של מחויבות.
 *
 * "מתעניין" אינו כישלון של "שילם" אלא שלב לפניו: הוא מי שהאירוע מלא עבורו,
 * או שהשאיר פרטים ולא סיים תשלום. השלב עולה בדרגה בלבד (ראו stageRank
 * ב-src/lib/events.ts) — הרשמה חוזרת לא מורידה מי ששילם בחזרה למתעניין.
 */
export const EVENT_STAGES = ["interested", "registered", "paid"] as const;
export type EventStage = (typeof EVENT_STAGES)[number];

// ── מעקב מתעניינים (0060) ────────────────────────────────────────────────────

export const PAYMENT_METHODS = ["העברה", "ביט", "פייבוקס", "אשראי", "מזומן"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const LEAD_STATUS_TONES = ["neutral", "blue", "purple", "yellow", "orange", "red", "green"] as const;
export type LeadStatusTone = (typeof LEAD_STATUS_TONES)[number];

/** הסטטוסים שהקוד נשען עליהם. השמות זהים לשורות ה-fixed שב-0060. */
export const LEAD_NEW = "ליד חדש";
export const LEAD_CALLBACK = "לחזור אליו";
export const LEAD_NEXT_RETREAT = "ריטריט הבא";
export const LEAD_IRRELEVANT = "לא רלוונטי";
/** סטטוסים שמוציאים את הליד מהרשימה הפעילה לתת-לשונית משלו, ומהמסע. */
export const PARKED_LEAD_STATUSES: readonly string[] = [LEAD_NEXT_RETREAT, LEAD_IRRELEVANT];

export type LeadStatus = Database["public"]["Tables"]["lead_statuses"]["Row"];

export const EVENT_STAGE_LABELS: Record<EventStage, string> = {
  interested: "מתעניין",
  registered: "נרשם, לא שילם",
  paid: "שילם",
};

/** מאיפה הגיעה ההרשמה. meta שמור לקליטת לידים ממטא (שלב 6). */
export const EVENT_SOURCES = ["landing", "meta", "manual", "grow"] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export const EVENT_SOURCE_LABELS: Record<EventSource, string> = {
  landing: "דף הרשמה",
  meta: "מטא",
  manual: "ידני",
  grow: "תשלום בגרואו",
};

/**
 * ממה נספר מועד התזכורת (0027).
 *
 * event מתזמן את כל הנרשמים לאותו רגע ("יום לפני"); purchase נותן לכל אחד
 * שעון משלו, שמתחיל ברגע שהוא שילם ("שעה אחרי הרכישה").
 */
export const EVENT_REMINDER_BASES = ["event", "purchase"] as const;
export type EventReminderBasis = (typeof EVENT_REMINDER_BASES)[number];

export const EVENT_REMINDER_BASIS_LABELS: Record<EventReminderBasis, string> = {
  event: "לפני האירוע",
  purchase: "אחרי הרכישה",
};

/**
 * שדה מותאם אחד בטופס ההרשמה.
 *
 * ה-key הוא המפתח שתחתיו נשמרת התשובה ב-event_registrations.answers, ולכן
 * הוא נוצר פעם אחת ואינו משתנה עם התווית: שינוי הניסוח של שאלה לא אמור
 * לנתק אותה מהתשובות שכבר נאספו.
 */
export type EventCustomField = {
  key: string;
  label: string;
  type: "text" | "select";
  /** רק ל-type=select */
  options: string[];
};

export const EVENT_FIELD_TYPE_LABELS: Record<EventCustomField["type"], string> = {
  text: "טקסט חופשי",
  select: "בחירה מרשימה",
};

// ── נוספו ב-0028_courses.sql ────────────────────────────────────────────

/**
 * שלבי ההרשמה לקורס — *אותם* שלושה של אירוע, ובכוונה.
 *
 * הטיפוס מוגדר כשם נרדף ולא כרשימה שנייה: שתי רשימות זהות נפרדות זו מזו
 * עם הזמן, וכל פונקציה שמשרתת את שניהם (strongerStage, מוני השלבים) הייתה
 * צריכה להכריע בין שני טיפוסים שאומרים בדיוק אותו דבר.
 */
export const COURSE_STAGES = EVENT_STAGES;
export type CourseStage = EventStage;

/**
 * התוויות, לעומת זאת, כן משלהן — כי הן מדברות על מוצר אחר. באירוע "נרשם"
 * הוא מי שתפס מקום באולם; בקורס אין מקומות, ומה שקרה בפועל הוא שהוא התחיל
 * את התהליך ולא סיים תשלום.
 */
export const COURSE_STAGE_LABELS: Record<CourseStage, string> = {
  interested: "מתעניין",
  registered: "התחיל, לא שילם",
  paid: "לקוח בקורס",
};

/**
 * מאיפה הגיעה ההרשמה.
 *
 * 'legacy' ירד ב-0041 יחד עם ה-webhook של דף הנחיתה הישן. הוא נועד לענות על
 * "מתי אפשר לכבות את הדף הישן", והתשובה התבררה כ"מזמן": אף שורה לא נשאה
 * אותו מעולם.
 */
export const COURSE_SOURCES = ["landing", "meta", "manual"] as const;
export type CourseSource = (typeof COURSE_SOURCES)[number];

export const COURSE_SOURCE_LABELS: Record<CourseSource, string> = {
  landing: "דף הרשמה",
  meta: "מטא",
  manual: "ידני",
};

/** שדה מותאם בטופס הקורס. מבנה זהה לאירוע — ראו EventCustomField. */
export type CourseCustomField = EventCustomField;


// ── נוספו ב-0030_webhook_inbox.sql ──────────────────────────────────────

/**
 * מקורות ה-webhook שנשמרים בתיבה הנכנסת.
 *
 * הטיפוס קיים בקוד ולא כאילוץ במסד (ראו הערה במיגרציה): הוא נועד לתפוס שגיאת
 * הקלדה בכתיבה, לא למנוע קליטה של payload שהגיע ממקור חדש.
 */
export const WEBHOOK_SOURCES = ["meta", "grow", "instagram"] as const;
export type WebhookSource = (typeof WEBHOOK_SOURCES)[number];

export const WEBHOOK_SOURCE_LABELS: Record<WebhookSource, string> = {
  meta: "לידים ממטא",
  grow: "תשלומים מגרואו",
  instagram: "הודעות ותגובות מאינסטגרם",
};

/** לאן טופס של מטא מפנה: אירוע או קורס. */
export const META_FORM_TARGET_TYPES = ["event", "course"] as const;
export type MetaFormTargetType = (typeof META_FORM_TARGET_TYPES)[number];

export const META_FORM_TARGET_TYPE_LABELS: Record<MetaFormTargetType, string> = {
  event: "אירוע",
  course: "קורס",
};

export const BOOKING_LOCATIONS = ["google_meet", "phone", "in_person"] as const;
export type BookingLocation = (typeof BOOKING_LOCATIONS)[number];

export const BOOKING_LOCATION_LABELS: Record<BookingLocation, string> = {
  google_meet: "Google Meet",
  phone: "שיחת טלפון",
  in_person: "פגישה פרונטלית",
};

export const BOOKING_STATUSES = ["confirmed", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const MESSAGE_CHANNELS = ["email", "whatsapp"] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const AUTOMATION_TRIGGER_TYPES = ["status_change", "time_since_no_reply"] as const;
export type AutomationTriggerType = (typeof AUTOMATION_TRIGGER_TYPES)[number];

export interface StatusChangeTriggerValue {
  from_status?: ContactStatus;
}

export interface TimeSinceNoReplyTriggerValue {
  days: number;
  status: ContactStatus;
}

// Every table needs Row/Insert/Update/Relationships (the last one just `[]` here,
// since we never rely on supabase-js auto-resolving embedded-select types — the two
// places that embed a relation, in automation-engine.ts, use an explicit
// `.returns<T>()` cast instead) and the schema needs Views/Functions, even if empty,
// or supabase-js's generic resolution silently collapses every table's types to
// `never`. This mirrors what `supabase gen types` itself emits — see
// @supabase/postgrest-js's GenericTable/GenericSchema.
type Relationships = [];

export type Database = {
  public: {
    Tables: {
      contacts: {
        Row: {
          id: string;
          full_name: string | null;
          phone: string | null;
          email: string | null;
          status: ContactStatus;
          source: string;
          tags: string[];
          /** wa_id של Meta — המספר בפורמט בינלאומי בלי +, "972501234567" */
          whatsapp_id: string | null;
          last_incoming_message_at: string | null;
          /** 0059 — כתב "הסר". מאז לא יוצא אליו וואטסאפ אוטומטי (src/lib/send.ts). */
          whatsapp_opted_out_at: string | null;
          /** נוסף ב-0022 — ביקש לצאת מרשימת התפוצה. חוסם ניוזלטרים ומסעות שיווקיים (0039). */
          unsubscribed_at: string | null;
          notes: string | null;
          /** ערכי השדות המותאמים, ממופתחים לפי contact_fields.key */
          custom: Record<string, string>;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["contacts"]["Row"]>;
        Update: Partial<Database["public"]["Tables"]["contacts"]["Row"]>;
        Relationships: Relationships;
      };
      contact_fields: {
        Row: {
          id: string;
          key: string;
          label: string;
          kind: FieldKind;
          input_type: FieldInputType;
          sort_order: number;
          show_in_table: boolean;
          editable: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["contact_fields"]["Row"]> & {
          key: string;
          label: string;
          kind: FieldKind;
        };
        Update: Partial<Database["public"]["Tables"]["contact_fields"]["Row"]>;
        Relationships: Relationships;
      };
      contact_statuses: {
        Row: {
          id: string;
          name: string;
          color: StatusColor;
          sort_order: number;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["contact_statuses"]["Row"]> & {
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["contact_statuses"]["Row"]>;
        Relationships: Relationships;
      };
      quiz_progress: {
        Row: {
          session_id: string;
          reached_step: number;
          total_steps: number;
          reached_label: string | null;
          completed: boolean;
          source: string | null;
          utm: Record<string, string>;
          first_seen_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["quiz_progress"]["Row"]> & {
          session_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["quiz_progress"]["Row"]>;
        Relationships: Relationships;
      };
      quiz_submissions: {
        Row: {
          id: string;
          session_id: string;
          contact_id: string | null;
          kind: QuizKind;
          full_name: string | null;
          email: string | null;
          phone: string | null;
          consent: boolean;
          lowest_chakra: string | null;
          lowest_chakra_name: string | null;
          scores: Record<string, number>;
          statuses: Record<string, string>;
          answers: { id: number; chakra: string; text: string; score: number | null }[];
          balance_index: number | null;
          balance_display: number | null;
          mean_score: number | null;
          spread: number | null;
          source: string | null;
          utm: Record<string, string>;
          profile: {
            gender?: string | null;
            age?: string | null;
            romantic?: number | null;
            career?: number | null;
            energy?: number | null;
            pain?: string[];
          };
          booking_clicked_at: string | null;
          results_email_sent_at: string | null;
          submitted_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["quiz_submissions"]["Row"]> & {
          session_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["quiz_submissions"]["Row"]>;
        Relationships: Relationships;
      };
      interactions: {
        Row: {
          id: string;
          contact_id: string;
          type: InteractionType;
          content: string | null;
          /** idMessage של וואטסאפ, לדה-דופליקציה של webhooks. ריק לשורות פנימיות. */
          external_id: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["interactions"]["Row"]> & {
          contact_id: string;
          type: InteractionType;
        };
        Update: Partial<Database["public"]["Tables"]["interactions"]["Row"]>;
        Relationships: Relationships;
      };
      message_templates: {
        Row: {
          id: string;
          channel: MessageChannel;
          name: string;
          subject: string | null;
          body: string;
          /** שם התבנית כפי שאושרה ב-Meta. ריק = ניתנת לשליחה רק בתוך חלון 24 השעות. */
          meta_template_name: string | null;
          /** קוד השפה שאיתו אושרה ("he", "en_US"). חייב להתאים בדיוק. */
          meta_language_code: string;
          /** מה ממלא את {{1}}, {{2}} ... לפי הסדר, כמציינים של המערכת. */
          meta_variables: string[];
          /** נוספו ב-0015 — תמונת מצב מסונכרנת מ-Meta, לא מקור אמת */
          meta_template_id: string | null;
          /** APPROVED | PENDING | REJECTED | PAUSED | DISABLED | MISSING */
          meta_status: string | null;
          meta_category: string | null;
          meta_rejected_reason: string | null;
          meta_synced_at: string | null;
          /** נוספו ב-0061 — הבעלים של התבנית. שניהם ריקים = תבנית כללית. */
          event_id: string | null;
          course_id: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["message_templates"]["Row"]> & {
          channel: MessageChannel;
          name: string;
          body: string;
        };
        Update: Partial<Database["public"]["Tables"]["message_templates"]["Row"]>;
        Relationships: Relationships;
      };
      automation_rules: {
        Row: {
          id: string;
          trigger_type: AutomationTriggerType;
          trigger_value: StatusChangeTriggerValue | TimeSinceNoReplyTriggerValue;
          action_channel: MessageChannel;
          action_template_id: string;
          active: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["automation_rules"]["Row"]> & {
          trigger_type: AutomationTriggerType;
          action_channel: MessageChannel;
          action_template_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["automation_rules"]["Row"]>;
        Relationships: Relationships;
      };
      team_members: {
        Row: {
          id: string;
          full_name: string | null;
          email: string;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["team_members"]["Row"]> & {
          id: string;
          email: string;
        };
        Update: Partial<Database["public"]["Tables"]["team_members"]["Row"]>;
        Relationships: Relationships;
      };
      automation_rule_runs: {
        Row: {
          rule_id: string;
          contact_id: string;
          fired_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["automation_rule_runs"]["Row"]> & {
          rule_id: string;
          contact_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["automation_rule_runs"]["Row"]>;
        Relationships: Relationships;
      };
      cron_heartbeat: {
        Row: {
          id: boolean;
          /** מתי הריצה האחרונה התחילה. */
          last_started_at: string | null;
          /**
           * מתי היא הסתיימה — בהצלחה או בשגיאה. ההבחנה יושבת ב-last_error
           * ולא כאן, כדי שמתזמן שרץ ונופל לא ייראה כמתזמן שלא רץ.
           */
          last_finished_at: string | null;
          /** הסיכום שה-endpoint החזיר, לתחקור בלי לוגים של Vercel. */
          last_summary: Record<string, unknown> | null;
          last_error: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["cron_heartbeat"]["Row"]>;
        Update: Partial<Database["public"]["Tables"]["cron_heartbeat"]["Row"]>;
        Relationships: Relationships;
      };
      whatsapp_settings: {
        Row: {
          id: boolean;
          /** תקרת תבניות יומית. בלם *עלות*: כל תבנית שנמסרת מחויבת על ידי Meta. */
          daily_limit: number;
          /** המתג הכללי: עוצר כל שליחה אוטומטית, גם מייל. יושב בהגדרות ← בלמי שליחה. */
          paused: boolean;
          /** 0058 — עוצר רק את הוואטסאפ האוטומטי. יושב בדף הוואטסאפ. */
          whatsapp_paused: boolean;
          /** 0058 — רווח אקראי בין הודעות אוטומטיות, בשניות. הגשר אוכף אותו בתור שלו. */
          min_gap_seconds: number;
          max_gap_seconds: number;
          /** 0058 — שבוע חימום: התקרה עולה מ-15 עד daily_limit (src/lib/whatsapp-warmup.ts). */
          warmup_enabled: boolean;
          warmup_started_at: string | null;
          /** 0059 — שעות שקטות לוואטסאפ האוטומטי (src/lib/whatsapp-warmup.ts). */
          quiet_hours_enabled: boolean;
          quiet_start_hour: number;
          quiet_end_hour: number;
          quiet_shabbat: boolean;
          /** 0059 — המייל האחרון על ניתוק הגשר, כדי לא לשלוח אחד בכל ריצה. */
          bridge_alert_sent_at: string | null;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["whatsapp_settings"]["Row"]>;
        Update: Partial<Database["public"]["Tables"]["whatsapp_settings"]["Row"]>;
        Relationships: Relationships;
      };
      booking_settings: {
        Row: {
          id: boolean;
          timezone: string;
          calendar_id: string;
          busy_calendar_ids: string[];
          brand_name: string;
          /** אירוע יום־שלם ביומן חוסם זמינות. ברירת המחדל: לא — ראו 0008. */
          block_all_day_events: boolean;
          host_name: string | null;
          host_title: string | null;
          /** כתובת ציבורית מלאה בבאקט booking-assets */
          host_photo_url: string | null;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["booking_settings"]["Row"]>;
        Update: Partial<Database["public"]["Tables"]["booking_settings"]["Row"]>;
        Relationships: Relationships;
      };
      booking_event_types: {
        Row: {
          id: string;
          slug: string;
          name: string;
          description: string | null;
          duration_minutes: number;
          buffer_before_minutes: number;
          buffer_after_minutes: number;
          min_notice_hours: number;
          max_days_ahead: number;
          slot_interval_minutes: number;
          location: BookingLocation;
          location_details: string | null;
          color: StatusColor;
          set_contact_status: string | null;
          active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["booking_event_types"]["Row"]> & {
          slug: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["booking_event_types"]["Row"]>;
        Relationships: Relationships;
      };
      booking_availability: {
        Row: {
          id: string;
          /** null = ברירת המחדל הגלובלית, שחלה על כל סוג פגישה בלי שעות משלו */
          event_type_id: string | null;
          /** 0 = ראשון */
          weekday: number;
          /** דקות מחצות, שעת קיר באזור הזמן שב-booking_settings */
          start_minute: number;
          end_minute: number;
        };
        Insert: Partial<Database["public"]["Tables"]["booking_availability"]["Row"]> & {
          weekday: number;
          start_minute: number;
          end_minute: number;
        };
        Update: Partial<Database["public"]["Tables"]["booking_availability"]["Row"]>;
        Relationships: Relationships;
      };
      booking_blackouts: {
        Row: {
          id: string;
          starts_at: string;
          ends_at: string;
          reason: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["booking_blackouts"]["Row"]> & {
          starts_at: string;
          ends_at: string;
        };
        Update: Partial<Database["public"]["Tables"]["booking_blackouts"]["Row"]>;
        Relationships: Relationships;
      };
      booking_date_overrides: {
        Row: {
          id: string;
          event_type_id: string | null;
          /** "YYYY-MM-DD" — תאריך, לא רגע בזמן */
          override_date: string;
          /** שניהם null = לא זמין באותו יום כלל */
          start_minute: number | null;
          end_minute: number | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["booking_date_overrides"]["Row"]> & {
          override_date: string;
        };
        Update: Partial<Database["public"]["Tables"]["booking_date_overrides"]["Row"]>;
        Relationships: Relationships;
      };
      bookings: {
        Row: {
          id: string;
          event_type_id: string;
          contact_id: string | null;
          starts_at: string;
          ends_at: string;
          status: BookingStatus;
          invitee_name: string;
          invitee_email: string;
          invitee_phone: string | null;
          invitee_notes: string | null;
          invitee_timezone: string;
          google_event_id: string | null;
          google_meet_url: string | null;
          cancel_token: string;
          cancelled_at: string | null;
          cancelled_by: "invitee" | "team" | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["bookings"]["Row"]> & {
          event_type_id: string;
          starts_at: string;
          ends_at: string;
          invitee_name: string;
          invitee_email: string;
        };
        Update: Partial<Database["public"]["Tables"]["bookings"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0016_journeys.sql ──────────────────────────────────────
      journeys: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          entry_type: JourneyEntryType;
          /**
           * הערך הנלווה לטריגר: {"status":"..."} לכניסה לפי סטטוס,
           * {"event_id":"..."} לאירוע, {"course_id":"..."} לקורס,
           * {"form_id":"..."} לטופס לידים — ושם ריק פירושו כל הטפסים.
           */
          entry_value: { status?: string; event_id?: string; course_id?: string; form_id?: string };
          active: boolean;
          /** נוסף ב-0017 — תגובה של הלקוח מסיימת את המסע כולו */
          stop_on_reply: boolean;
          /**
           * נוסף ב-0039 — דיוור שיווקי ולא הודעה תפעולית.
           *
           * קובע שלושה דברים בשליחת מייל: ערוץ broadcast ב-Postmark, קישור
           * הסרה בגוף ההודעה ובכותרת, וכיבוד unsubscribed_at. false = תפעולי,
           * וזו ברירת המחדל כדי שמסע "הנה הקישור לקורס" לא ייחסם ממי
           * שהסיר את עצמו מהניוזלטר.
           */
          marketing: boolean;
          /**
           * נוסף ב-0039 — איזו רכישה מסיימת את המסע. ריק = אף אחת.
           *
           * אותה צורה כמו entry_value ומאותה סיבה. המוצר כאן אינו בהכרח זה
           * שבכניסה: מגנט לידים הוא קורס אחד, והרכישה שהוא מוביל אליה היא
           * קורס אחר.
           */
          stop_on_purchase: { course_id?: string; event_id?: string } | null;
          /**
           * נוספו ב-0031 — מיקום צומת הכניסה על הלוח. null = לא נגרר מעולם,
           * והלוח מציב אותו בעוגן הימני. לשלבים עצמם יש pos_x/pos_y משלהם
           * ב-journey_steps; לכניסה אין שורה שם, כי היא צומת וירטואלי.
           */
          entry_pos_x: number | null;
          entry_pos_y: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["journeys"]["Row"]> & { name: string; entry_type: JourneyEntryType };
        Update: Partial<Database["public"]["Tables"]["journeys"]["Row"]>;
        Relationships: Relationships;
      };
      journey_steps: {
        Row: {
          id: string;
          journey_id: string;
          /** ימים להמתנה *לפני* השלב. הקרון רץ פעם ביום, ולכן יום הוא היחידה. */
          wait_days: number;
          /** נוסף ב-0021 — רק ל-relative: יישור לשעה ביום אחרי הוספת הימים. ריק = באותה שעה כמו הקודמת. */
          relative_at_minutes: number | null;
          channel: MessageChannel;
          template_id: string;
          /** דקות מ-starts_at של הפגישה. שלילי = לפני. */
          offset_minutes: number;
          /** נוספו ב-0020 — התזמון ירד מהמסע אל הכרטיסייה */
          timing: StepTiming;
          /** 0 = יום הפגישה, ‎-1 = היום שלפניו */
          day_offset: number;
          /** דקות מחצות בשעון הלקוח. 540 = 09:00 */
          day_at_minutes: number;
          /** נוספו ב-0019 — מיקום הכרטיסייה על המשטח */
          pos_x: number;
          pos_y: number;
          /** שם קצר לכרטיסייה; אותה תבנית יכולה להופיע בכמה מסלולים */
          label: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["journey_steps"]["Row"]> & {
          journey_id: string;
          channel: MessageChannel;
          template_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["journey_steps"]["Row"]>;
        Relationships: Relationships;
      };
      journey_edges: {
        Row: {
          id: string;
          journey_id: string;
          /** ריק = יוצאת מנקודת הכניסה למסע */
          from_step_id: string | null;
          to_step_id: string;
          condition: JourneyCondition;
          /** סדר הבדיקה כשיוצאות כמה קשתות מאותו צומת. הראשונה שמתאימה זוכה. */
          priority: number;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["journey_edges"]["Row"]> & {
          journey_id: string;
          to_step_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["journey_edges"]["Row"]>;
        Relationships: Relationships;
      };
      journey_enrollments: {
        Row: {
          id: string;
          journey_id: string;
          contact_id: string;
          /** ריק = טרם התחיל, או שהצומת נמחק */
          current_step_id: string | null;
          /** חגורת ביטחון נגד מעגלים בגרף */
          steps_taken: number;
          next_run_at: string;
          /** נוסף ב-0018 — הפגישה שאליה הצירוף קשור, במסע מעוגן-פגישה */
          booking_id: string | null;
          /** ר' JOURNEY_STATES — הורחב ב-0039 בשני מצבי עצירה */
          state: JourneyState;
          enrolled_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["journey_enrollments"]["Row"]> & {
          journey_id: string;
          contact_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["journey_enrollments"]["Row"]>;
        Relationships: Relationships;
      };
      journey_step_runs: {
        Row: {
          id: string;
          enrollment_id: string;
          step_id: string;
          sent_at: string;
          /** נוסף ב-0038 — מזהה ההודעה אצל הספק, המפתח ל-message_receipts. */
          external_id: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["journey_step_runs"]["Row"]> & {
          enrollment_id: string;
          step_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["journey_step_runs"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0022_newsletters.sql ───────────────────────────────────
      newsletters: {
        Row: {
          id: string;
          subject: string;
          blocks: NewsletterBlock[];
          audience: NewsletterAudience;
          status: NewsletterStatus;
          scheduled_at: string | null;
          sent_count: number;
          failed_count: number;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["newsletters"]["Row"]> & {
          subject: string;
        };
        Update: Partial<Database["public"]["Tables"]["newsletters"]["Row"]>;
        Relationships: Relationships;
      };
      /**
       * תמונת מצב של הקהל ברגע שהשליחה התחילה. השורות נוצרות פעם אחת, ומהן
       * הקרון יודע למי כבר שלח — מה שהופך שליחה שנפרסת על כמה ריצות לבטוחה.
       */
      newsletter_recipients: {
        Row: {
          id: string;
          newsletter_id: string;
          contact_id: string;
          status: NewsletterRecipientStatus;
          error: string | null;
          /** נוסף ב-0037 — MessageID של Postmark, המפתח ל-message_receipts. */
          message_id: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["newsletter_recipients"]["Row"]> & {
          newsletter_id: string;
          contact_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["newsletter_recipients"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0024_events.sql ────────────────────────────────────────
      events: {
        Row: {
          id: string;
          /** הכתובת הציבורית: /event/{slug} */
          slug: string;
          name: string;
          subtitle: string | null;
          description: string | null;
          starts_at: string;
          location: string | null;
          /** null = בלי הגבלת מקומות */
          capacity: number | null;
          grow_link: string | null;
          custom_fields: EventCustomField[];
          /** תמונת רקע לחלק העליון, מהבאקט media (0023) */
          header_image_url: string | null;
          form_description: string | null;
          button_text: string;
          show_datetime: boolean;
          show_capacity: boolean;
          thankyou_title: string;
          thankyou_text: string | null;
          thankyou_show_calendar: boolean;
          thankyou_show_image: boolean;
          /** פעיל = דף ההרשמה פתוח *וגם* מפורסם באתר (0050) */
          active: boolean;
          created_at: string;
          // ── נוספו ב-0050_wordpress_sync.sql ──
          ends_at: string | null;
          price: number | null;
          short_description: string | null;
        } & WordPressSyncColumns;
        Insert: Partial<Database["public"]["Tables"]["events"]["Row"]> & {
          slug: string;
          name: string;
          starts_at: string;
        };
        Update: Partial<Database["public"]["Tables"]["events"]["Row"]>;
        Relationships: Relationships;
      };
      event_registrations: {
        Row: {
          id: string;
          event_id: string;
          contact_id: string;
          /** interested | registered | paid — עולה בדרגה בלבד */
          stage: EventStage;
          source: EventSource;
          /** התשובות לשדות המותאמים, ממופתחות לפי EventCustomField.key */
          answers: Record<string, string>;
          created_at: string;
          paid_at: string | null;
          // ── נוספו ב-0060_event_lead_tracking.sql ──
          /** סטטוס ההתקשרות. בדרך כלל מ-lead_statuses, אבל גם טקסט חופשי */
          lead_status: string;
          /** היום לחזור אליו (YYYY-MM-DD) ושעה לא חובה (HH:MM:SS) */
          callback_on: string | null;
          callback_time: string | null;
          /** "מידע" אצל המתעניינים, "הערות" אצל הנרשמים — אותה עמודה */
          notes: string | null;
          amount: number | null;
          payment_method: PaymentMethod | null;
        };
        Insert: Partial<Database["public"]["Tables"]["event_registrations"]["Row"]> & {
          event_id: string;
          contact_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["event_registrations"]["Row"]>;
        Relationships: Relationships;
      };
      // ── נוספה ב-0027_event_reminders.sql ───────────────────────────────
      /**
       * הגדרת תזכורת אחת: איזו תבנית מאושרת, ומתי לשלוח אותה.
       *
       * התוכן עצמו אינו כאן אלא ב-message_templates, ובפועל אצל מטא — מחוץ
       * לחלון 24 השעות נשלח הטקסט *שאושר*, ולא מה שנכתב אצלנו. לכן מה
       * שנשלט מהמערכת הוא הבחירה והתזמון, לא הניסוח.
       */
      event_reminders: {
        Row: {
          id: string;
          event_id: string;
          template_id: string;
          basis: EventReminderBasis;
          /** דקות עם סימן. שלילי = לפני נקודת הייחוס, חיובי = אחריה. */
          offset_minutes: number;
          active: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["event_reminders"]["Row"]> & {
          event_id: string;
          template_id: string;
          basis: EventReminderBasis;
          offset_minutes: number;
        };
        Update: Partial<Database["public"]["Tables"]["event_reminders"]["Row"]>;
        Relationships: Relationships;
      };
      /**
       * המנעול שמונע תזכורת כפולה. הקרון רץ כל רבע שעה וחלון התזכורת פתוח
       * לכמה ריצות — המפתח הראשי (registration_id, reminder_id) הוא מה
       * שמבטיח שהנרשם יקבל כל תזכורת פעם אחת.
       */
      event_reminders_sent: {
        Row: {
          registration_id: string;
          reminder_id: string;
          sent_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["event_reminders_sent"]["Row"]> & {
          registration_id: string;
          reminder_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["event_reminders_sent"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0028_courses.sql ───────────────────────────────────────
      /**
       * קורס דיגיטלי — אירוע בלי תאריך.
       *
       * שדות העיצוב זהים לאלה של events *במכוון*: זה מה שמאפשר לרכיבי
       * התצוגה ב-components/registration-page.tsx לשרת את שניהם בלי שני עותקים
       * של הטופס. מה שחסר כאן חסר כי אין לו משמעות — starts_at, location,
       * capacity, ושלושת המתגים שתלויים בהם.
       */
      courses: {
        Row: {
          id: string;
          /** הכתובת הציבורית: /course/{slug} */
          slug: string;
          name: string;
          subtitle: string | null;
          description: string | null;
          grow_link: string | null;
          custom_fields: CourseCustomField[];
          /** תמונת רקע לחלק העליון, מהבאקט media (0023) */
          header_image_url: string | null;
          form_description: string | null;
          button_text: string;
          thankyou_title: string;
          thankyou_text: string | null;
          thankyou_show_image: boolean;
          /** פעיל = דף ההרשמה פתוח *וגם* מפורסם באתר (0050) */
          active: boolean;
          created_at: string;
          // ── נוספו ב-0050_wordpress_sync.sql ──
          price: number | null;
          short_description: string | null;
        } & WordPressSyncColumns;
        Insert: Partial<Database["public"]["Tables"]["courses"]["Row"]> & {
          slug: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["courses"]["Row"]>;
        Relationships: Relationships;
      };
      course_registrations: {
        Row: {
          id: string;
          course_id: string;
          contact_id: string;
          /** interested | registered | paid — עולה בדרגה בלבד */
          stage: CourseStage;
          source: CourseSource;
          /** התשובות לשדות המותאמים, ממופתחות לפי CourseCustomField.key */
          answers: Record<string, string>;
          created_at: string;
          paid_at: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["course_registrations"]["Row"]> & {
          course_id: string;
          contact_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["course_registrations"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0030_webhook_inbox.sql ─────────────────────────────────
      /**
       * כל payload שנקלט מ-webhook חיצוני, גולמי, לפני שניסינו להבין אותו.
       *
       * processed=false נושא שתי משמעויות במכוון — "טרם עובד" ו"העיבוד נכשל"
       * — כי שתיהן מובילות לאותה פעולה: מישהו צריך להסתכל.
       */
      webhook_inbox: {
        Row: {
          id: string;
          /** WebhookSource בפועל, אך text במסד — ראו ההערה במיגרציה */
          source: string;
          /** הגוף כפי שהתקבל, בלי נרמול. unknown ולא any: כל קריאה ממנו חייבת לבדוק. */
          payload: unknown;
          processed: boolean;
          /** למה העיבוד נכשל. ריק בשורה שעברה או שטרם נגעו בה. */
          error: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["webhook_inbox"]["Row"]> & {
          source: string;
          payload: unknown;
        };
        Update: Partial<Database["public"]["Tables"]["webhook_inbox"]["Row"]>;
        Relationships: Relationships;
      };

      /**
       * שיוך מזהה טופס אצל מטא לאירוע או לקורס.
       *
       * ל-target_id אין מפתח זר — הוא מצביע על אחת משתי טבלאות לפי
       * target_type. המשמעות המעשית: יעד שנמחק משאיר שורה יתומה, ומי שקורא
       * אותה חייב להתמודד עם "לא נמצא" ולא להניח שהיא תקפה.
       */
      meta_form_targets: {
        Row: {
          form_id: string;
          target_type: MetaFormTargetType;
          target_id: string;
          /** שם קריא שגיא כותב ידנית. מטא לא שולחת את שם הטופס ב-webhook. */
          label: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["meta_form_targets"]["Row"]> & {
          form_id: string;
          target_type: MetaFormTargetType;
          target_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["meta_form_targets"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0044_lead_forms.sql ────────────────────────────────────
      /**
       * טופס לידים של מטא. **נרשם מעצמו בליד הראשון שמגיע ממנו**, ולכן אין
       * מסך שצריך להקדים אותו.
       *
       * name ריק בהתחלה ולא מתמלא לבד: מטא שולחת ב-webhook מזהה טופס בלבד,
       * ושליפת השם מ-Graph דורשת הרשאת pages_manage_ads שאין לטוקן שלנו.
       * המסך מציג את המזהה עד שניתן שם ידני.
       */
      // ── נוספה ב-0060_event_lead_tracking.sql ───────────────────────────
      /** סטטוסי ההתקשרות עם מתעניינים. fixed = הקוד נשען עליו. */
      push_subscriptions: {
        Row: {
          endpoint: string;
          user_id: string;
          p256dh: string;
          auth: string;
          user_agent: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["push_subscriptions"]["Row"]> & {
          endpoint: string;
          user_id: string;
          p256dh: string;
          auth: string;
        };
        Update: Partial<Database["public"]["Tables"]["push_subscriptions"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0065_instagram_dm.sql ─────────────────────────────────
      ig_threads: {
        Row: {
          igsid: string;
          username: string | null;
          name: string | null;
          profile_pic: string | null;
          profile_fetched_at: string | null;
          last_message_at: string | null;
          last_preview: string | null;
          last_inbound_at: string | null;
          unread_count: number;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["ig_threads"]["Row"]> & { igsid: string };
        Update: Partial<Database["public"]["Tables"]["ig_threads"]["Row"]>;
        Relationships: Relationships;
      };

      ig_messages: {
        Row: {
          id: string;
          mid: string;
          igsid: string;
          direction: "in" | "out";
          kind: string;
          text: string | null;
          story_url: string | null;
          media_url: string | null;
          sent_at: string;
          raw: unknown;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["ig_messages"]["Row"]> & {
          mid: string;
          igsid: string;
          direction: "in" | "out";
          sent_at: string;
        };
        Update: Partial<Database["public"]["Tables"]["ig_messages"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספו ב-0066_instagram_comments.sql ───────────────────────────
      ig_comments: {
        Row: {
          id: string;
          text: string | null;
          is_reply: boolean;
          author_id: string | null;
          username: string | null;
          name: string | null;
          profile_pic: string | null;
          post_id: string | null;
          post_text: string | null;
          permalink: string | null;
          commented_at: string;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["ig_comments"]["Row"]> & { id: string; commented_at: string };
        Update: Partial<Database["public"]["Tables"]["ig_comments"]["Row"]>;
        Relationships: Relationships;
      };

      lead_calls: {
        Row: {
          id: string;
          registration_id: string;
          answered: boolean;
          note: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["lead_calls"]["Row"]> & {
          registration_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["lead_calls"]["Row"]>;
        Relationships: Relationships;
      };

      lead_statuses: {
        Row: {
          label: string;
          tone: LeadStatusTone;
          position: number;
          fixed: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["lead_statuses"]["Row"]> & {
          label: string;
        };
        Update: Partial<Database["public"]["Tables"]["lead_statuses"]["Row"]>;
        Relationships: Relationships;
      };

      meta_lead_forms: {
        Row: {
          form_id: string;
          name: string | null;
          first_seen_at: string;
          last_lead_at: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["meta_lead_forms"]["Row"]> & {
          form_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["meta_lead_forms"]["Row"]>;
        Relationships: Relationships;
      };

      /**
       * מי השאיר פרטים בטופס לידים, מאיזה טופס ומתי. הקהל של מסע lead_form.
       *
       * הייחוד הוא על (form_id, contact_id) ולא על הליד: מילוי חוזר של אותו
       * טופס הוא אותו אדם, ו-created_at נשאר של הפעם הראשונה — אחרת מילוי
       * שני היה מחזיר אותו לתחילת המסע.
       */
      meta_form_leads: {
        Row: {
          id: string;
          form_id: string;
          contact_id: string;
          /** מזהה הליד אצל מטא. ריק כשהליד הגיע מייבוא קובץ ולא מה-webhook. */
          leadgen_id: string | null;
          answers: Record<string, string>;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["meta_form_leads"]["Row"]> & {
          form_id: string;
          contact_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["meta_form_leads"]["Row"]>;
        Relationships: Relationships;
      };

      // ── נוספה ב-0037_message_receipts.sql ──────────────────────────────
      /**
       * מה קרה להודעה אחרי שיצאה — נמסרה, נקראה/נפתחה, נלחצה, נכשלה.
       *
       * המפתח הוא מזהה ההודעה אצל הספק (wamid של מטא, MessageID של
       * Postmark), ולא מפתח זר לשורת היומן: הדיווח מקדים לפעמים את הרישום,
       * וכך הוא יכול להירשם בלי לחכות לו.
       */
      message_receipts: {
        Row: {
          external_id: string;
          channel: MessageChannel;
          delivered_at: string | null;
          /** וואטסאפ: הסימון הכחול. מייל: נטענה תמונת המעקב — מגמה, לא אמת מדויקת. */
          opened_at: string | null;
          /** מייל בלבד. המדד הכן, כי הוא מודד פעולה ולא טעינה. */
          clicked_at: string | null;
          failed_at: string | null;
          error: string | null;
          open_count: number;
          click_count: number;
          first_seen_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["message_receipts"]["Row"]> & {
          external_id: string;
          channel: MessageChannel;
        };
        Update: Partial<Database["public"]["Tables"]["message_receipts"]["Row"]>;
        Relationships: Relationships;
      };
    };
    Views: {
      /** נוצרת ב-0012_contact_activity.sql — סיכום פעילות לכל איש קשר. */
      // ── נוצרות ב-0038_delivery_stats.sql ───────────────────────────────
      /**
       * פתיחות וקליקים לכל ניוזלטר, מצטברים על כל הנמענים.
       *
       * opened במייל אינו מספר מדויק — אפל פותחת אוטומטית, וחוסמי תמונות
       * אינם נספרים. clicked הוא המדד הכן, כי הוא מודד פעולה של אדם.
       */
      newsletter_stats: {
        Row: {
          newsletter_id: string;
          recipients: number;
          sent: number;
          /** כמה נמענים יש להם מזהה הודעה. 0 = הדיוור יצא לפני שהמדידה נוספה. */
          measurable: number;
          delivered: number;
          opened: number;
          clicked: number;
          bounced: number;
          /** כולל פתיחות חוזרות — "כמה פעמים", לא "כמה אנשים". */
          total_opens: number;
          total_clicks: number;
        };
        Relationships: Relationships;
      };

      /** כמה יצא וכמה נקרא בכל כרטיסייה של מסע. */
      journey_step_stats: {
        Row: {
          journey_id: string;
          step_id: string;
          sent: number;
          delivered: number;
          /** וואטסאפ: הסימון הכחול. מייל: נטענה תמונת המעקב. */
          opened: number;
          clicked: number;
          failed: number;
        };
        Relationships: Relationships;
      };

      contact_activity: {
        Row: {
          contact_id: string;
          last_any_at: string | null;
          /** רק מה שהלקוח יזם: whatsapp_in, quiz_submitted, booking_created/cancelled */
          last_customer_at: string | null;
          last_inbound_at: string | null;
          last_inbound_text: string | null;
          last_customer_type: InteractionType | null;
          last_any_type: InteractionType | null;
          inbound_count: number;
        };
        Relationships: Relationships;
      };
    };
    Functions: { [_ in never]: never };
  };
};

export type Contact = Database["public"]["Tables"]["contacts"]["Row"];
export type ContactStatusRow = Database["public"]["Tables"]["contact_statuses"]["Row"];
export type ContactField = Database["public"]["Tables"]["contact_fields"]["Row"];
export type Interaction = Database["public"]["Tables"]["interactions"]["Row"];
export type MessageTemplate = Database["public"]["Tables"]["message_templates"]["Row"];
export type AutomationRule = Database["public"]["Tables"]["automation_rules"]["Row"];
export type TeamMember = Database["public"]["Tables"]["team_members"]["Row"];
export type WhatsAppSettings = Database["public"]["Tables"]["whatsapp_settings"]["Row"];
export type BookingSettings = Database["public"]["Tables"]["booking_settings"]["Row"];
export type BookingEventType = Database["public"]["Tables"]["booking_event_types"]["Row"];
export type BookingAvailability = Database["public"]["Tables"]["booking_availability"]["Row"];
export type BookingBlackout = Database["public"]["Tables"]["booking_blackouts"]["Row"];
export type Booking = Database["public"]["Tables"]["bookings"]["Row"];
export type Journey = Database["public"]["Tables"]["journeys"]["Row"];
export type JourneyStep = Database["public"]["Tables"]["journey_steps"]["Row"];
export type JourneyEdge = Database["public"]["Tables"]["journey_edges"]["Row"];
export type JourneyEnrollment = Database["public"]["Tables"]["journey_enrollments"]["Row"];
export type BookingDateOverride = Database["public"]["Tables"]["booking_date_overrides"]["Row"];
export type Newsletter = Database["public"]["Tables"]["newsletters"]["Row"];
export type NewsletterRecipient = Database["public"]["Tables"]["newsletter_recipients"]["Row"];

/** נוספה ב-0037 — אישורי מסירה, פתיחה וקליק לשני הערוצים. */
export type MessageReceipt = Database["public"]["Tables"]["message_receipts"]["Row"];

/** נוצרות ב-0038 — הצבירות שהמסכים מציגים. */
export type NewsletterStats = Database["public"]["Views"]["newsletter_stats"]["Row"];
export type JourneyStepStats = Database["public"]["Views"]["journey_step_stats"]["Row"];

/**
 * מצב הסנכרון לאתר הוורדפרס, זהה באירועים ובקורסים (0050).
 * pending נשאר דלוק עד שהאתר אישר; הקרון מנסה שוב את מה שנתקע.
 */
export type WordPressSyncColumns = {
  wp_post_id: number | null;
  wp_sync_pending: boolean;
  wp_sync_requested_at: string | null;
  wp_sync_error: string | null;
  wp_synced_at: string | null;
};

/**
 * EventRow ולא Event, באותו נימוק כמו ContactStatusRow: `Event` הוא טיפוס
 * גלובלי של הדפדפן, ורכיב לקוח שמייבא אותו לכאן היה מאפיל עליו בשקט —
 * ‎(e: Event)‎ ב-addEventListener היה מקבל שורת אירוע מהמסד.
 */
export type EventRow = Database["public"]["Tables"]["events"]["Row"];
export type EventRegistration = Database["public"]["Tables"]["event_registrations"]["Row"];
export type EventReminder = Database["public"]["Tables"]["event_reminders"]["Row"];

/** CourseRow ולא Course, באותו נימוק כמו EventRow — עקביות, לא התנגשות. */
export type CourseRow = Database["public"]["Tables"]["courses"]["Row"];
export type CourseRegistration = Database["public"]["Tables"]["course_registrations"]["Row"];

/** נוספו ב-0030_webhook_inbox.sql — התשתית לקליטת מטא וגרואו. */
export type WebhookInboxRow = Database["public"]["Tables"]["webhook_inbox"]["Row"];
export type MetaFormTarget = Database["public"]["Tables"]["meta_form_targets"]["Row"];
export type MetaLeadForm = Database["public"]["Tables"]["meta_lead_forms"]["Row"];
export type MetaFormLead = Database["public"]["Tables"]["meta_form_leads"]["Row"];
