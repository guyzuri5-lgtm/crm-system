/* "מחכים לאישור תיאור": החלונית מעל הגאנט (גיא, 22.12.2026).
   סרטון מוכן שנזרק לבד ל"מוכן לפרסום" מקבל תיאור שנכתב אוטומטית. עד שגיא מאשר אותו
   כאן הוא לא נכנס ל"מוכנים לתזמון" ולא משתבץ — גם השרת לא משבץ ולא מתזמן אותו
   (needsCaption ב-src/lib/content/pure/autoplan.ts). באותו חלון קובעים אם הוא "מדבר"
   או "בלי דיבור", כי התזמון האוטומטי מעלה את שני הסוגים לסירוגין. */
(function () {
  "use strict";
  var X = window.GanttExt;
  if (!X) return;
  var el = X.el;
  var PLAY = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M7 5.2v9.6L15 10 7 5.2Z"/></svg>';
  // טקסט שנכתב בחלון ועוד לא אושר, כדי שרענון של הלוח לא ימחק אותו
  var drafts = {};

  X.needsCaption = function (it) { return !!(it && it.intake && it.captionApproval === "pending"); };
  X.kindLabel = function (it) { return it.kind === "silent" ? "בלי דיבור" : "מדבר"; };

  function video(it) { return (it.mediaFiles || []).filter(function (m) { return m.kind === "video" && m.url; })[0] || null; }
  function title(it) { var n = /^(\d+)\s*-/.exec(it.intake.file || ""); return (n ? n[1] + "- " : "") + it.title; }
  function text(it) { return drafts[it.id] !== undefined ? drafts[it.id] : (it.caption || ""); }

  X.kindPicker = function (it, onChange) {
    var sel = el("select", "text-input caption-kind");
    sel.setAttribute("aria-label", "סוג הסרטון " + it.title);
    [["talking", "מדבר"], ["silent", "בלי דיבור"]].forEach(function (o) {
      var op = el("option", null, o[1]); op.value = o[0]; sel.appendChild(op);
    });
    sel.value = it.kind === "silent" ? "silent" : "talking";
    sel.addEventListener("change", function () { onChange(sel.value); });
    return sel;
  };

  function approve(it, G) {
    var item = G.findItem(it.id);
    var caption = text(it).trim();
    if (!item || !caption) { G.showToast("אי אפשר לאשר תיאור ריק.", true); return false; }
    item.caption = caption;
    item.captionApproval = "approved";
    delete drafts[it.id];
    G.persist();
    G.rerenderCalendar();
    G.showToast("התיאור אושר. " + (X.needsAutomation && X.needsAutomation(item)
      ? "'" + item.title + "' מחכה עכשיו לאוטומציה."
      : "'" + item.title + "' עבר ל\"מוכנים לתזמון\"" + (X.autoplanOn ? " והתזמון האוטומטי ישבץ אותו בדקות הקרובות." : " — גרור אותו ליום בלוח.")));
    return true;
  }

  function openReview(it, G) {
    var vid = video(it), v = null;
    var m = X.modal(title(it), {
      wide: true,
      onClose: function () { if (v) { v.pause(); v.removeAttribute("src"); v.load(); } if (drafts[it.id] !== undefined) G.rerenderCalendar(); },
    });
    var wrap = el("div", "auto-wait-viewer");
    if (vid) {
      v = el("video", "pending-video auto-wait-video");
      v.src = vid.url; v.controls = true; v.playsInline = true; v.preload = "metadata";
      if (it.cover && it.cover.url) v.poster = it.cover.url;
      wrap.appendChild(v);
    } else wrap.appendChild(el("p", "pending-warn", "הסרטון עוד עולה מהמחשב. רענן בעוד דקה."));
    var side = el("div", "auto-wait-viewer-side");
    var label = el("label", "field-label", "תיאור לפוסט"); label.htmlFor = "captionReview";
    side.appendChild(label);
    var ta = el("textarea", "text-input textarea caption-review");
    ta.id = "captionReview"; ta.rows = 10; ta.maxLength = 2200; ta.value = text(it);
    side.appendChild(ta);
    var count = el("p", "field-hint");
    side.appendChild(count);
    var kindRow = el("div", "caption-kind-row");
    kindRow.appendChild(el("span", "field-label", "סוג הסרטון"));
    kindRow.appendChild(X.kindPicker(it, function (k) { setKind(it, k, G); }));
    side.appendChild(kindRow);
    var acts = el("div", "schedule-helper-actions");
    var go = X.btn("אשר תיאור", "btn-primary", function () { if (approve(it, G)) m.close(); });
    var later = X.btn("שמור בלי לאשר", "btn-ghost", function () {
      var item = G.findItem(it.id);
      if (item) { item.caption = ta.value.trim(); delete drafts[it.id]; G.persist(); G.rerenderCalendar(); G.showToast("התיאור נשמר. הסרטון עדיין מחכה לאישור."); }
      m.close();
    });
    acts.appendChild(go); acts.appendChild(later);
    side.appendChild(acts);
    function refresh() { count.textContent = ta.value.length + " / 2200 תווים"; go.disabled = !ta.value.trim(); }
    ta.addEventListener("input", function () { drafts[it.id] = ta.value; refresh(); });
    refresh();
    wrap.appendChild(side);
    m.body.appendChild(wrap);
  }

  function setKind(it, kind, G) {
    var item = G.findItem(it.id);
    if (!item) return;
    item.kind = kind;
    G.persist();
    G.rerenderCalendar();
  }
  X.setKind = setKind;

  X.renderCaptionWait = function (host) {
    // הרינדור הראשון של הלוח קורה לפני X.boot, ולכן window.GANTT ולא רק X.G
    var G = X.G || window.GANTT;
    if (!host || !G) return;
    var list = G.state.items.filter(function (it) { return !it.date && X.needsCaption(it); })
      .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    host.innerHTML = "";
    host.hidden = !list.length;
    if (!list.length) return;
    var head = el("div", "ready-tray-head");
    var h = el("strong", null, "מחכים לאישור תיאור");
    h.appendChild(el("span", "ready-tray-count", "(" + list.length + ")"));
    head.appendChild(h);
    head.appendChild(el("span", "ready-tray-hint", "התיאורים נכתבו אוטומטית. סרטון לא ייכנס לתזמון עד שתאשר את התיאור שלו."));
    host.appendChild(head);
    var row = el("div", "ready-tray-cards");
    host.appendChild(row);
    list.forEach(function (it) {
      var card = el("div", "ready-card caption-wait-card");
      var thumb = el("button", "ready-thumb auto-wait-play"); thumb.type = "button";
      thumb.innerHTML = PLAY; thumb.title = "צפייה בסרטון"; thumb.setAttribute("aria-label", "צפייה בסרטון " + it.title);
      thumb.addEventListener("click", function () { openReview(it, G); });
      card.appendChild(thumb);
      var body = el("span", "ready-body");
      body.appendChild(el("span", "ready-title", title(it)));
      body.appendChild(el("span", "ready-meta", X.kindLabel(it)));
      body.appendChild(el("span", "caption-wait-text", text(it) || "אין תיאור. פתח וכתוב אחד."));
      var acts = el("span", "auto-wait-pick");
      var ok = X.btn("אשר", "btn-primary btn-small", function () { approve(it, G); });
      ok.disabled = !text(it).trim();
      acts.appendChild(ok);
      acts.appendChild(X.btn("צפייה ועריכה", "btn-ghost btn-small", function () { openReview(it, G); }));
      body.appendChild(acts);
      card.appendChild(body);
      row.appendChild(card);
    });
  };
})();
