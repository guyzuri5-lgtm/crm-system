// Service worker של ה-CRM: רק התראות. אין כאן מטמון ואין עבודה בלי רשת —
// המערכת תמיד טוענת את הגרסה החיה מהשרת.
//
// מוחרג ב-proxy.ts: הדפדפן מוריד אותו בלי עוגיות, והפניה ל-/login הייתה
// שוברת את הרישום.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
