/* SLMC Coating Kitchen Workbench v5 — Separated Full-Paper / Single-Layer Studio & Performance Plots */
(function () {
  "use strict";

  const SPEC = window.SLMC_SPEC;
  const CALC = window.SLMC_CALC;
  const STORAGE_KEY = "slmc_workbench_v5_db";

  const state = {
    view: "papers", // papers | layers | paper | settings
    editorTab: "params", // params | table | alerts
    paperCatFilter: "همه",
    paperSearch: "",
    layerStationFilter: "همه",
    layerSearch: "",
    plotPaperId: "",
    backendMode: "local",
    dbPath: "",
    db: {
      schemaVersion: 5,
      papers: [],
      layers: [],
      settings: {
        theme: "dark",
        platformOverride: "auto",
        batchMode: "pigment",
        batchScaleKg: 100
      }
    },
    activeLayer: null,
    activePaper: null,
    returnPaperContext: null, // { paperId, paperCode, station }
    pickerStation: null,
    printContext: null,
    hmiContext: { jsonText: "", fileName: "slmc_hmi.json" }
  };

  /* -------------------- Utilities -------------------- */
  function esc(str) {
    return String(str === undefined || str === null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmt(n, digits) {
    const val = Number(n);
    if (!Number.isFinite(val)) return "0";
    return val.toFixed(digits === undefined ? 1 : digits);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function toast(msg) {
    const box = document.getElementById("toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, 3000);
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* -------------------- In-App Confirmation Modal (NO browser confirm) -------------------- */
  function showConfirmModal(title, message, buttons) {
    const modal = document.getElementById("confirmModal");
    document.getElementById("confirmModalTitle").textContent = title;
    document.getElementById("confirmModalMsg").textContent = message;
    const foot = document.getElementById("confirmModalFoot");
    foot.innerHTML = "";
    buttons.forEach(function (cfg) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn " + (cfg.cls || "");
      btn.textContent = cfg.label;
      btn.onclick = async function () {
        modal.classList.add("hidden");
        if (cfg.onClick) await cfg.onClick();
      };
      foot.appendChild(btn);
    });
    modal.classList.remove("hidden");
  }

  function closeConfirmModal() {
    document.getElementById("confirmModal").classList.add("hidden");
  }

  /* -------------------- Platform & Theme -------------------- */
  function detectBuiltPlatform() {
    if (window.__APP_PLATFORM__ === "android" || window.__APP_PLATFORM__ === "desktop") {
      return window.__APP_PLATFORM__;
    }
    const meta = document.querySelector('meta[name="app-platform"]');
    const content = meta ? String(meta.getAttribute("content") || "").toLowerCase() : "auto";
    if (content === "android" || content === "desktop") return content;
    if (/android/i.test(navigator.userAgent || "")) return "android";
    if (window.innerWidth <= 720) return "android";
    return "desktop";
  }

  function applyThemeAndPlatform() {
    const theme = (state.db.settings && state.db.settings.theme) === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", theme);
    const ov = (state.db.settings && state.db.settings.platformOverride) || "auto";
    document.documentElement.setAttribute("data-platform", ov === "auto" ? detectBuiltPlatform() : ov);
    const railBtn = document.getElementById("railThemeBtn");
    if (railBtn) railBtn.textContent = theme === "dark" ? "تغییر به روشن" : "تغییر به تیره";
  }

  /* -------------------- Storage Backend -------------------- */
  async function loadEmbeddedDefaults() {
    if (window.__SLMC_DEFAULTS__) {
      return {
        schemaVersion: 5,
        papers: clone(window.__SLMC_DEFAULTS__.papers || []),
        layers: clone(window.__SLMC_DEFAULTS__.layers || []).map(CALC.normalizeLayer),
        settings: { theme: "dark", platformOverride: "auto", batchMode: "pigment", batchScaleKg: 100 }
      };
    }
    try {
      const [pRes, lRes] = await Promise.all([
        fetch("../data/default_papers.json"),
        fetch("../data/default_layers.json")
      ]);
      const papers = pRes.ok ? await pRes.json() : [];
      const layers = lRes.ok ? await lRes.json() : [];
      return {
        schemaVersion: 5,
        papers: Array.isArray(papers) ? papers : [],
        layers: Array.isArray(layers) ? layers.map(CALC.normalizeLayer) : [],
        settings: { theme: "dark", platformOverride: "auto", batchMode: "pigment", batchScaleKg: 100 }
      };
    } catch (_) {
      return {
        schemaVersion: 5,
        papers: [],
        layers: [],
        settings: { theme: "dark", platformOverride: "auto", batchMode: "pigment", batchScaleKg: 100 }
      };
    }
  }

  function mergeDb(raw) {
    const db = raw && typeof raw === "object" ? raw : {};
    return {
      schemaVersion: 5,
      papers: Array.isArray(db.papers) ? db.papers : [],
      layers: Array.isArray(db.layers) ? db.layers.map(CALC.normalizeLayer) : [],
      settings: Object.assign(
        { theme: "dark", platformOverride: "auto", batchMode: "pigment", batchScaleKg: 100 },
        db.settings || {}
      )
    };
  }

  async function initStorage() {
    if (window.pywebview && window.pywebview.api && window.pywebview.api.get_db) {
      try {
        const info = await window.pywebview.api.get_info();
        const db = await window.pywebview.api.get_db();
        state.backendMode = "pywebview";
        state.dbPath = info.dbPath || "";
        state.db = mergeDb(db);
        return;
      } catch (_) {}
    }
    if (location.protocol === "http:" || location.protocol === "https:") {
      try {
        const res = await fetch("/api/info", { cache: "no-store" });
        if (res.ok) {
          const info = await res.json();
          const dbRes = await fetch("/api/db", { cache: "no-store" });
          if (dbRes.ok) {
            state.backendMode = "http";
            state.dbPath = info.dbPath || "";
            state.db = mergeDb(await dbRes.json());
            return;
          }
        }
      } catch (_) {}
    }
    state.backendMode = "local";
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        state.db = mergeDb(JSON.parse(saved));
        return;
      }
    } catch (_) {}
    state.db = await loadEmbeddedDefaults();
    persistLocal();
  }

  function persistLocal() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.db)); } catch (_) {}
  }

  async function saveDb() {
    persistLocal();
    if (state.backendMode === "pywebview") {
      try { await window.pywebview.api.save_db(state.db); } catch (_) {}
    } else if (state.backendMode === "http") {
      try {
        await fetch("/api/db", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(state.db) });
      } catch (_) {}
    }
  }

  async function upsertLayer(layer) {
    const norm = CALC.normalizeLayer(layer);
    const idx = state.db.layers.findIndex(function (x) { return x.id === norm.id; });
    if (idx >= 0) state.db.layers[idx] = norm;
    else state.db.layers.unshift(norm);
    persistLocal();
    if (state.backendMode === "pywebview") {
      try { state.db = mergeDb(await window.pywebview.api.upsert_layer(norm)); } catch (_) {}
    } else if (state.backendMode === "http") {
      try {
        const res = await fetch("/api/layer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(norm) });
        if (res.ok) state.db = mergeDb(await res.json());
      } catch (_) {}
    }
    return norm;
  }

  async function deleteLayer(id) {
    state.db.layers = state.db.layers.filter(function (x) { return x.id !== id; });
    persistLocal();
    if (state.backendMode === "pywebview") {
      try { state.db = mergeDb(await window.pywebview.api.delete_layer(id)); } catch (_) {}
    } else if (state.backendMode === "http") {
      try {
        const res = await fetch("/api/layer/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id }) });
        if (res.ok) state.db = mergeDb(await res.json());
      } catch (_) {}
    }
  }

  async function upsertPaper(paper) {
    const p = clone(paper);
    p.type = "paper";
    p.id = p.id || ("paper-" + Date.now());
    p.code = String(p.code || "PAPER-CUSTOM").trim().toUpperCase();
    const idx = state.db.papers.findIndex(function (x) { return x.id === p.id; });
    if (idx >= 0) state.db.papers[idx] = p;
    else state.db.papers.unshift(p);
    persistLocal();
    if (state.backendMode === "pywebview") {
      try { state.db = mergeDb(await window.pywebview.api.upsert_paper(p)); } catch (_) {}
    } else if (state.backendMode === "http") {
      try {
        const res = await fetch("/api/paper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
        if (res.ok) state.db = mergeDb(await res.json());
      } catch (_) {}
    }
    return p;
  }

  async function deletePaper(id) {
    state.db.papers = state.db.papers.filter(function (x) { return x.id !== id; });
    persistLocal();
    if (state.backendMode === "pywebview") {
      try { state.db = mergeDb(await window.pywebview.api.delete_paper(id)); } catch (_) {}
    } else if (state.backendMode === "http") {
      try {
        const res = await fetch("/api/paper/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id }) });
        if (res.ok) state.db = mergeDb(await res.json());
      } catch (_) {}
    }
  }

  async function resetAllDefaults() {
    if (state.backendMode === "pywebview") {
      try { state.db = mergeDb(await window.pywebview.api.reset_defaults()); persistLocal(); return; } catch (_) {}
    } else if (state.backendMode === "http") {
      try {
        const res = await fetch("/api/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        if (res.ok) { state.db = mergeDb(await res.json()); persistLocal(); return; }
      } catch (_) {}
    }
    const defs = await loadEmbeddedDefaults();
    defs.settings = state.db.settings;
    state.db = defs;
    persistLocal();
  }

  /* -------------------- Apply Layer Preset into Paper Slot -------------------- */
  function applyLayerToPaperSlot(paper, stCode, layer) {
    paper.layers[stCode] = {
      active: true,
      sourceLayerCode: layer.code,
      roleFa: layer.name,
      gsm: { min: Math.max(0.5, layer.gsm - 2), target: layer.gsm, max: layer.gsm + 2 },
      solids: { min: Math.max(5, layer.targetSolids - 2), target: layer.targetSolids, max: Math.min(75, layer.targetSolids + 2) },
      gccPph: layer.gccPph,
      pigmentSlurrySolids: layer.pigmentSlurrySolids,
      latexPph: layer.latexPph,
      latexSolids: layer.latexSolids,
      latexTg: layer.latexTg,
      cmcPph: layer.cmcPph,
      cmcSolids: layer.cmcSolids,
      starchPph: layer.starchPph,
      hasePph: layer.hasePph || 0,
      haseSolids: layer.haseSolids || 30,
      dispersantPph: layer.dispersantPph || 0,
      dispersantSolids: layer.dispersantSolids || 40,
      isStarchOnly: layer.isStarchOnly
    };
  }

  function requestSaveLayer() {
    const cur = state.activeLayer;
    if (!cur) return;
    const existing = state.db.layers.find(function (x) { return x.id === cur.id; });
    if (existing) {
      showConfirmModal(
        "تأیید ذخیره تغییرات",
        "آیا مطمئن هستید که می‌خواهید تغییرات انجام‌شده را روی پیش‌فرض «" + existing.code + " — " + existing.name + "» ذخیره کنید؟",
        [
          {
            label: "بله، جایگزین شود",
            cls: "btn-primary",
            onClick: async function () {
              const saved = await upsertLayer(cur);
              state.activeLayer = clone(saved);
              toast("تغییرات روی فرمول «" + saved.code + "» جایگزین شد.");
              afterLayerSaved(saved);
            }
          },
          {
            label: "ذخیره به عنوان فرمول جدید",
            cls: "btn-teal",
            onClick: async function () {
              const copy = clone(cur);
              copy.id = "layer-" + Date.now();
              copy.isPreset = false;
              copy.code = cur.code + "-NEW";
              copy.name = cur.name + " (جدید)";
              const saved = await upsertLayer(copy);
              state.activeLayer = clone(saved);
              toast("فرمول جدید «" + saved.code + "» ذخیره شد.");
              afterLayerSaved(saved);
            }
          },
          { label: "انصراف", cls: "btn-ghost" }
        ]
      );
    } else {
      upsertLayer(cur).then(function (saved) {
        state.activeLayer = clone(saved);
        toast("فرمول جدید «" + saved.code + "» ذخیره شد.");
        afterLayerSaved(saved);
      });
    }
  }

  function afterLayerSaved(savedLayer) {
    if (state.returnPaperContext && state.activePaper) {
      const ctx = state.returnPaperContext;
      applyLayerToPaperSlot(state.activePaper, ctx.station, savedLayer);
      state.returnPaperContext = null;
      toast("فرمول " + savedLayer.code + " روی ایستگاه " + ctx.station + " اعمال شد.");
      setView("paper");
      return;
    }
    renderCurrentView();
  }

  function requestSavePaper() {
    const cur = state.activePaper;
    if (!cur) return;
    const existing = state.db.papers.find(function (x) { return x.id === cur.id; });
    if (existing) {
      showConfirmModal(
        "تأیید ذخیره تغییرات",
        "آیا مطمئن هستید که می‌خواهید تغییرات انجام‌شده را روی پیش‌فرض «" + existing.code + " — " + existing.nameFa + "» ذخیره کنید؟",
        [
          {
            label: "بله، جایگزین شود",
            cls: "btn-primary",
            onClick: async function () {
              const saved = await upsertPaper(cur);
              state.activePaper = clone(saved);
              toast("تغییرات روی گرید «" + saved.code + "» ذخیره شد.");
              renderCurrentView();
            }
          },
          {
            label: "ذخیره به عنوان فرمول جدید",
            cls: "btn-teal",
            onClick: async function () {
              const copy = clone(cur);
              copy.id = "paper-" + Date.now();
              copy.isPreset = false;
              copy.code = cur.code + "-NEW";
              copy.nameFa = cur.nameFa + " (جدید)";
              const saved = await upsertPaper(copy);
              state.activePaper = clone(saved);
              toast("گرید جدید «" + saved.code + "» ذخیره شد.");
              renderCurrentView();
            }
          },
          { label: "انصراف", cls: "btn-ghost" }
        ]
      );
    } else {
      upsertPaper(cur).then(function (saved) {
        state.activePaper = clone(saved);
        toast("گرید جدید «" + saved.code + "» ذخیره شد.");
        renderCurrentView();
      });
    }
  }

  function requestDeletePaper(id) {
    const found = state.db.papers.find(function (x) { return x.id === id; });
    if (!found) return;
    showConfirmModal(
      "تأیید حذف گرید",
      "آیا مطمئن هستید که می‌خواهید فرمول کاغذ «" + found.code + " — " + found.nameFa + "» حذف شود؟",
      [
        {
          label: "بله، حذف شود",
          cls: "btn-danger",
          onClick: async function () {
            await deletePaper(id);
            toast("فرمول حذف شد.");
            renderCurrentView();
          }
        },
        { label: "انصراف", cls: "btn-ghost" }
      ]
    );
  }

  function requestDeleteLayer(id) {
    const found = state.db.layers.find(function (x) { return x.id === id; });
    if (!found) return;
    showConfirmModal(
      "تأیید حذف فرمول",
      "آیا مطمئن هستید که می‌خواهید فرمول تک‌لایه «" + found.code + " — " + found.name + "» حذف شود؟",
      [
        {
          label: "بله، حذف شود",
          cls: "btn-danger",
          onClick: async function () {
            await deleteLayer(id);
            if (state.activeLayer && state.activeLayer.id === id) state.activeLayer = null;
            toast("فرمول تک‌لایه حذف شد.");
            renderCurrentView();
          }
        },
        { label: "انصراف", cls: "btn-ghost" }
      ]
    );
  }

  /* -------------------- Layer Picker Modal -------------------- */
  function openLayerPicker(stCode) {
    state.pickerStation = stCode;
    const modal = document.getElementById("layerPickerModal");
    document.getElementById("layerPickerTitle").textContent = "انتخاب فرمول برای لایه " + stCode + " (" + SPEC.stations[stCode].nameFa + ")";

    const matching = state.db.layers.filter(function (l) { return l.station === stCode; });
    const others = state.db.layers.filter(function (l) { return l.station !== stCode; });

    function rowHtml(l) {
      const c = CALC.calcLayer(l, 1);
      return (
        '<div class="picker-option" data-pick-layer="' + esc(l.id) + '">' +
          '<div><strong class="ltr">' + esc(l.code) + "</strong> — " + esc(l.name) +
          '<div class="muted ltr" style="margin-top:2px">' + fmt(l.gsm, 1) + " gsm · " + fmt(c.finalSolidsPct, 1) + "% · " + esc(l.station) + "</div></div>" +
          '<span class="btn btn-primary btn-sm">انتخاب</span>' +
        "</div>"
      );
    }

    const body = document.getElementById("layerPickerBody");
    body.innerHTML =
      '<p class="muted" style="margin-top:0">می‌توانید یک فرمول تک‌لایه موجود را انتخاب کنید یا مستقیماً به تب ۲ بروید و فرمول جدیدی برای <strong class="ltr">' + stCode + "</strong> بسازید:</p>" +
      (matching.length ? '<div style="font-weight:700;margin:8px 0 6px;font-size:12.5px">پیشنهادی برای ' + stCode + "</div>" + matching.map(rowHtml).join("") : "") +
      (others.length ? '<div style="font-weight:700;margin:12px 0 6px;font-size:12.5px">سایر فرمول‌های تک‌لایه</div>' + others.map(rowHtml).join("") : "");

    body.querySelectorAll("[data-pick-layer]").forEach(function (el) {
      el.onclick = function () {
        const lid = el.getAttribute("data-pick-layer");
        const found = state.db.layers.find(function (x) { return x.id === lid; });
        if (found && state.activePaper) {
          applyLayerToPaperSlot(state.activePaper, stCode, found);
          modal.classList.add("hidden");
          toast("فرمول " + found.code + " روی " + stCode + " اعمال شد.");
          renderPaperBuilder();
          renderAndroidStrip();
        }
      };
    });

    modal.classList.remove("hidden");
  }

  function jumpToCreateLayerForStation(stCode) {
    document.getElementById("layerPickerModal").classList.add("hidden");
    const p = state.activePaper;
    state.returnPaperContext = p ? { paperId: p.id, paperCode: p.code, station: stCode } : null;
    const meta = SPEC.stations[stCode] || SPEC.stations.CO5;
    state.activeLayer = CALC.normalizeLayer({
      id: "layer-" + Date.now(),
      isPreset: false,
      code: stCode + "-CUSTOM",
      name: "فرمول جدید " + meta.nameFa,
      station: stCode,
      targetSolids: meta.defaultSolids,
      gsm: meta.defaultGsm,
      isStarchOnly: stCode === "CO2",
      starchPph: stCode === "CO2" ? 100 : 0,
      gccPph: stCode === "CO2" ? 0 : 65,
      clayPph: stCode === "CO2" ? 0 : 35
    });
    state.editorTab = "params";
    setView("layers");
  }

  /* -------------------- Navigation & Topbar -------------------- */
  function setView(viewName) {
    state.view = viewName;
    ["papers", "layers", "paper", "settings"].forEach(function (v) {
      const sec = document.getElementById("view-" + v);
      if (sec) sec.classList.toggle("hidden", v !== viewName);
    });
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-view") === viewName);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderTopbar() {
    const titleEl = document.getElementById("topbarTitle");
    const badgeEl = document.getElementById("topbarBadge");
    const actionsEl = document.getElementById("topbarActions");
    const storageBadge = document.getElementById("storageBadge");
    if (storageBadge) {
      storageBadge.textContent = state.backendMode === "pywebview" ? "Desktop DB" : state.backendMode === "http" ? "Local Server" : "Offline Local";
    }

    if (state.view === "papers") {
      titleEl.textContent = "فرمول‌های کاغذ کامل";
      badgeEl.textContent = state.db.papers.length + " گرید";
      actionsEl.innerHTML = '<button class="btn btn-primary btn-sm" id="tbNewPaper" type="button">+ کاغذ کامل جدید</button>';
      document.getElementById("tbNewPaper").onclick = function () {
        state.activePaper = createBlankPaper();
        setView("paper");
      };
    } else if (state.view === "layers") {
      const r = state.activeLayer;
      titleEl.textContent = "فرمول‌های تک‌لایه";
      badgeEl.textContent = r ? r.code : state.db.layers.length + " فرمول";
      actionsEl.innerHTML =
        '<button class="btn btn-sm" id="tbNewLayer" type="button">+ جدید</button>' +
        '<button class="btn btn-sm" id="tbLayerHmi" type="button">JSON اتوماسیون</button>' +
        '<button class="btn btn-teal btn-sm" id="tbLayerPrint" type="button">چاپ / PDF</button>' +
        '<button class="btn btn-primary btn-sm" id="tbLayerSave" type="button">ذخیره</button>';
      document.getElementById("tbNewLayer").onclick = function () {
        state.activeLayer = CALC.normalizeLayer({
          id: "layer-" + Date.now(),
          isPreset: false,
          code: "NEW-CO5",
          name: "فرمول تک‌لایه جدید",
          station: "CO5"
        });
        renderLayerStudio();
      };
      document.getElementById("tbLayerHmi").onclick = function () { openHmiModal("layer", state.activeLayer); };
      document.getElementById("tbLayerPrint").onclick = function () { openPrintModal("layer", state.activeLayer); };
      document.getElementById("tbLayerSave").onclick = requestSaveLayer;
    } else if (state.view === "paper") {
      const p = state.activePaper;
      titleEl.textContent = "سازنده کاغذ کامل";
      badgeEl.textContent = p ? p.code : "PAPER";
      actionsEl.innerHTML =
        '<button class="btn btn-sm" id="tbPaperHmi" type="button">JSON اتوماسیون</button>' +
        '<button class="btn btn-teal btn-sm" id="tbPaperPrint" type="button">چاپ / PDF کامل کاغذ</button>' +
        '<button class="btn btn-primary btn-sm" id="tbPaperSave" type="button">ذخیره</button>';
      document.getElementById("tbPaperHmi").onclick = function () { openHmiModal("paper", state.activePaper); };
      document.getElementById("tbPaperPrint").onclick = function () { openPrintModal("paper", state.activePaper); };
      document.getElementById("tbPaperSave").onclick = requestSavePaper;
    } else {
      titleEl.textContent = "تنظیمات و نمودارهای عملکرد";
      badgeEl.textContent = "v5";
      actionsEl.innerHTML = '<button class="btn btn-sm" id="tbThemeQuick" type="button">' + (state.db.settings.theme === "dark" ? "حالت روشن" : "حالت تیره") + "</button>";
      document.getElementById("tbThemeQuick").onclick = toggleTheme;
    }
  }

  function renderAndroidStrip() {
    const strip = document.getElementById("androidSummaryStrip");
    if (!strip) return;
    if (state.view === "layers" && state.activeLayer) {
      const calc = CALC.scaleLayerToTarget(state.activeLayer, state.db.settings.batchMode, state.db.settings.batchScaleKg);
      strip.classList.remove("hidden");
      strip.innerHTML =
        '<div><div class="mini-stat-label">جامد نهایی</div><div class="mini-stat-val ltr">' + fmt(calc.finalSolidsPct, 1) + '%</div></div>' +
        '<div><div class="mini-stat-label">وزن‌تر بچ</div><div class="mini-stat-val ltr">' + fmt(calc.actualWetKg, 1) + ' kg</div></div>' +
        '<button class="btn btn-teal btn-sm" id="stripPrintBtn" type="button">چاپ / PDF</button>';
      document.getElementById("stripPrintBtn").onclick = function () { openPrintModal("layer", state.activeLayer); };
    } else if (state.view === "paper" && state.activePaper) {
      const roll = CALC.calcPaperRollup(state.activePaper, state.db.settings.batchMode, state.db.settings.batchScaleKg);
      strip.classList.remove("hidden");
      strip.innerHTML =
        '<div><div class="mini-stat-label">کل کوت خشک</div><div class="mini-stat-val ltr">' + fmt(roll.totalDryGsm, 1) + ' gsm</div></div>' +
        '<div><div class="mini-stat-label">تبخیر کل</div><div class="mini-stat-val ltr">' + fmt(roll.totalEvapKgh, 0) + ' kg/h</div></div>' +
        '<button class="btn btn-teal btn-sm" id="stripPaperPrintBtn" type="button">PDF کامل</button>';
      document.getElementById("stripPaperPrintBtn").onclick = function () { openPrintModal("paper", state.activePaper); };
    } else {
      strip.classList.add("hidden");
    }
  }

  function toggleTheme() {
    state.db.settings.theme = state.db.settings.theme === "dark" ? "light" : "dark";
    applyThemeAndPlatform();
    saveDb();
    renderTopbar();
    if (state.view === "settings") renderSettingsAndPlots();
  }

  function createBlankPaper() {
    const layers = {};
    SPEC.stationOrder.forEach(function (st) {
      const meta = SPEC.stations[st];
      layers[st] = {
        active: st === "CO1" || st === "CO3" || st === "CO5",
        roleFa: meta.nameFa,
        gsm: { min: Math.max(1, meta.defaultGsm - 2), target: meta.defaultGsm, max: meta.defaultGsm + 2 },
        solids: { min: Math.max(8, meta.defaultSolids - 2), target: meta.defaultSolids, max: Math.min(72, meta.defaultSolids + 2) },
        gccPph: st === "CO2" ? 0 : 65,
        pigmentSlurrySolids: 71,
        latexPph: st === "CO2" ? 0 : 11,
        latexSolids: 50,
        latexTg: "mid (+3 to +8 °C)",
        cmcPph: st === "CO2" ? 0 : (st === "CO1" ? 0.15 : 0.45),
        cmcSolids: 12,
        starchPph: st === "CO2" ? 100 : 0,
        hasePph: 0,
        haseSolids: 30,
        dispersantPph: 0,
        dispersantSolids: 40,
        isStarchOnly: st === "CO2"
      };
    });
    return {
      id: "paper-" + Date.now(),
      type: "paper",
      isPreset: false,
      code: "CUSTOM-GRD",
      nameFa: "گرید کاغذ جدید",
      nameEn: "Custom Coated Board",
      category: "Trial",
      notesFa: "",
      baseGsm: { min: 150, target: 170, max: 200 },
      defaultSpeed: 180,
      starchCookedSolids: 20,
      layers: layers
    };
  }

  /* -------------------- Tab 1: Full-Paper Presets ONLY -------------------- */
  function renderPapersTab() {
    const el = document.getElementById("view-papers");
    const q = state.paperSearch.trim().toLowerCase();
    const cats = SPEC.paperCategories;

    const papers = state.db.papers.filter(function (p) {
      if (state.paperCatFilter !== "همه" && p.category !== state.paperCatFilter) return false;
      if (!q) return true;
      return (p.code + " " + p.nameFa + " " + (p.nameEn || "") + " " + (p.category || "")).toLowerCase().includes(q);
    });

    el.innerHTML =
      '<div class="toolbar">' +
        '<div class="pill-group" style="flex-wrap:wrap">' +
          cats.map(function (c) {
            return '<button class="pill ' + (state.paperCatFilter === c ? "active" : "") + '" data-pcat="' + esc(c) + '" type="button">' + esc(c) + "</button>";
          }).join("") +
        "</div>" +
        '<div class="search-box"><input id="paperSearchInput" class="search-input" type="search" placeholder="جست‌وجوی کد یا نام گرید کاغذ..." value="' + esc(state.paperSearch) + '" /></div>' +
      "</div>" +
      '<div class="preset-grid">' + papers.map(renderPaperCard).join("") + "</div>" +
      (papers.length === 0 ? '<div class="card" style="text-align:center;color:var(--text-muted)">هیچ گرید کاغذی با این فیلتر پیدا نشد.</div>' : "");

    el.querySelectorAll("[data-pcat]").forEach(function (btn) {
      btn.onclick = function () { state.paperCatFilter = btn.getAttribute("data-pcat"); renderPapersTab(); };
    });
    const si = document.getElementById("paperSearchInput");
    si.oninput = function () {
      state.paperSearch = si.value;
      renderPapersTab();
      const re = document.getElementById("paperSearchInput");
      if (re) { re.focus(); re.setSelectionRange(re.value.length, re.value.length); }
    };
    el.querySelectorAll("[data-open-paper]").forEach(function (b) {
      b.onclick = function () {
        const found = state.db.papers.find(function (x) { return x.id === b.getAttribute("data-open-paper"); });
        if (found) { state.activePaper = clone(found); setView("paper"); }
      };
    });
    el.querySelectorAll("[data-print-paper]").forEach(function (b) {
      b.onclick = function () {
        const found = state.db.papers.find(function (x) { return x.id === b.getAttribute("data-print-paper"); });
        if (found) openPrintModal("paper", found);
      };
    });
    el.querySelectorAll("[data-dup-paper]").forEach(function (b) {
      b.onclick = async function () {
        const found = state.db.papers.find(function (x) { return x.id === b.getAttribute("data-dup-paper"); });
        if (!found) return;
        const copy = clone(found);
        copy.id = "paper-" + Date.now();
        copy.isPreset = false;
        copy.code = found.code + "-COPY";
        copy.nameFa = found.nameFa + " (کپی)";
        await upsertPaper(copy);
        toast("کپی گرید کاغذ ساخته شد.");
        renderPapersTab();
      };
    });
    el.querySelectorAll("[data-del-paper]").forEach(function (b) {
      b.onclick = function () { requestDeletePaper(b.getAttribute("data-del-paper")); };
    });
  }

  function renderPaperCard(p) {
    const roll = CALC.calcPaperRollup(p, "pigment", 100);
    const chips = SPEC.stationOrder.map(function (st) {
      const on = p.layers && p.layers[st] && p.layers[st].active;
      return '<span class="st-chip ltr ' + (on ? "on" : "") + '">' + st + "</span>";
    }).join("");

    return (
      '<article class="preset-card is-paper">' +
        '<div class="preset-head">' +
          '<div><div class="preset-code ltr">' + esc(p.code) + '</div><div class="preset-name">' + esc(p.nameFa) + "</div></div>" +
          '<div style="display:flex;gap:4px;align-items:center">' +
            '<span class="type-badge paper">' + esc(p.category || "کاغذ کامل") + "</span>" +
            (!p.isPreset ? '<span class="type-badge custom">سفارشی</span>' : "") +
          "</div>" +
        "</div>" +
        '<div class="muted">' + esc(p.notesFa || p.nameEn || "") + "</div>" +
        '<div class="station-chips">' + chips + "</div>" +
        '<div class="mini-stats">' +
          '<div><div class="mini-stat-label">پایه کاغذ</div><div class="mini-stat-val ltr">' + fmt(p.baseGsm && p.baseGsm.target, 0) + ' gsm</div></div>' +
          '<div><div class="mini-stat-label">کل کوت خشک</div><div class="mini-stat-val ltr">' + fmt(roll.totalDryGsm, 1) + ' gsm</div></div>' +
          '<div><div class="mini-stat-label">سرعت خط</div><div class="mini-stat-val ltr">' + fmt(p.defaultSpeed, 0) + ' m/min</div></div>' +
        "</div>" +
        '<div class="preset-actions">' +
          '<button class="btn btn-primary btn-sm" data-open-paper="' + esc(p.id) + '" type="button">بازکردن در سازنده</button>' +
          '<button class="btn btn-teal btn-sm" data-print-paper="' + esc(p.id) + '" type="button">PDF کامل</button>' +
          '<button class="btn btn-ghost btn-sm" data-dup-paper="' + esc(p.id) + '" type="button">کپی</button>' +
          (!p.isPreset ? '<button class="btn btn-danger btn-sm" data-del-paper="' + esc(p.id) + '" type="button">حذف</button>' : "") +
        "</div>" +
      "</article>"
    );
  }

  /* -------------------- Tab 2: Dedicated Single-Layer Recipe Studio -------------------- */
  function renderLayerStudio() {
    const el = document.getElementById("view-layers");
    if (!state.activeLayer) {
      state.activeLayer = clone(state.db.layers[0] || CALC.normalizeLayer({ station: "CO5" }));
    }
    const r = state.activeLayer;
    const calc = CALC.scaleLayerToTarget(r, state.db.settings.batchMode, state.db.settings.batchScaleKg);
    const q = state.layerSearch.trim().toLowerCase();

    const filteredLayers = state.db.layers.filter(function (l) {
      if (state.layerStationFilter !== "همه" && l.station !== state.layerStationFilter) return false;
      if (!q) return true;
      return (l.code + " " + l.name + " " + l.station + " " + (l.notes || "")).toLowerCase().includes(q);
    });

    const sidebarItems = filteredLayers.map(function (l) {
      const c = CALC.calcLayer(l, 1);
      return (
        '<button type="button" class="layer-list-item ' + (r.id === l.id ? "active" : "") + '" data-sel-layer="' + esc(l.id) + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
            '<strong class="ltr" style="font-size:12.5px">' + esc(l.code) + "</strong>" +
            '<span class="type-badge layer ltr" style="font-size:10px;padding:1px 6px">' + esc(l.station) + "</span>" +
          "</div>" +
          '<div style="font-size:12px;color:var(--text)">' + esc(l.name) + "</div>" +
          '<div class="muted ltr" style="font-size:11px">' + fmt(l.gsm, 1) + " gsm · " + fmt(c.finalSolidsPct, 1) + "% · " + fmt(l.speed, 0) + " m/min</div>" +
        "</button>"
      );
    }).join("");

    const stOptions = ["CO1", "CO2", "CO3", "CO4", "CO5", "CUSTOM"].map(function (st) {
      return '<option value="' + st + '" ' + (r.station === st ? "selected" : "") + ">" + st + " — " + SPEC.stations[st].nameFa + "</option>";
    }).join("");

    const tgOptions = SPEC.latexTgOptions.map(function (t) {
      return '<option value="' + esc(t.value) + '" ' + (r.latexTg === t.value ? "selected" : "") + ">" + esc(t.labelFa) + "</option>";
    }).join("");

    const bannerHtml = state.returnPaperContext
      ? '<div class="context-banner">' +
          '<div>در حال ساخت فرمول تک‌لایه برای ایستگاه <strong class="ltr">' + esc(state.returnPaperContext.station) + '</strong> در گرید <strong class="ltr">' + esc(state.returnPaperContext.paperCode) + "</strong>. پس از ذخیره، فرمول به‌صورت خودکار روی آن لایه اعمال می‌شود.</div>" +
          '<button class="btn btn-ghost btn-sm" id="cancelReturnCtx" type="button">بازگشت بدون اعمال</button>' +
        "</div>"
      : "";

    let bodyHtml = "";
    if (state.editorTab === "params") {
      bodyHtml =
        '<div class="card">' +
          '<div class="card-head"><h2 class="card-title">مشخصات فرمول و خط</h2>' +
            '<div style="display:flex;gap:6px">' +
              '<button class="btn btn-ghost btn-sm" id="btnDupActiveLayer" type="button">کپی</button>' +
              (!r.isPreset ? '<button class="btn btn-danger btn-sm" id="btnDelActiveLayer" type="button">حذف</button>' : "") +
            "</div>" +
          "</div>" +
          '<div class="form-grid">' +
            '<label class="field"><span class="field-label">کد فرمول</span><input class="input ltr" data-lf="code" value="' + esc(r.code) + '" /></label>' +
            '<label class="field"><span class="field-label">نام فارسی</span><input class="input" data-lf="name" value="' + esc(r.name) + '" /></label>' +
            '<label class="field"><span class="field-label">ایستگاه / لایه</span><select class="select" data-lf="station">' + stOptions + "</select></label>" +
            '<label class="field"><span class="field-label">وزن کوت خشک <span class="field-unit ltr">gsm</span></span><input class="input ltr" type="number" step="0.5" data-lf="gsm" value="' + r.gsm + '" /></label>' +
            '<label class="field"><span class="field-label">جامد هدف <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-lf="targetSolids" value="' + r.targetSolids + '" /></label>' +
            '<label class="field"><span class="field-label">سرعت خط <span class="field-unit ltr">m/min</span></span>' +
              '<div class="range-row"><input type="range" min="100" max="250" step="5" id="speedSlider" value="' + CALC.clamp(r.speed, 100, 250) + '" /><input class="input ltr" style="width:74px;padding:6px 8px" type="number" step="5" data-lf="speed" value="' + r.speed + '" /></div>' +
            "</label>" +
          "</div>" +
          '<div class="form-grid" style="margin-top:12px">' +
            '<label class="switch-row"><input type="checkbox" data-lf="isStarchOnly" ' + (r.isStarchOnly ? "checked" : "") + ' /><span>نشاسته خالص (بدون پیگمنت)</span></label>' +
            '<label class="switch-row"><input type="checkbox" data-lf="t50102Flushed" ' + (r.t50102Flushed ? "checked" : "") + ' /><span>تأیید فلاش مخزن <span class="ltr">T50102</span></span></label>' +
            '<label class="field"><span class="field-label">حالت برش (Rheology)</span><select class="select" data-lf="shearMode"><option value="controlled" ' + (r.shearMode === "controlled" ? "selected" : "") + '>کنترل‌شده</option><option value="high" ' + (r.shearMode === "high" ? "selected" : "") + '>برش بالا (High Shear)</option></select></label>' +
          "</div>" +
        "</div>" +
        '<div class="card" style="margin-top:14px">' +
          '<div class="card-head"><h2 class="card-title">ترکیب مواد کیچن (بر مبنای <span class="ltr">100 pph</span> پیگمنت)</h2></div>' +
          (r.isStarchOnly
            ? '<div class="form-grid">' +
                '<label class="field"><span class="field-label">نشاسته اکسیدشده <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="1" data-lf="starchPph" value="' + r.starchPph + '" /></label>' +
                '<label class="field"><span class="field-label">جامد نشاسته پخته <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-lf="starchCookedSolids" value="' + r.starchCookedSolids + '" /></label>' +
              "</div>"
            : '<div class="form-grid">' +
                '<label class="field"><span class="field-label">کربنات کلسیم (GCC 90-95) <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="1" data-lf="gccPph" value="' + r.gccPph + '" /></label>' +
                '<label class="field"><span class="field-label">کائولن (Clay) <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="1" data-lf="clayPph" value="' + r.clayPph + '" /></label>' +
                '<label class="field"><span class="field-label">جامد اسلاری پیگمنت <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-lf="pigmentSlurrySolids" value="' + r.pigmentSlurrySolids + '" /></label>' +
                '<label class="field"><span class="field-label">لاتکس SB <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.5" data-lf="latexPph" value="' + r.latexPph + '" /></label>' +
                '<label class="field"><span class="field-label">جامد لاتکس <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-lf="latexSolids" value="' + r.latexSolids + '" /></label>' +
                '<label class="field"><span class="field-label">دمای شیشه‌ای (Tg)</span><select class="select" data-lf="latexTg">' + tgOptions + "</select></label>" +
                '<label class="field"><span class="field-label">غلظت‌دهنده CMC <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.05" data-lf="cmcPph" value="' + r.cmcPph + '" /></label>' +
                '<label class="field"><span class="field-label">جامد CMC <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-lf="cmcSolids" value="' + r.cmcSolids + '" /></label>' +
                '<label class="field"><span class="field-label">نشاسته اکسیدشده کمکی <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.5" data-lf="starchPph" value="' + r.starchPph + '" /></label>' +
                '<label class="field"><span class="field-label">جامد نشاسته پخته <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-lf="starchCookedSolids" value="' + r.starchCookedSolids + '" /></label>' +
                '<label class="field"><span class="field-label">HASE (اختیاری) <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.05" data-lf="hasePph" value="' + (r.hasePph || 0) + '" /></label>' +
                '<label class="field"><span class="field-label">جامد HASE <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="1" data-lf="haseSolids" value="' + (r.haseSolids || 30) + '" /></label>' +
                '<label class="field"><span class="field-label">دیسپرسانت (اختیاری) <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.05" data-lf="dispersantPph" value="' + (r.dispersantPph || 0) + '" /></label>' +
                '<label class="field"><span class="field-label">جامد دیسپرسانت <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="1" data-lf="dispersantSolids" value="' + (r.dispersantSolids || 40) + '" /></label>' +
              "</div>") +
          '<label class="field" style="margin-top:12px"><span class="field-label">یادداشت فرمول</span><textarea class="textarea" rows="2" data-lf="notes">' + esc(r.notes) + "</textarea></label>" +
        "</div>";
    } else if (state.editorTab === "table") {
      const colors = { gcc: "#38bdf8", clay: "#818cf8", latex: "#2dd4bf", cmc: "#fbbf24", starch: "#f97316", hase: "#e879f9", dispersant: "#a3e635", water: "#64748b" };
      const barSegs = calc.materials.map(function (m) {
        return '<div title="' + esc(m.nameFa + ": " + fmt(m.wetSharePct, 1) + "%") + '" style="width:' + Math.max(0.5, m.wetSharePct) + "%;background:" + (colors[m.key] || "#94a3b8") + '"></div>';
      }).join("");
      const legend = calc.materials.map(function (m) {
        return '<span><span class="legend-dot" style="background:' + (colors[m.key] || "#94a3b8") + '"></span>' + esc(m.fluidCode) + ' <span class="ltr">' + fmt(m.wetSharePct, 1) + "%</span></span>";
      }).join("");

      const rows = calc.materials.map(function (m) {
        return (
          "<tr>" +
            '<td class="ltr">' + m.step + "</td>" +
            "<td>" + esc(m.nameFa) + ' <span class="muted ltr">(' + esc(m.nameEn) + ")</span></td>" +
            '<td class="ltr"><strong>' + esc(m.fluidCode) + "</strong></td>" +
            '<td class="ltr">' + fmt(m.pph, 2) + "</td>" +
            '<td class="ltr">' + fmt(m.solidsPct, 1) + "%</td>" +
            '<td class="ltr">' + fmt(m.dryKg, 2) + "</td>" +
            '<td class="ltr"><strong>' + fmt(m.wetKg, 2) + "</strong></td>" +
            '<td class="ltr">' + fmt(m.gsm, 2) + "</td>" +
          "</tr>"
        );
      }).join("");

      bodyHtml =
        '<div class="card">' +
          '<div class="card-head"><h2 class="card-title">جدول توزین کیچن (<span class="ltr">' + esc(calc.stationMeta.mixTank) + "</span>)</h2>" +
            '<div style="display:flex;align-items:center;gap:8px"><span class="muted">مقیاس بچ:</span><input id="edScaleKg" class="input ltr" style="width:86px;padding:5px 8px" type="number" min="1" value="' + state.db.settings.batchScaleKg + '" /><span class="muted ltr">kg</span></div>' +
          "</div>" +
          '<div class="share-bar">' + barSegs + "</div>" +
          '<div class="share-legend" style="margin-bottom:14px">' + legend + "</div>" +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>گام</th><th>ماده</th><th>کد سیال</th><th class="ltr">pph</th><th>جامد %</th><th class="ltr">خشک kg</th><th class="ltr">تر kg</th><th class="ltr">gsm</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
        "</div>";
    } else {
      bodyHtml =
        '<div class="card">' +
          '<div class="card-head"><h2 class="card-title">هشدارهای فرمولاسیون</h2></div>' +
          (calc.alerts.length === 0
            ? '<div class="alert-item info"><div class="alert-title">تمام پارامترها در محدوده مطلوب هستند</div><div class="alert-detail">هیچ هشداری برای ترکیب فعلی ثبت نشده است.</div></div>'
            : calc.alerts.map(function (a) {
                return '<div class="alert-item ' + a.level + '"><div class="alert-title">' + esc(a.titleFa) + '</div><div class="alert-detail">' + esc(a.detailFa) + "</div></div>";
              }).join("")) +
        "</div>";
    }

    el.innerHTML =
      bannerHtml +
      '<div class="studio-layout">' +
        '<aside class="preset-sidebar">' +
          '<input id="layerSearchInput" class="search-input" type="search" placeholder="جست‌وجو در تک‌لایه‌ها..." value="' + esc(state.layerSearch) + '" />' +
          '<select id="layerStFilter" class="select" style="padding:6px 8px;font-size:12px">' +
            ["همه", "CO1", "CO2", "CO3", "CO4", "CO5", "CUSTOM"].map(function (s) {
              return '<option value="' + s + '" ' + (state.layerStationFilter === s ? "selected" : "") + ">" + (s === "همه" ? "همه ایستگاه‌ها" : s) + "</option>";
            }).join("") +
          "</select>" +
          sidebarItems +
        "</aside>" +
        "<div>" +
          '<div class="subtabs">' +
            '<button class="subtab ' + (state.editorTab === "params" ? "active" : "") + '" data-etab="params" type="button">پارامترها و مواد</button>' +
            '<button class="subtab ' + (state.editorTab === "table" ? "active" : "") + '" data-etab="table" type="button">جدول مواد و نمودار</button>' +
            '<button class="subtab ' + (state.editorTab === "alerts" ? "active" : "") + '" data-etab="alerts" type="button">هشدارها (' + calc.alerts.length + ")</button>" +
          "</div>" +
          bodyHtml +
        "</div>" +
        '<aside class="sticky-rail">' +
          '<div class="kpi-tile"><div class="kpi-label">درصد جامد نهایی</div><div class="kpi-val accent ltr">' + fmt(calc.finalSolidsPct, 2) + '%</div><div class="kpi-sub">هدف: <span class="ltr">' + fmt(r.targetSolids, 1) + '%</span> (Δ <span class="ltr">' + (calc.solidsDeltaPct >= 0 ? "+" : "") + fmt(calc.solidsDeltaPct, 2) + "%</span>)</div></div>" +
          '<div class="kpi-tile"><div class="kpi-label">آب تریم (<span class="ltr">WFR</span>)</div><div class="kpi-val teal ltr">' + fmt(calc.trimWaterKg, 2) + ' kg</div><div class="kpi-sub">خشک / تر: <span class="ltr">' + fmt(calc.totalDryKg, 1) + " / " + fmt(calc.actualWetKg, 1) + " kg</span></div></div>" +
          '<div class="kpi-tile"><div class="kpi-label">دبی مصرف رنگ</div><div class="kpi-val ltr">' + fmt(calc.wetRateKgh, 1) + ' kg/h</div><div class="kpi-sub">خشک: <span class="ltr">' + fmt(calc.dryRateKgh, 1) + " kg/h</span></div></div>" +
          '<div class="kpi-tile"><div class="kpi-label">بار تبخیر کل / اضافی</div><div class="kpi-val amber ltr">' + fmt(calc.totalEvapKgh, 1) + ' kg/h</div><div class="kpi-sub">اضافی: <span class="ltr">' + fmt(calc.extraEvapKgh, 1) + ' kg/h</span> · <span class="ltr">' + fmt(calc.areaRateM2h, 0) + " m²/h</span></div></div>" +
        "</aside>" +
      "</div>";

    const cancelCtx = document.getElementById("cancelReturnCtx");
    if (cancelCtx) cancelCtx.onclick = function () { state.returnPaperContext = null; setView("paper"); };

    el.querySelectorAll("[data-sel-layer]").forEach(function (b) {
      b.onclick = function () {
        const found = state.db.layers.find(function (x) { return x.id === b.getAttribute("data-sel-layer"); });
        if (found) { state.activeLayer = clone(found); renderLayerStudio(); renderTopbar(); renderAndroidStrip(); }
      };
    });
    document.getElementById("layerSearchInput").oninput = function (e) {
      state.layerSearch = e.target.value;
      renderLayerStudio();
      const re = document.getElementById("layerSearchInput");
      if (re) { re.focus(); re.setSelectionRange(re.value.length, re.value.length); }
    };
    document.getElementById("layerStFilter").onchange = function (e) {
      state.layerStationFilter = e.target.value;
      renderLayerStudio();
    };
    el.querySelectorAll("[data-etab]").forEach(function (b) {
      b.onclick = function () { state.editorTab = b.getAttribute("data-etab"); renderLayerStudio(); };
    });

    const dupBtn = document.getElementById("btnDupActiveLayer");
    if (dupBtn) {
      dupBtn.onclick = async function () {
        const copy = clone(r);
        copy.id = "layer-" + Date.now();
        copy.isPreset = false;
        copy.code = r.code + "-COPY";
        copy.name = r.name + " (کپی)";
        const saved = await upsertLayer(copy);
        state.activeLayer = clone(saved);
        toast("کپی فرمول ساخته شد.");
        renderLayerStudio();
      };
    }
    const delBtn = document.getElementById("btnDelActiveLayer");
    if (delBtn) delBtn.onclick = function () { requestDeleteLayer(r.id); };

    const slider = document.getElementById("speedSlider");
    if (slider) {
      slider.oninput = function () {
        r.speed = Number(slider.value);
        const numInp = el.querySelector('[data-lf="speed"]');
        if (numInp) numInp.value = r.speed;
        updateStudioKpis();
        renderAndroidStrip();
      };
    }

    el.querySelectorAll("[data-lf]").forEach(function (inp) {
      const ev = inp.tagName === "SELECT" || inp.type === "checkbox" ? "change" : "input";
      inp.addEventListener(ev, function () {
        const key = inp.getAttribute("data-lf");
        if (inp.type === "checkbox") {
          r[key] = inp.checked;
          renderLayerStudio();
          renderAndroidStrip();
          return;
        }
        if (inp.type === "number") {
          const val = Number(inp.value);
          if (Number.isFinite(val)) {
            r[key] = val;
            if (key === "gccPph" && !r.isStarchOnly) {
              r.clayPph = CALC.round(Math.max(0, 100 - val), 2);
              const ce = el.querySelector('[data-lf="clayPph"]'); if (ce) ce.value = r.clayPph;
            }
            if (key === "clayPph" && !r.isStarchOnly) {
              r.gccPph = CALC.round(Math.max(0, 100 - val), 2);
              const ge = el.querySelector('[data-lf="gccPph"]'); if (ge) ge.value = r.gccPph;
            }
            if (key === "speed" && slider) slider.value = CALC.clamp(val, 100, 250);
          }
        } else {
          r[key] = inp.value;
        }
        updateStudioKpis();
        renderAndroidStrip();
        if (key === "station") renderLayerStudio();
      });
    });

    const sc = document.getElementById("edScaleKg");
    if (sc) {
      sc.onchange = function () {
        state.db.settings.batchScaleKg = Math.max(1, Number(sc.value) || 100);
        saveDb();
        renderLayerStudio();
      };
    }
  }

  function updateStudioKpis() {
    if (state.view !== "layers" || !state.activeLayer) return;
    const r = state.activeLayer;
    const calc = CALC.scaleLayerToTarget(r, state.db.settings.batchMode, state.db.settings.batchScaleKg);
    const vals = document.querySelectorAll("#view-layers .sticky-rail .kpi-val");
    const subs = document.querySelectorAll("#view-layers .sticky-rail .kpi-sub");
    if (vals.length >= 4) {
      vals[0].textContent = fmt(calc.finalSolidsPct, 2) + "%";
      vals[1].textContent = fmt(calc.trimWaterKg, 2) + " kg";
      vals[2].textContent = fmt(calc.wetRateKgh, 1) + " kg/h";
      vals[3].textContent = fmt(calc.totalEvapKgh, 1) + " kg/h";
    }
    if (subs.length >= 4) {
      subs[0].innerHTML = 'هدف: <span class="ltr">' + fmt(r.targetSolids, 1) + '%</span> (Δ <span class="ltr">' + (calc.solidsDeltaPct >= 0 ? "+" : "") + fmt(calc.solidsDeltaPct, 2) + "%</span>)";
      subs[1].innerHTML = 'خشک / تر: <span class="ltr">' + fmt(calc.totalDryKg, 1) + " / " + fmt(calc.actualWetKg, 1) + " kg</span>";
      subs[2].innerHTML = 'خشک: <span class="ltr">' + fmt(calc.dryRateKgh, 1) + " kg/h</span>";
      subs[3].innerHTML = 'اضافی: <span class="ltr">' + fmt(calc.extraEvapKgh, 1) + ' kg/h</span> · <span class="ltr">' + fmt(calc.areaRateM2h, 0) + " m²/h</span>";
    }
  }

  /* -------------------- Tab 3: Full-Paper Builder -------------------- */
  function renderPaperBuilder() {
    const el = document.getElementById("view-paper");
    if (!state.activePaper) {
      state.activePaper = clone(state.db.papers[0] || createBlankPaper());
    }
    const p = state.activePaper;
    const roll = CALC.calcPaperRollup(p, state.db.settings.batchMode, state.db.settings.batchScaleKg);

    const slotsHtml = roll.layers.map(function (entry) {
      const st = entry.station;
      const slot = entry.slot;
      const active = Boolean(slot.active);
      const calc = entry.calc;
      return (
        '<div class="layer-slot ' + (active ? "" : "inactive") + '">' +
          '<div class="layer-slot-head">' +
            '<div style="display:flex;align-items:center;gap:10px">' +
              '<label class="switch-row" style="padding:4px 9px;background:transparent;border-color:var(--border-strong)">' +
                '<input type="checkbox" data-ptoggle="' + st + '" ' + (active ? "checked" : "") + " />" +
                '<strong class="ltr">' + st + "</strong>" +
              "</label>" +
              '<div><strong>' + esc(entry.stationMeta.nameFa) + '</strong> <span class="muted ltr">(' + esc(entry.stationMeta.fluidCode) + ")</span></div>" +
            "</div>" +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
              '<button class="btn btn-sm" data-open-picker="' + st + '" type="button">انتخاب از تک‌لایه‌ها</button>' +
              '<button class="btn btn-teal btn-sm" data-create-layer="' + st + '" type="button">+ ساخت فرمول جدید برای این لایه</button>' +
              (active ? '<span class="type-badge layer ltr">' + fmt(calc.recipe.gsm, 1) + " gsm · " + fmt(calc.finalSolidsPct, 1) + "%</span>" : "") +
            "</div>" +
          "</div>" +
          (active
            ? '<div class="layer-slot-body">' +
                '<div class="form-grid">' +
                  '<label class="field"><span class="field-label">وزن کوت خشک <span class="field-unit ltr">gsm</span></span><input class="input ltr" type="number" step="0.5" data-pf="' + st + ':gsm" value="' + (slot.gsm ? slot.gsm.target : 12) + '" /></label>' +
                  '<label class="field"><span class="field-label">جامد هدف <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-pf="' + st + ':solids" value="' + (slot.solids ? slot.solids.target : 65) + '" /></label>' +
                  (!slot.isStarchOnly
                    ? '<label class="field"><span class="field-label">GCC <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="1" data-pf="' + st + ':gccPph" value="' + (slot.gccPph !== undefined ? slot.gccPph : 65) + '" /></label>' +
                      '<label class="field"><span class="field-label">لاتکس SB <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.5" data-pf="' + st + ':latexPph" value="' + (slot.latexPph !== undefined ? slot.latexPph : 11) + '" /></label>' +
                      '<label class="field"><span class="field-label">CMC <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" step="0.05" data-pf="' + st + ':cmcPph" value="' + (slot.cmcPph !== undefined ? slot.cmcPph : 0.45) + '" /></label>'
                    : '<label class="field"><span class="field-label">نشاسته خالص <span class="field-unit ltr">pph</span></span><input class="input ltr" type="number" value="100" disabled /></label>') +
                "</div>" +
                '<div class="muted" style="margin-top:8px">دبی خشک: <span class="ltr">' + fmt(calc.dryRateKgh, 1) + ' kg/h</span> · دبی تر: <span class="ltr">' + fmt(calc.wetRateKgh, 1) + ' kg/h</span> · تبخیر: <span class="ltr">' + fmt(calc.totalEvapKgh, 1) + " kg/h</span></div>" +
              "</div>"
            : "") +
        "</div>"
      );
    }).join("");

    el.innerHTML =
      '<div class="split-layout">' +
        "<div>" +
          '<div class="card" style="margin-bottom:14px">' +
            '<div class="card-head"><h2 class="card-title">مشخصات گرید کاغذ کامل</h2><span class="type-badge paper ltr">' + esc(p.code) + "</span></div>" +
            '<div class="form-grid">' +
              '<label class="field"><span class="field-label">کد گرید</span><input class="input ltr" data-phead="code" value="' + esc(p.code) + '" /></label>' +
              '<label class="field"><span class="field-label">نام فارسی</span><input class="input" data-phead="nameFa" value="' + esc(p.nameFa) + '" /></label>' +
              '<label class="field"><span class="field-label">نام انگلیسی</span><input class="input ltr" data-phead="nameEn" value="' + esc(p.nameEn || "") + '" /></label>' +
              '<label class="field"><span class="field-label">گرماژ پایه هدف <span class="field-unit ltr">gsm</span></span><input class="input ltr" type="number" step="5" data-phead="baseGsmTarget" value="' + (p.baseGsm ? p.baseGsm.target : 170) + '" /></label>' +
              '<label class="field"><span class="field-label">سرعت خط <span class="field-unit ltr">m/min</span></span><input class="input ltr" type="number" step="5" data-phead="defaultSpeed" value="' + p.defaultSpeed + '" /></label>' +
              '<label class="field"><span class="field-label">جامد نشاسته پخته <span class="field-unit ltr">%</span></span><input class="input ltr" type="number" step="0.5" data-phead="starchCookedSolids" value="' + (p.starchCookedSolids || 20) + '" /></label>' +
            "</div>" +
          "</div>" +
          '<div class="layer-stack">' + slotsHtml + "</div>" +
        "</div>" +
        '<aside class="sticky-rail">' +
          '<div class="kpi-tile"><div class="kpi-label">مجموع کوت خشک</div><div class="kpi-val teal ltr">' + fmt(roll.totalDryGsm, 1) + ' gsm</div><div class="kpi-sub">لایه‌های فعال: <span class="ltr">' + roll.activeCount + " / 5</span></div></div>" +
          '<div class="kpi-tile"><div class="kpi-label">گرماژ نهایی مقوا</div><div class="kpi-val accent ltr">' + fmt(roll.finalBoardGsm, 1) + ' gsm</div><div class="kpi-sub">پایه: <span class="ltr">' + fmt(roll.baseGsmTarget, 0) + " gsm</span></div></div>" +
          '<div class="kpi-tile"><div class="kpi-label">مجموع دبی رنگ تر</div><div class="kpi-val ltr">' + fmt(roll.totalWetKgh, 1) + ' kg/h</div><div class="kpi-sub">خشک: <span class="ltr">' + fmt(roll.totalDryKgh, 1) + " kg/h</span></div></div>" +
          '<div class="kpi-tile"><div class="kpi-label">مجموع تبخیر خط</div><div class="kpi-val amber ltr">' + fmt(roll.totalEvapKgh, 1) + ' kg/h</div><div class="kpi-sub">مساحت: <span class="ltr">' + fmt(roll.areaRateM2h, 0) + " m²/h</span></div></div>" +
          '<button class="btn btn-teal" id="railPaperPdfBtn" type="button">چاپ / PDF کامل کاغذ</button>' +
          '<button class="btn" id="railViewPlotsBtn" type="button">مشاهده نمودارهای عملکرد</button>' +
        "</aside>" +
      "</div>";

    document.getElementById("railPaperPdfBtn").onclick = function () { openPrintModal("paper", state.activePaper); };
    document.getElementById("railViewPlotsBtn").onclick = function () {
      state.plotPaperId = state.activePaper.id;
      setView("settings");
    };
    el.querySelectorAll("[data-open-picker]").forEach(function (b) {
      b.onclick = function () { openLayerPicker(b.getAttribute("data-open-picker")); };
    });
    el.querySelectorAll("[data-create-layer]").forEach(function (b) {
      b.onclick = function () { jumpToCreateLayerForStation(b.getAttribute("data-create-layer")); };
    });
    el.querySelectorAll("[data-phead]").forEach(function (inp) {
      inp.addEventListener("change", function () {
        const key = inp.getAttribute("data-phead");
        if (key === "baseGsmTarget") p.baseGsm = Object.assign({ min: 140, max: 200 }, p.baseGsm, { target: Number(inp.value) || 170 });
        else if (key === "defaultSpeed" || key === "starchCookedSolids") p[key] = Number(inp.value) || 0;
        else p[key] = inp.value;
        renderPaperBuilder();
        renderTopbar();
        renderAndroidStrip();
      });
    });
    el.querySelectorAll("[data-ptoggle]").forEach(function (chk) {
      chk.onchange = function () {
        const st = chk.getAttribute("data-ptoggle");
        p.layers[st] = p.layers[st] || { gsm: { min: 10, target: 12, max: 15 }, solids: { min: 60, target: 65, max: 67 } };
        p.layers[st].active = chk.checked;
        renderPaperBuilder();
        renderAndroidStrip();
      };
    });
    el.querySelectorAll("[data-pf]").forEach(function (inp) {
      inp.onchange = function () {
        const parts = inp.getAttribute("data-pf").split(":");
        const st = parts[0], field = parts[1], val = Number(inp.value);
        if (!Number.isFinite(val)) return;
        if (field === "gsm") p.layers[st].gsm = { min: Math.max(0.5, val - 2), target: val, max: val + 2 };
        else if (field === "solids") p.layers[st].solids = { min: Math.max(5, val - 2), target: val, max: Math.min(75, val + 2) };
        else p.layers[st][field] = val;
        renderPaperBuilder();
        renderAndroidStrip();
      };
    });
  }

  /* -------------------- Tab 4: Settings, Exports & Performance Plots -------------------- */
  function buildEvapSvg(evap) {
    const W = 520, H = 220, padL = 48, padR = 16, padT = 18, padB = 34;
    const xMin = 100, xMax = 250;
    const yMax = Math.ceil(evap.maxEvap / 200) * 200;
    const xScale = function (spd) { return padL + ((spd - xMin) / (xMax - xMin)) * (W - padL - padR); };
    const yScale = function (val) { return H - padB - (val / yMax) * (H - padT - padB); };

    const colors = ["#38bdf8", "#2dd4bf", "#818cf8", "#fbbf24", "#f97316"];
    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const yv = (yMax / 4) * i;
      const y = yScale(yv);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="var(--border)" stroke-dasharray="3,3" />';
      grid += '<text x="' + (padL - 6) + '" y="' + (y + 4) + '" fill="var(--text-muted)" font-size="10" text-anchor="end">' + Math.round(yv) + "</text>";
    }
    evap.speeds.forEach(function (spd) {
      grid += '<text x="' + xScale(spd) + '" y="' + (H - 12) + '" fill="var(--text-muted)" font-size="10" text-anchor="middle">' + spd + "</text>";
    });

    const lines = evap.series.map(function (ser, idx) {
      const pts = ser.evapPerSpeed.map(function (d) { return xScale(d.speed).toFixed(1) + "," + yScale(d.evapKgh).toFixed(1); }).join(" ");
      return '<polyline fill="none" stroke="' + colors[idx % colors.length] + '" stroke-width="2" points="' + pts + '" />';
    }).join("");

    const totalPts = evap.total.map(function (d) { return xScale(d.speed).toFixed(1) + "," + yScale(d.evapKgh).toFixed(1); }).join(" ");
    const curX = xScale(CALC.clamp(evap.currentSpeed, 100, 250));
    const curY = yScale(evap.currentTotalEvap);

    const legend =
      '<div class="share-legend" style="margin-top:8px">' +
        '<span><span class="legend-dot" style="background:var(--text)"></span>کل ماشین</span>' +
        evap.series.map(function (ser, idx) {
          return '<span><span class="legend-dot" style="background:' + colors[idx % colors.length] + '"></span><span class="ltr">' + ser.station + "</span></span>";
        }).join("") +
      "</div>";

    return (
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="نمودار بار تبخیر">' +
        grid + lines +
        '<polyline fill="none" stroke="var(--text)" stroke-width="2.6" points="' + totalPts + '" />' +
        '<line x1="' + curX + '" y1="' + padT + '" x2="' + curX + '" y2="' + (H - padB) + '" stroke="var(--amber)" stroke-dasharray="4,3" />' +
        '<circle cx="' + curX + '" cy="' + curY + '" r="4.5" fill="var(--amber)" />' +
      "</svg>" +
      legend
    );
  }

  function buildLayerGsmSvg(rollup) {
    const active = rollup.layers.filter(function (l) { return l.active; });
    const W = 520, H = 220, padL = 42, padR = 16, padT = 18, padB = 34;
    const maxVal = Math.max(20, Math.max.apply(null, active.map(function (l) { return l.calc.wetGsm; })));
    const yMax = Math.ceil(maxVal / 5) * 5;
    const slotW = active.length ? (W - padL - padR) / active.length : 80;
    const barW = Math.min(26, slotW * 0.28);

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const yv = (yMax / 4) * i;
      const y = H - padB - (yv / yMax) * (H - padT - padB);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="var(--border)" stroke-dasharray="3,3" />';
      grid += '<text x="' + (padL - 6) + '" y="' + (y + 4) + '" fill="var(--text-muted)" font-size="10" text-anchor="end">' + Math.round(yv) + "</text>";
    }

    const bars = active.map(function (l, i) {
      const cx = padL + slotW * i + slotW / 2;
      const hDry = (l.calc.recipe.gsm / yMax) * (H - padT - padB);
      const hWet = (l.calc.wetGsm / yMax) * (H - padT - padB);
      return (
        '<rect x="' + (cx - barW - 2) + '" y="' + (H - padB - hDry) + '" width="' + barW + '" height="' + hDry + '" rx="3" fill="#38bdf8" />' +
        '<rect x="' + (cx + 2) + '" y="' + (H - padB - hWet) + '" width="' + barW + '" height="' + hWet + '" rx="3" fill="#2dd4bf" />' +
        '<text x="' + cx + '" y="' + (H - 12) + '" fill="var(--text)" font-size="11" font-weight="700" text-anchor="middle">' + l.station + " (" + fmt(l.calc.finalSolidsPct, 0) + "%)</text>"
      );
    }).join("");

    return (
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="سهم جرم و گرماژ هر لایه">' +
        grid + bars +
      "</svg>" +
      '<div class="share-legend" style="margin-top:8px"><span><span class="legend-dot" style="background:#38bdf8"></span>کوت خشک (<span class="ltr">gsm</span>)</span><span><span class="legend-dot" style="background:#2dd4bf"></span>پیکاپ تر (<span class="ltr">gsm</span>)</span></div>'
    );
  }

  function renderSettingsAndPlots() {
    const el = document.getElementById("view-settings");
    const s = state.db.settings;
    const selectedPaper =
      state.db.papers.find(function (p) { return p.id === state.plotPaperId; }) ||
      state.activePaper ||
      state.db.papers[0] ||
      createBlankPaper();
    state.plotPaperId = selectedPaper.id;

    const rollup = CALC.calcPaperRollup(selectedPaper, s.batchMode, s.batchScaleKg);
    const evap = CALC.calcEvapCurves(selectedPaper);
    const mix = CALC.calcPaperMaterialMix(rollup);
    const perf = CALC.calcPerformanceProfile(rollup);

    const paperOpts = state.db.papers.map(function (p) {
      return '<option value="' + esc(p.id) + '" ' + (p.id === selectedPaper.id ? "selected" : "") + ">" + esc(p.code + " — " + p.nameFa) + "</option>";
    }).join("");

    const mixBar = mix.map(function (m) {
      return '<div title="' + esc(m.label + ": " + fmt(m.sharePct, 1) + "%") + '" style="width:' + Math.max(0.8, m.sharePct) + "%;background:" + m.color + '"></div>';
    }).join("");
    const mixLegend = mix.map(function (m) {
      return '<span><span class="legend-dot" style="background:' + m.color + '"></span><span class="ltr">' + esc(m.label) + " " + fmt(m.sharePct, 1) + "% (" + fmt(m.dryKgh, 1) + " kg/h)</span></span>";
    }).join("");

    const perfRows = perf.map(function (item) {
      return (
        '<div class="perf-row">' +
          "<div>" + esc(item.labelFa) + "</div>" +
          '<div class="perf-track"><div class="perf-fill" style="width:' + item.score + "%;background:" + item.color + '"></div></div>' +
          '<strong class="ltr" style="text-align:left">' + item.score + "</strong>" +
        "</div>"
      );
    }).join("");

    const fluidRows = SPEC.fluidCodes.map(function (f) {
      return '<tr><td class="ltr"><strong>' + esc(f.code) + "</strong></td><td>" + esc(f.nameFa) + '</td><td class="ltr">' + esc(f.nameEn) + "</td><td>" + esc(f.roleFa) + "</td></tr>";
    }).join("");

    el.innerHTML =
      '<div class="card" style="margin-bottom:16px">' +
        '<div class="card-head">' +
          '<h2 class="card-title">نمودارهای عملکرد کاغذ نهایی</h2>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<span class="muted">گرید فعال:</span>' +
            '<select id="plotPaperSel" class="select" style="width:240px;padding:6px 8px">' + paperOpts + "</select>" +
          "</div>" +
        "</div>" +
        '<div class="plots-grid">' +
          '<div class="plot-card"><div class="card-title" style="margin-bottom:8px">بار تبخیر خشک‌کن بر حسب سرعت خط (<span class="ltr">100–250 m/min</span>)</div>' + buildEvapSvg(evap) + "</div>" +
          '<div class="plot-card"><div class="card-title" style="margin-bottom:8px">سهم جرم و گرماژ هر لایه (<span class="ltr">CO1–CO5</span>)</div>' + buildLayerGsmSvg(rollup) + "</div>" +
          '<div class="plot-card"><div class="card-title" style="margin-bottom:8px">توازن جرم ترکیبات کل کاغذ (خشک)</div><div class="share-bar" style="height:22px">' + mixBar + '</div><div class="share-legend">' + mixLegend + "</div></div>" +
          '<div class="plot-card"><div class="card-title" style="margin-bottom:8px">شاخص‌های تخمینی عملکرد نهایی (۰–۱۰۰)</div>' + perfRows + '<div class="muted" style="font-size:11px;margin-top:6px"><em>برآورد روند مهندسی فرمولاسیون (وابسته به گرید مواد اولیه و تنظیم دستگاه)</em></div></div>' +
        "</div>" +
      "</div>" +
      '<div class="split-layout" style="grid-template-columns:1fr 1fr">' +
        '<div class="card">' +
          '<div class="card-head"><h2 class="card-title">تنظیمات و مدیریت داده</h2></div>' +
          '<div class="form-grid">' +
            '<label class="field"><span class="field-label">پوسته رنگی</span><select class="select" id="setTheme"><option value="dark" ' + (s.theme === "dark" ? "selected" : "") + '>تیره (کم‌نور — پیش‌فرض)</option><option value="light" ' + (s.theme === "light" ? "selected" : "") + '>روشن ملایم (خاکستری گرم)</option></select></label>' +
            '<label class="field"><span class="field-label">چیدمان پلتفرم</span><select class="select" id="setPlatform"><option value="auto" ' + (s.platformOverride === "auto" ? "selected" : "") + '>خودکار</option><option value="desktop" ' + (s.platformOverride === "desktop" ? "selected" : "") + '>ویندوز / دسکتاپ</option><option value="android" ' + (s.platformOverride === "android" ? "selected" : "") + '>اندروید / لمسی</option></select></label>' +
            '<label class="field"><span class="field-label">مقیاس پیش‌فرض بچ <span class="field-unit ltr">kg</span></span><input class="input ltr" type="number" id="setBatchScale" value="' + s.batchScaleKg + '" min="1" /></label>' +
          "</div>" +
          '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);display:flex;gap:8px;flex-wrap:wrap">' +
            '<button class="btn" id="btnExportAllJson" type="button">خروجی کامل JSON</button>' +
            '<button class="btn" id="btnExportCsv" type="button">خروجی CSV (اکسل)</button>' +
            '<button class="btn" id="btnImportJson" type="button">ورود فایل JSON</button>' +
            '<button class="btn btn-danger" id="btnResetDefaults" type="button">بازنشانی پیش‌فرض‌ها</button>' +
          "</div>" +
          (state.dbPath ? '<div class="muted" style="margin-top:10px">مسیر پایگاه داده: <span class="ltr">' + esc(state.dbPath) + "</span></div>" : "") +
        "</div>" +
        '<div class="card">' +
          '<div class="card-head"><h2 class="card-title">مرجع کدهای سیال کیچن</h2><span class="type-badge layer ltr">SLMC-2450</span></div>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>کد</th><th>نام فارسی</th><th>نام انگلیسی</th><th>نقش در فرمول</th></tr></thead><tbody>' + fluidRows + "</tbody></table></div>" +
        "</div>" +
      "</div>";

    document.getElementById("plotPaperSel").onchange = function (e) { state.plotPaperId = e.target.value; renderSettingsAndPlots(); };
    document.getElementById("setTheme").onchange = function (e) { s.theme = e.target.value; applyThemeAndPlatform(); saveDb(); };
    document.getElementById("setPlatform").onchange = function (e) { s.platformOverride = e.target.value; applyThemeAndPlatform(); saveDb(); };
    document.getElementById("setBatchScale").onchange = function (e) { s.batchScaleKg = Math.max(1, Number(e.target.value) || 100); saveDb(); };
    document.getElementById("btnExportAllJson").onclick = function () {
      const payload = { schemaVersion: 5, exportedAt: new Date().toISOString(), papers: state.db.papers, layers: state.db.layers };
      downloadBlob(JSON.stringify(payload, null, 2), "SLMC_Recipes_v5.json", "application/json;charset=utf-8");
      toast("فایل JSON کامل دانلود شد.");
    };
    document.getElementById("btnExportCsv").onclick = function () {
      if (state.backendMode === "http") { window.location.href = "/api/export/csv"; return; }
      const header = ["code", "name", "station", "gsm", "targetSolids", "gccPph", "clayPph", "latexPph", "cmcPph", "starchPph", "hasePph", "dispersantPph", "speed"];
      const lines = [header.join(",")].concat(
        state.db.layers.map(function (l) {
          return header.map(function (k) { return '"' + String(l[k] !== undefined ? l[k] : "").replace(/"/g, '""') + '"'; }).join(",");
        })
      );
      downloadBlob("\uFEFF" + lines.join("\r\n"), "SLMC_Layers_v5.csv", "text/csv;charset=utf-8");
      toast("فایل CSV با رمزگذاری UTF-8 BOM دانلود شد.");
    };
    document.getElementById("btnImportJson").onclick = async function () {
      if (state.backendMode === "pywebview" && window.pywebview.api.import_json_dialog) {
        const res = await window.pywebview.api.import_json_dialog();
        if (res && res.ok) { state.db = mergeDb(res.db || res); toast("فایل با موفقیت وارد شد."); renderCurrentView(); }
        return;
      }
      document.getElementById("importFileInput").click();
    };
    document.getElementById("btnResetDefaults").onclick = function () {
      showConfirmModal(
        "تأیید بازنشانی پیش‌فرض‌ها",
        "آیا مطمئن هستید که می‌خواهید تمام فرمول‌های سفارشی حذف و پیش‌فرض‌های اولیه بازگردانی شوند؟",
        [
          {
            label: "بله، بازنشانی شود",
            cls: "btn-danger",
            onClick: async function () {
              await resetAllDefaults();
              state.activeLayer = null;
              state.activePaper = null;
              toast("پیش‌فرض‌های برنامه بازنشانی شدند.");
              renderCurrentView();
            }
          },
          { label: "انصراف", cls: "btn-ghost" }
        ]
      );
    };
  }

  /* -------------------- Print / A4 Operator PDF Modal -------------------- */
  function openPrintModal(kind, target) {
    state.printContext = { kind: kind, target: clone(target) };
    const modal = document.getElementById("printModal");
    document.getElementById("printModalTitle").textContent = kind === "paper" ? "چاپ / PDF کامل کاغذ (A4 اپراتور)" : "چاپ / PDF جدول اپراتور کیچن";
    const presetBtns = SPEC.batchPresetsKg.map(function (kg) {
      return '<button class="btn btn-sm" type="button" data-bp="' + kg + '"><span class="ltr">' + kg + " kg</span></button>";
    }).join("");
    document.getElementById("printModalBody").innerHTML =
      '<p class="muted" style="margin-top:0">مقیاس بچ را انتخاب کنید تا اوزان دقیق توزین (<span class="ltr">T00100</span>) در جدول A4 محاسبه شوند:</p>' +
      '<div class="form-grid">' +
        '<label class="field"><span class="field-label">مبنای مقیاس‌دهی</span><select class="select" id="pmMode"><option value="pigment" ' + (state.db.settings.batchMode === "pigment" ? "selected" : "") + '>وزن خشک پیگمنت</option><option value="totalDry" ' + (state.db.settings.batchMode === "totalDry" ? "selected" : "") + '>کل وزن خشک بچ</option><option value="totalWet" ' + (state.db.settings.batchMode === "totalWet" ? "selected" : "") + '>کل وزن‌تر بچ</option></select></label>' +
        '<label class="field"><span class="field-label">مقدار هدف <span class="field-unit ltr">kg</span></span><input class="input ltr" type="number" min="1" id="pmKg" value="' + state.db.settings.batchScaleKg + '" /></label>' +
      "</div>" +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">' + presetBtns + "</div>";
    document.querySelectorAll("[data-bp]").forEach(function (b) {
      b.onclick = function () { document.getElementById("pmKg").value = b.getAttribute("data-bp"); };
    });
    modal.classList.remove("hidden");
  }

  function closePrintModal() { document.getElementById("printModal").classList.add("hidden"); }

  function buildLayerPrintPage(calc, kg) {
    const r = calc.recipe;
    const nowStr = new Date().toLocaleString("fa-IR");
    const rows = calc.materials.map(function (m) {
      return "<tr><td class=\"ltr\">" + m.step + "</td><td>" + esc(m.nameFa) + ' <span class="ltr">(' + esc(m.nameEn) + ')</span></td><td class="ltr"><strong>' + esc(m.fluidCode) + '</strong></td><td class="ltr">' + fmt(m.pph, 2) + '</td><td class="ltr">' + fmt(m.solidsPct, 1) + '%</td><td class="ltr">' + fmt(m.dryKg, 2) + '</td><td class="ltr"><strong>' + fmt(m.wetKg, 2) + '</strong></td><td class="ltr">' + fmt(m.wetSharePct, 1) + "%</td></tr>";
    }).join("");
    return (
      '<div class="print-page">' +
        '<div class="print-header"><div><h1>برگه توزین اپراتور کیچن — ' + esc(r.code) + '</h1><div class="print-meta">' + esc(r.name) + ' · ایستگاه <span class="ltr">' + esc(r.station) + '</span> · مخزن <span class="ltr">' + esc(calc.stationMeta.mixTank) + '</span></div></div><div class="print-meta" style="text-align:left"><div>تاریخ: ' + esc(nowStr) + '</div><div class="ltr">SLMC-2450 · 2.45 m</div></div></div>' +
        '<div class="print-kpi-strip">' +
          '<div class="print-kpi"><div class="print-kpi-label">سرعت / کوت خشک</div><div class="print-kpi-val ltr">' + fmt(r.speed, 0) + " m/min · " + fmt(r.gsm, 1) + " gsm</div></div>" +
          '<div class="print-kpi"><div class="print-kpi-label">جامد هدف / نهایی</div><div class="print-kpi-val ltr">' + fmt(r.targetSolids, 1) + "% / " + fmt(calc.finalSolidsPct, 2) + "%</div></div>" +
          '<div class="print-kpi"><div class="print-kpi-label">مقیاس بچ / آب تریم</div><div class="print-kpi-val ltr">' + fmt(kg, 0) + " kg · WFR " + fmt(calc.trimWaterKg, 1) + " kg</div></div>" +
          '<div class="print-kpi"><div class="print-kpi-label">کل خشک / کل‌تر</div><div class="print-kpi-val ltr">' + fmt(calc.totalDryKg, 1) + " / " + fmt(calc.actualWetKg, 1) + " kg</div></div>" +
        "</div>" +
        '<table class="print-table"><thead><tr><th>گام</th><th>ماده</th><th>کد سیال</th><th class="ltr">pph</th><th>جامد %</th><th class="ltr">خشک kg</th><th class="ltr">تر kg</th><th>سهم تر %</th></tr></thead><tbody>' + rows + "</tbody></table>" +
        '<div class="print-sign-grid"><div class="print-sign-line">اپراتور کیچن</div><div class="print-sign-line">سرپرست شیفت</div><div class="print-sign-line">کنترل کیفیت (QC)</div></div>' +
      "</div>"
    );
  }

  function executePrint() {
    if (!state.printContext) return;
    const mode = document.getElementById("pmMode").value;
    const kg = Math.max(1, Number(document.getElementById("pmKg").value) || 100);
    state.db.settings.batchMode = mode;
    state.db.settings.batchScaleKg = kg;
    saveDb();
    const mount = document.getElementById("printMount");
    if (state.printContext.kind === "layer") {
      mount.innerHTML = buildLayerPrintPage(CALC.scaleLayerToTarget(state.printContext.target, mode, kg), kg);
    } else {
      const p = state.printContext.target;
      const roll = CALC.calcPaperRollup(p, mode, kg);
      const summaryRows = roll.layers.filter(function (l) { return l.active; }).map(function (l) {
        return '<tr><td class="ltr"><strong>' + l.station + "</strong></td><td>" + esc(l.stationMeta.nameFa) + '</td><td class="ltr">' + esc(l.stationMeta.fluidCode) + '</td><td class="ltr">' + fmt(l.calc.recipe.gsm, 1) + '</td><td class="ltr">' + fmt(l.calc.wetGsm, 1) + '</td><td class="ltr">' + fmt(l.calc.finalSolidsPct, 1) + '%</td><td class="ltr">' + fmt(l.calc.dryRateKgh, 1) + '</td><td class="ltr">' + fmt(l.calc.wetRateKgh, 1) + '</td><td class="ltr">' + fmt(l.calc.totalEvapKgh, 1) + "</td></tr>";
      }).join("");
      const cover =
        '<div class="print-page">' +
          '<div class="print-header"><div><h1>پکیج کامل اپراتور گرید — ' + esc(p.code) + '</h1><div class="print-meta">' + esc(p.nameFa) + '</div></div><div class="print-meta ltr">SLMC-2450 · 2.45 m</div></div>' +
          '<table class="print-table"><thead><tr><th>ایستگاه</th><th>نقش لایه</th><th>کد سیال</th><th class="ltr">خشک gsm</th><th class="ltr">تر gsm</th><th>جامد %</th><th class="ltr">خشک kg/h</th><th class="ltr">تر kg/h</th><th class="ltr">تبخیر kg/h</th></tr></thead><tbody>' +
            summaryRows +
            '<tr style="font-weight:700;background:#f3f3f3"><td colspan="3">مجموع کل ماشین</td><td class="ltr">' + fmt(roll.totalDryGsm, 1) + '</td><td class="ltr">' + fmt(roll.totalWetGsm, 1) + '</td><td>—</td><td class="ltr">' + fmt(roll.totalDryKgh, 1) + '</td><td class="ltr">' + fmt(roll.totalWetKgh, 1) + '</td><td class="ltr">' + fmt(roll.totalEvapKgh, 1) + "</td></tr>" +
          "</tbody></table>" +
          '<div class="print-sign-grid"><div class="print-sign-line">اپراتور کیچن</div><div class="print-sign-line">سرپرست تولید</div><div class="print-sign-line">کنترل کیفیت (QC)</div></div>' +
        "</div>";
      mount.innerHTML = cover + roll.layers.filter(function (l) { return l.active; }).map(function (l) { return buildLayerPrintPage(l.calc, kg); }).join("");
    }
    closePrintModal();
    setTimeout(function () { window.print(); }, 120);
  }

  /* -------------------- HMI JSON Modal -------------------- */
  function openHmiModal(kind, target) {
    let payload, fileName;
    if (kind === "paper") {
      const roll = CALC.calcPaperRollup(target, state.db.settings.batchMode, state.db.settings.batchScaleKg);
      payload = CALC.buildPaperHmiJson(roll, state.db.settings.batchMode, state.db.settings.batchScaleKg);
      fileName = (target.code || "PAPER") + "_HMI_v5.json";
    } else {
      const calc = CALC.scaleLayerToTarget(target, state.db.settings.batchMode, state.db.settings.batchScaleKg);
      payload = CALC.buildLayerHmiJson(calc, state.db.settings.batchMode, state.db.settings.batchScaleKg);
      fileName = (target.code || "LAYER") + "_HMI_v5.json";
    }
    state.hmiContext = { jsonText: JSON.stringify(payload, null, 2), fileName: fileName };
    document.getElementById("hmiCodeBox").textContent = state.hmiContext.jsonText;
    document.getElementById("hmiModalTitle").textContent = kind === "paper" ? "خروجی JSON اتوماسیون — کاغذ کامل" : "خروجی JSON اتوماسیون — تک‌لایه";
    document.getElementById("hmiModal").classList.remove("hidden");
  }

  function closeHmiModal() { document.getElementById("hmiModal").classList.add("hidden"); }

  function renderCurrentView() {
    renderTopbar();
    if (state.view === "papers") renderPapersTab();
    else if (state.view === "layers") renderLayerStudio();
    else if (state.view === "paper") renderPaperBuilder();
    else renderSettingsAndPlots();
    renderAndroidStrip();
  }

  function bindGlobalEvents() {
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.onclick = function () { setView(btn.getAttribute("data-view")); };
    });
    document.getElementById("railThemeBtn").onclick = toggleTheme;
    document.getElementById("printModalClose").onclick = closePrintModal;
    document.getElementById("printModalCancel").onclick = closePrintModal;
    document.getElementById("printModalGo").onclick = executePrint;
    document.getElementById("hmiModalClose").onclick = closeHmiModal;
    document.getElementById("confirmModalClose").onclick = closeConfirmModal;
    document.getElementById("layerPickerClose").onclick = function () { document.getElementById("layerPickerModal").classList.add("hidden"); };
    document.getElementById("layerPickerCancel").onclick = function () { document.getElementById("layerPickerModal").classList.add("hidden"); };
    document.getElementById("layerPickerCreateNew").onclick = function () {
      jumpToCreateLayerForStation(state.pickerStation || "CO5");
    };
    document.getElementById("hmiCopyBtn").onclick = async function () {
      try { await navigator.clipboard.writeText(state.hmiContext.jsonText); toast("JSON در حافظه کپی شد."); }
      catch (_) { toast("کپی خودکار انجام نشد؛ متن را دستی انتخاب کنید."); }
    };
    document.getElementById("hmiDownloadBtn").onclick = function () {
      downloadBlob(state.hmiContext.jsonText, state.hmiContext.fileName, "application/json;charset=utf-8");
      toast("فایل JSON اتوماسیون دانلود شد.");
    };
    document.getElementById("importFileInput").onchange = function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          if (Array.isArray(parsed.papers)) state.db.papers = parsed.papers;
          if (Array.isArray(parsed.layers)) state.db.layers = parsed.layers.map(CALC.normalizeLayer);
          saveDb();
          toast("فایل JSON وارد شد.");
          renderCurrentView();
        } catch (_) { toast("فرمت فایل JSON نامعتبر است."); }
      };
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    };
  }

  async function boot() {
    await initStorage();
    applyThemeAndPlatform();
    bindGlobalEvents();
    renderCurrentView();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
