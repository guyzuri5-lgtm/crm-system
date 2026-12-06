import type { MetadataRoute } from "next";

/**
 * מה שהופך את המערכת לאפליקציה בטלפון: "הוספה למסך הבית" פותחת אותה במסך
 * מלא, בלי שורת הכתובת של הדפדפן, עם אייקון משלה.
 *
 * הקובץ מוגש ב-/manifest.webmanifest, והדפדפן מבקש אותו בלי עוגיות — ולכן
 * הוא מוחרג ב-proxy.ts. בלי ההחרגה הבקשה הייתה מופנית ל-/login, והטלפון
 * היה מתקין סימנייה רגילה במקום אפליקציה.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "מערכת CRM",
    short_name: "CRM",
    description: "ניהול לידים, וואטסאפ ומייל במקום אחד",
    lang: "he",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fbfaf8",
    theme_color: "#0c6b62",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
