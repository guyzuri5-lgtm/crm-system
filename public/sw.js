// Service worker של ה-CRM: התראות, ושמירת קוד האתר בטלפון.
//
// מה נשמר ומה לא:
// - קבצי /_next/static/* (הקוד, ה-CSS והגופנים) נשמרים במכשיר ומוגשים ממנו.
//   השם של כל קובץ כולל טביעת תוכן, ולכן קובץ ישן לעולם לא "מתיישן" — גרסה
//   חדשה של המערכת מגיעה בשמות חדשים. בלי זה האפליקציה באייפון הורידה כ-280KB
//   קוד מחדש כמעט בכל פתיחה, כי iOS מנקה מהר את מטמון האפליקציות במסך הבית.
// - הדפים עצמם (הנתונים) לא נשמרים לעולם: תמיד נטענים חיים מהשרת.
// - אם אין רשת כשפותחים, מוצג מסך "אין חיבור" שמנסה שוב לבד, במקום מסך לבן.
//
// מוחרג ב-proxy.ts: הדפדפן מוריד אותו בלי עוגיות, והפניה ל-/login הייתה
// שוברת את הרישום. נרשם בכל טעינה מ-app/layout.tsx.

const STATIC_CACHE = "crm-static-v1";
const STATIC_MAX = 250;
const DEV = ["localhost", "127.0.0.1"].includes(self.location.hostname);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      // טעינה מקדימה של הדף במקביל להתעוררות ה-worker, כדי שהוא לא יוסיף זמן.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      for (const key of await caches.keys()) {
        if (key.startsWith("crm-static-") && key !== STATIC_CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  )
);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // בפיתוח המקומי שמות הקבצים לא כוללים טביעת תוכן, ושמירה הייתה מקפיאה קוד ישן.
  if (url.pathname.startsWith("/_next/static/") && !DEV) {
    event.respondWith(staticFirst(req));
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(networkOrOffline(event));
  }
});

async function staticFirst(req) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    trim(cache);
  }
  return res;
}

// כל גרסה חדשה מוסיפה קבצים; שומרים רק את האחרונים כדי לא לנפח את המכשיר.
async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - STATIC_MAX; i++) await cache.delete(keys[i]);
}

async function networkOrOffline(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}

const OFFLINE_HTML = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>CRM</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,-apple-system,sans-serif;background:#fbfaf8;color:#1c1f1a;text-align:center;padding:24px}
@media (prefers-color-scheme:dark){body{background:#10140f;color:#e8ebe4}}
h1{font-size:20px;margin:0 0 8px}p{margin:0 0 20px;opacity:.7}
button{font:inherit;font-size:16px;padding:12px 28px;border:0;border-radius:10px;background:#0c6b62;color:#fff}
</style></head><body><div><h1>אין חיבור לאינטרנט</h1>
<p>מנסה להתחבר שוב…</p><button onclick="location.reload()">לנסות עכשיו</button></div>
<script>addEventListener("online",()=>location.reload());setInterval(()=>{if(navigator.onLine)location.reload()},8000)</script>
</body></html>`;

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "CRM", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "CRM", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      lang: "he",
      dir: "rtl",
      data: { url: data.url || "/" },
    })
  );
});

// לחיצה על ההתראה: אם האפליקציה כבר פתוחה — עוברים בה לדף; אחרת פותחים.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of all) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});
