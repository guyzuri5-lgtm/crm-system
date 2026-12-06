import "server-only";

import sharp from "sharp";
import { supabaseAdmin } from "./supabase/admin";

/**
 * תמונת סרטון יוטיוב עם כפתור "פליי" צרוב בתוכה, לשימוש במיילים.
 *
 * ── למה צרוב בתמונה ולא שכבה מעליה ──
 * במייל אין דרך אמינה להניח אלמנט מעל תמונה: ג'ימייל זורק position,
 * ואאוטלוק מתעלם מתמונות רקע. כפתור שיושב *בתוך* הפיקסלים נראה אותו דבר
 * בכל תוכנת דואר, וזה מה שמבהיר לנמען שזה סרטון ושלוחצים עליו.
 *
 * ── למה נוצרת פעם אחת ונשמרת בבאקט ──
 * חלופה הייתה ראוט שמרכיב את התמונה בכל פתיחה של המייל. זה היה מעיר
 * פונקציה בוורסל על כל נמען שפותח (ואנחנו על Hobby, עם מכסת CPU), ומייל
 * שנשלח היה תלוי בכך שהראוט ימשיך לעבוד לנצח. כאן התמונה נבנית כשגיא מדביק
 * את הקישור בעורך, ומשם היא קובץ סטטי ב-CDN של סופהבייס.
 */

const BUCKET = "media";
/** פעמיים רוחב התוכן במייל (544), כדי שהתמונה תהיה חדה במסכי רטינה. */
const WIDTH = 1088;
const HEIGHT = 612;

/**
 * maxresdefault (1280×720) קיים רק לסרטונים באיכות HD, ויוטיוב מחזיר עליו
 * 404 אחרת. hqdefault (480×360) קיים תמיד, אבל הוא 4:3 עם פסים שחורים
 * למעלה ולמטה — ולכן נחתך ל-16:9 ממרכזו.
 */
async function fetchFrame(videoId: string): Promise<Buffer> {
  const maxres = await fetch(`https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`);
  if (maxres.ok) return Buffer.from(await maxres.arrayBuffer());

  const hq = await fetch(`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`);
  if (!hq.ok) throw new Error("לא נמצאה תמונה לסרטון הזה ביוטיוב. בדוק שהקישור נכון ושהסרטון ציבורי.");
  return sharp(Buffer.from(await hq.arrayBuffer()))
    .extract({ left: 0, top: 45, width: 480, height: 270 })
    .toBuffer();
}

/** עיגול כהה שקוף למחצה ומשולש לבן — קריא על כל תמונה, בהירה או כהה. */
function playButtonSvg(): Buffer {
  const r = 68;
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  // המשולש מוזז מעט ימינה: מרכז הכובד שלו אינו מרכז הריבוע התוחם אותו,
  // ובלי ההזזה העין קוראת אותו כנוטה שמאלה.
  const t = 30;
  const shift = 6;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="#000000" fill-opacity="0.55" stroke="#ffffff" stroke-opacity="0.9" stroke-width="5"/>
  <path d="M ${cx - t * 0.8 + shift} ${cy - t} L ${cx + t + shift} ${cy} L ${cx - t * 0.8 + shift} ${cy + t} Z" fill="#ffffff"/>
</svg>`);
}

/** התמונה עצמה, בלי להעלות אותה לשום מקום. */
export async function buildYoutubePlayThumb(videoId: string): Promise<Buffer> {
  if (!/^[\w-]{11}$/.test(videoId)) throw new Error("מזהה סרטון לא תקין");

  const frame = await fetchFrame(videoId);
  return sharp(frame)
    .resize(WIDTH, HEIGHT, { fit: "cover" })
    .composite([{ input: playButtonSvg() }])
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

/** בונה את התמונה, מעלה אותה, ומחזירה את הכתובת הציבורית. */
export async function createYoutubePlayThumb(videoId: string): Promise<string> {
  const image = await buildYoutubePlayThumb(videoId);

  const db = supabaseAdmin();
  // שם אקראי ולא לפי המזהה: אותה סיבה כמו ב-uploadPublicImage — הבאקט
  // נקרא דרך CDN, וקובץ שנדרס באותה כתובת ממשיך לצאת מהמטמון.
  const path = `newsletter/youtube-${videoId}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  const { error } = await db.storage
    .from(BUCKET)
    .upload(path, image, { contentType: "image/jpeg" });
  if (error) throw new Error(error.message);

  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
