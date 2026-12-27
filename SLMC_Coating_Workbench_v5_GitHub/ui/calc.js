/* SLMC Coating Kitchen Workbench v5 — Mass Balance, Rollup, Performance Plots & Export Engine */
(function () {
  "use strict";

  const SPEC = window.SLMC_SPEC;
  const WEB_WIDTH = SPEC.line.webWidthM;
  const TRIM_WIDTH = SPEC.line.trimWidthM;

  function num(val, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function round(val, digits) {
    const f = Math.pow(10, digits === undefined ? 2 : digits);
    return Math.round((num(val, 0) + Number.EPSILON) * f) / f;
  }

  function normalizeLayer(raw) {
    const rawStation = String((raw && raw.station) || "CO5").toUpperCase();
    const station = SPEC.stations[rawStation] ? rawStation : "CO5";
    const isStarchOnly = Boolean(raw && raw.isStarchOnly);
    const gccPph = isStarchOnly ? 0 : clamp(num(raw && raw.gccPph, 65), 0, 100);
    const clayPph = isStarchOnly
      ? 0
      : raw && raw.clayPph !== undefined
        ? clamp(num(raw.clayPph, 100 - gccPph), 0, 100)
        : round(Math.max(0, 100 - gccPph), 2);
    return {
      id: String((raw && raw.id) || ("layer-" + Date.now())),
      type: "layer",
      isPreset: Boolean(raw && raw.isPreset),
      code: String((raw && raw.code) || (station + "-CUSTOM")).trim().toUpperCase(),
      name: String((raw && raw.name) || (station + " — فرمول لایه")).trim(),
      station: station,
      customStationLabel: String((raw && raw.customStationLabel) || ""),
      gccPph: gccPph,
      clayPph: clayPph,
      pigmentSlurrySolids: clamp(num(raw && raw.pigmentSlurrySolids, 72), 40, 80),
      targetSolids: clamp(num(raw && raw.targetSolids, 66), 5, 75),
      latexPph: isStarchOnly ? 0 : clamp(num(raw && raw.latexPph, 11), 0, 40),
      latexSolids: clamp(num(raw && raw.latexSolids, 50), 20, 70),
      latexTg: String((raw && raw.latexTg) || "mid (+3 to +8 °C)"),
      cmcPph: isStarchOnly ? 0 : clamp(num(raw && raw.cmcPph, 0.55), 0, 5),
      cmcSolids: clamp(num(raw && raw.cmcSolids, 12), 2, 100),
      starchPph: isStarchOnly
        ? Math.max(1, num(raw && raw.starchPph, 100))
        : clamp(num(raw && raw.starchPph, 0), 0, 100),
      starchCookedSolids: clamp(num(raw && raw.starchCookedSolids, 20), 5, 35),
      hasePph: isStarchOnly ? 0 : clamp(num(raw && raw.hasePph, 0), 0, 5),
      haseSolids: clamp(num(raw && raw.haseSolids, 30), 5, 100),
      dispersantPph: isStarchOnly ? 0 : clamp(num(raw && raw.dispersantPph, 0), 0, 5),
      dispersantSolids: clamp(num(raw && raw.dispersantSolids, 40), 5, 100),
      speed: clamp(num(raw && raw.speed, 180), 40, 400),
      gsm: clamp(num(raw && raw.gsm, 12), 0.5, 45),
      shearMode: String((raw && raw.shearMode) || "controlled"),
      t50102Flushed: Boolean(raw && raw.t50102Flushed),
      isStarchOnly: isStarchOnly,
      notes: String((raw && raw.notes) || "")
    };
  }

  function calcLayer(raw, scaleFactor) {
    const r = normalizeLayer(raw);
    const scale = scaleFactor !== undefined ? Math.max(0.01, num(scaleFactor, 1)) : 1;
    const st = SPEC.stations[r.station] || SPEC.stations.CO5;

    const materials = [];
    let step = 1;

    function addMaterial(key, nameFa, nameEn, fluidCode, pph, solidsPct) {
      if (pph <= 0) return;
      const dryKg = pph * scale;
      const sol = Math.max(0.01, solidsPct);
      const wetKg = dryKg / (sol / 100);
      materials.push({
        step: step++,
        key: key,
        nameFa: nameFa,
        nameEn: nameEn,
        fluidCode: fluidCode,
        pph: round(pph, 2),
        solidsPct: round(sol, 1),
        dryKg: dryKg,
        wetKg: wetKg
      });
    }

    if (r.isStarchOnly) {
      addMaterial("starch", "نشاسته اکسیدشده پخته", "Oxidized Starch", "XST", r.starchPph, r.starchCookedSolids);
    } else {
      addMaterial("gcc", "اسلاری کربنات کلسیم (GCC)", "GCC Slurry (90-95)", "LCC", r.gccPph, r.pigmentSlurrySolids);
      addMaterial("clay", "اسلاری کائولن (رس)", "Kaolin Clay", "KCL", r.clayPph, r.pigmentSlurrySolids);
      addMaterial("dispersant", "دیسپرسانت (اختیاری)", "Dispersant", "DSP", r.dispersantPph, r.dispersantSolids);
      addMaterial("latex", "لاتکس استایرن‌بوتادین (" + r.latexTg + ")", "SB Latex", "LLA", r.latexPph, r.latexSolids);
      addMaterial("cmc", "غلظت‌دهنده CMC", "CMC Solution", "CMC", r.cmcPph, r.cmcSolids);
      addMaterial("hase", "تعدیل‌گر رئولوژی HASE", "HASE Modifier", "HAS", r.hasePph, r.haseSolids);
      addMaterial("starch", "نشاسته پخته کمکی", "Cooked Starch", "XST", r.starchPph, r.starchCookedSolids);
    }

    const totalDryKg = materials.reduce(function (s, m) { return s + m.dryKg; }, 0);
    const baseWetKg = materials.reduce(function (s, m) { return s + m.wetKg; }, 0);
    const baseSolidsPct = baseWetKg > 0 ? (totalDryKg / baseWetKg) * 100 : 0;

    const targetWetKg = r.targetSolids > 0 ? totalDryKg / (r.targetSolids / 100) : baseWetKg;
    const rawTrimWaterKg = targetWetKg - baseWetKg;
    const needsTrimWater = rawTrimWaterKg > 0.001;
    const trimWaterKg = needsTrimWater ? rawTrimWaterKg : 0;
    const actualWetKg = baseWetKg + trimWaterKg;
    const finalSolidsPct = actualWetKg > 0 ? (totalDryKg / actualWetKg) * 100 : 0;

    if (trimWaterKg > 0.005) {
      materials.push({
        step: step++,
        key: "water",
        nameFa: "آب تنظیم / تریم",
        nameEn: "Trim / Make-up Water",
        fluidCode: "WFR",
        pph: 0,
        solidsPct: 0,
        dryKg: 0,
        wetKg: trimWaterKg
      });
    }

    const areaRateM2h = WEB_WIDTH * r.speed * 60;
    const dryRateKgh = (areaRateM2h * r.gsm) / 1000;
    const wetRateKgh = finalSolidsPct > 0 ? dryRateKgh / (finalSolidsPct / 100) : 0;

    materials.forEach(function (m) {
      m.drySharePct = totalDryKg > 0 ? (m.dryKg / totalDryKg) * 100 : 0;
      m.wetSharePct = actualWetKg > 0 ? (m.wetKg / actualWetKg) * 100 : 0;
      m.gsm = totalDryKg > 0 ? r.gsm * (m.dryKg / totalDryKg) : 0;
      m.dryRateKgh = totalDryKg > 0 ? dryRateKgh * (m.dryKg / totalDryKg) : 0;
      m.wetRateKgh = actualWetKg > 0 ? wetRateKgh * (m.wetKg / actualWetKg) : 0;
    });

    const wetGsm = finalSolidsPct > 0 ? r.gsm / (finalSolidsPct / 100) : 0;
    const totalEvapKgh = Math.max(0, wetRateKgh - dryRateKgh);
    const extraEvapKgh = Math.max(0, totalEvapKgh - st.evapRefKgh);

    const alerts = [];
    if (!needsTrimWater && rawTrimWaterKg < -0.5) {
      alerts.push({
        level: "warn",
        code: "SOLIDS_UNREACHABLE",
        titleFa: "درصد جامد هدف بالاتر از جامد پایه مواد است",
        detailFa:
          "جامد واقعی قابل‌دستیابی " +
          round(finalSolidsPct, 2) +
          "% است و نمی‌توان بدون افزایش جامد اسلاری‌ها به " +
          round(r.targetSolids, 1) +
          "% رسید."
      });
    }
    if (r.station === "CO2" && !r.t50102Flushed) {
      alerts.push({
        level: "warn",
        code: "T50102_FLUSH",
        titleFa: "کنترل فلاش مخزن مشترک T50102",
        detailFa: "پیش از تغییر بین نشاسته پخته (XST) و رنگ پیگمنته در ایستگاه CO2، شست‌وشوی کامل مخزن T50102 را تأیید کنید."
      });
    }
    if (r.station === "CO1" && !r.isStarchOnly && r.cmcPph > st.cmcRecommendedMax) {
      alerts.push({
        level: "warn",
        code: "CO1_MISTING",
        titleFa: "احتمال مه‌پاشی در تیغه هوا (CO1)",
        detailFa: "مقدار CMC (" + round(r.cmcPph, 2) + " pph) بالاتر از محدوده پیشنهادی (" + st.cmcRecommendedMax + " pph) برای CO1 است."
      });
    }
    if (!r.isStarchOnly && (finalSolidsPct < st.solidsMin - 0.1 || finalSolidsPct > st.solidsMax + 0.1)) {
      alerts.push({
        level: "info",
        code: "SOLIDS_WINDOW",
        titleFa: "درصد جامد خارج از پنجره معمول ایستگاه",
        detailFa: "محدوده رایج " + r.station + " بین " + st.solidsMin + "% تا " + st.solidsMax + "% است (مقدار فعلی: " + round(finalSolidsPct, 1) + "%)."
      });
    }
    if (r.station === "CO5" && r.starchPph > 0.5) {
      alerts.push({
        level: "warn",
        code: "CO5_STARCH",
        titleFa: "وجود نشاسته در روکش نهایی براق (CO5)",
        detailFa: "نشاسته در CO5 می‌تواند براقیت و مقاومت آب سطحی را کاهش دهد؛ برای کارهای استاندارد صفر نگه دارید."
      });
    }
    if (r.hasePph > 0.8) {
      alerts.push({
        level: "info",
        code: "HASE_DOSE",
        titleFa: "بررسی دوز بالای HASE",
        detailFa: "مقدار HASE (" + round(r.hasePph, 2) + " pph) نسبتاً بالاست؛ ویسکوزیته برشی و رفتار روی تیغه را کنترل کنید."
      });
    }
    if (r.shearMode === "high") {
      alerts.push({
        level: "info",
        code: "HIGH_SHEAR",
        titleFa: "حالت برش بالا (High Shear)",
        detailFa: "حالت ویسکوزیته بالا فعال است؛ صافی E00200 (150 µm) و رفتار رئولوژی را پایش کنید."
      });
    }
    if (extraEvapKgh > 0.5) {
      alerts.push({
        level: "info",
        code: "EVAP_LOAD",
        titleFa: "بار تبخیر بالاتر از مرجع ایستگاه",
        detailFa: "تبخیر اضافی نسبت به مرجع: " + round(extraEvapKgh, 1) + " kg/h."
      });
    }

    return {
      recipe: r,
      stationMeta: st,
      scaleFactor: scale,
      baseBasisKg: r.isStarchOnly ? r.starchPph * scale : (r.gccPph + r.clayPph) * scale,
      materials: materials,
      totalDryKg: totalDryKg,
      baseWetKg: baseWetKg,
      baseSolidsPct: baseSolidsPct,
      trimWaterKg: trimWaterKg,
      actualWetKg: actualWetKg,
      finalSolidsPct: finalSolidsPct,
      solidsDeltaPct: finalSolidsPct - r.targetSolids,
      unreachableSolids: !needsTrimWater && rawTrimWaterKg < -0.5,
      areaRateM2h: areaRateM2h,
      dryRateKgh: dryRateKgh,
      wetRateKgh: wetRateKgh,
      wetGsm: wetGsm,
      totalEvapKgh: totalEvapKgh,
      extraEvapKgh: extraEvapKgh,
      alerts: alerts
    };
  }

  function scaleLayerToTarget(raw, mode, targetKg) {
    const base = calcLayer(raw, 1);
    const val = Math.max(1, num(targetKg, 100));
    let factor = 1;
    if (mode === "totalWet") {
      factor = base.actualWetKg > 0 ? val / base.actualWetKg : 1;
    } else if (mode === "totalDry") {
      factor = base.totalDryKg > 0 ? val / base.totalDryKg : 1;
    } else {
      factor = base.baseBasisKg > 0 ? val / base.baseBasisKg : 1;
    }
    return calcLayer(raw, factor);
  }

  function buildLayerRecipeFromPaperSlot(paper, stationCode, slot) {
    const isStarch = Boolean(slot && slot.isStarchOnly);
    const gcc = isStarch ? 0 : clamp(num(slot && slot.gccPph, 65), 0, 100);
    const clay = isStarch ? 0 : round(Math.max(0, 100 - gcc), 2);
    const gsmObj = (slot && slot.gsm) || {};
    const solObj = (slot && slot.solids) || {};
    return normalizeLayer({
      id: (paper.id || "paper") + "-" + stationCode.toLowerCase(),
      isPreset: paper.isPreset,
      code: (slot && slot.sourceLayerCode) || ((paper.code || "PAPER") + "-" + stationCode),
      name: (slot && slot.roleFa) || ((paper.nameFa || paper.code || "کاغذ") + " · " + stationCode),
      station: stationCode,
      gccPph: gcc,
      clayPph: clay,
      pigmentSlurrySolids: num(slot && slot.pigmentSlurrySolids, 71),
      targetSolids: num(solObj.target !== undefined ? solObj.target : solObj, 65),
      latexPph: isStarch ? 0 : num(slot && slot.latexPph, 10),
      latexSolids: num(slot && slot.latexSolids, 50),
      latexTg: String((slot && slot.latexTg) || "mid (+3 to +8 °C)"),
      cmcPph: isStarch ? 0 : num(slot && slot.cmcPph, 0.4),
      cmcSolids: num(slot && slot.cmcSolids, 12),
      starchPph: isStarch ? 100 : num(slot && slot.starchPph, 0),
      starchCookedSolids: num(paper.starchCookedSolids, 20),
      hasePph: isStarch ? 0 : num(slot && slot.hasePph, 0),
      haseSolids: num(slot && slot.haseSolids, 30),
      dispersantPph: isStarch ? 0 : num(slot && slot.dispersantPph, 0),
      dispersantSolids: num(slot && slot.dispersantSolids, 40),
      speed: num(paper.defaultSpeed, 180),
      gsm: num(gsmObj.target !== undefined ? gsmObj.target : gsmObj, 12),
      shearMode: String((slot && slot.shearMode) || "controlled"),
      t50102Flushed: Boolean(slot && slot.t50102Flushed),
      isStarchOnly: isStarch,
      notes: String((slot && slot.roleFa) || "")
    });
  }

  function calcPaperRollup(paper, scaleMode, scaleKg) {
    const layersOut = [];
    let totalDryGsm = 0;
    let totalWetGsm = 0;
    let totalDryKgh = 0;
    let totalWetKgh = 0;
    let totalEvapKgh = 0;
    let totalBatchWetKg = 0;
    let totalBatchDryKg = 0;
    const allAlerts = [];
    const speed = num(paper.defaultSpeed, 180);
    const areaRateM2h = WEB_WIDTH * speed * 60;

    SPEC.stationOrder.forEach(function (stCode) {
      const slot = (paper.layers && paper.layers[stCode]) || { active: false };
      if (!slot.active) {
        layersOut.push({ station: stCode, stationMeta: SPEC.stations[stCode], active: false, slot: slot, calc: null });
        return;
      }
      const recipe = buildLayerRecipeFromPaperSlot(paper, stCode, slot);
      const calc = scaleLayerToTarget(recipe, scaleMode || "pigment", scaleKg || 100);
      totalDryGsm += recipe.gsm;
      totalWetGsm += calc.wetGsm;
      totalDryKgh += calc.dryRateKgh;
      totalWetKgh += calc.wetRateKgh;
      totalEvapKgh += calc.totalEvapKgh;
      totalBatchWetKg += calc.actualWetKg;
      totalBatchDryKg += calc.totalDryKg;
      calc.alerts.forEach(function (a) {
        allAlerts.push({ station: stCode, level: a.level, code: a.code, titleFa: a.titleFa, detailFa: a.detailFa });
      });
      layersOut.push({ station: stCode, stationMeta: SPEC.stations[stCode], active: true, slot: slot, recipe: recipe, calc: calc });
    });

    const baseTarget = num(paper.baseGsm && paper.baseGsm.target, 170);
    return {
      paper: paper,
      speed: speed,
      areaRateM2h: areaRateM2h,
      baseGsmTarget: baseTarget,
      finalBoardGsm: baseTarget + totalDryGsm,
      activeCount: layersOut.filter(function (l) { return l.active; }).length,
      totalDryGsm: totalDryGsm,
      totalWetGsm: totalWetGsm,
      totalDryKgh: totalDryKgh,
      totalWetKgh: totalWetKgh,
      totalEvapKgh: totalEvapKgh,
      totalBatchWetKg: totalBatchWetKg,
      totalBatchDryKg: totalBatchDryKg,
      layers: layersOut,
      alerts: allAlerts
    };
  }

  /* ---- v5 Performance Plot Data Generators ---- */
  function calcEvapCurves(paper, speeds) {
    const pts = Array.isArray(speeds) && speeds.length ? speeds : [100, 125, 150, 175, 200, 225, 250];
    const roll = calcPaperRollup(paper, "pigment", 100);
    const active = roll.layers.filter(function (l) { return l.active; });

    const series = active.map(function (entry) {
      return {
        station: entry.station,
        evapPerSpeed: pts.map(function (spd) {
          const factor = roll.speed > 0 ? spd / roll.speed : 1;
          return { speed: spd, evapKgh: entry.calc.totalEvapKgh * factor };
        })
      };
    });

    const total = pts.map(function (spd) {
      const factor = roll.speed > 0 ? spd / roll.speed : 1;
      return { speed: spd, evapKgh: roll.totalEvapKgh * factor };
    });

    const maxEvap = Math.max(100, Math.max.apply(null, total.map(function (t) { return t.evapKgh; })));
    return { speeds: pts, currentSpeed: roll.speed, currentTotalEvap: roll.totalEvapKgh, maxEvap: maxEvap, series: series, total: total };
  }

  function calcPaperMaterialMix(rollup) {
    const meta = {
      gcc: { labelFa: "GCC", color: "#38bdf8" },
      clay: { labelFa: "Clay", color: "#818cf8" },
      latex: { labelFa: "SB Latex", color: "#2dd4bf" },
      starch: { labelFa: "Starch", color: "#f97316" },
      cmc: { labelFa: "CMC", color: "#fbbf24" },
      hase: { labelFa: "HASE", color: "#e879f9" },
      dispersant: { labelFa: "Dispersant", color: "#94a3b8" }
    };
    const sums = {};
    let totalDry = 0;

    rollup.layers.forEach(function (entry) {
      if (!entry.active) return;
      entry.calc.materials.forEach(function (m) {
        if (m.key === "water" || m.dryRateKgh <= 0) return;
        sums[m.key] = (sums[m.key] || 0) + m.dryRateKgh;
        totalDry += m.dryRateKgh;
      });
    });

    return Object.keys(sums)
      .filter(function (k) { return sums[k] > 0.01; })
      .sort(function (a, b) { return sums[b] - sums[a]; })
      .map(function (k) {
        return {
          key: k,
          label: (meta[k] && meta[k].labelFa) || k,
          color: (meta[k] && meta[k].color) || "#64748b",
          dryKgh: sums[k],
          sharePct: totalDry > 0 ? (sums[k] / totalDry) * 100 : 0
        };
      });
  }

  function calcPerformanceProfile(rollup) {
    const active = rollup.layers.filter(function (l) { return l.active; });
    const topLayer = active.find(function (l) { return l.station === "CO5"; }) || active[active.length - 1];
    const pigLayers = active.filter(function (l) { return !l.recipe.isStarchOnly; });

    function avg(arr, fn) {
      if (!arr.length) return 0;
      return arr.reduce(function (s, x) { return s + fn(x); }, 0) / arr.length;
    }

    const topClay = topLayer && !topLayer.recipe.isStarchOnly ? topLayer.recipe.clayPph : 25;
    const topGcc = topLayer && !topLayer.recipe.isStarchOnly ? topLayer.recipe.gccPph : 75;
    const topStarch = topLayer ? topLayer.recipe.starchPph : 0;
    const topSolids = topLayer ? topLayer.calc.finalSolidsPct : 64;
    const topTg = topLayer ? topLayer.recipe.latexTg : "mid";

    const avgLatex = avg(pigLayers, function (l) { return l.recipe.latexPph; });
    const avgCmc = avg(pigLayers, function (l) { return l.recipe.cmcPph; });
    const avgHase = avg(pigLayers, function (l) { return l.recipe.hasePph; });
    const avgStarch = avg(pigLayers, function (l) { return l.recipe.starchPph; });
    const avgSolids = avg(pigLayers, function (l) { return l.calc.finalSolidsPct; });

    const softBonus = pigLayers.some(function (l) { return String(l.recipe.latexTg).includes("soft"); }) ? 12 : 0;
    const hardPenalty = String(topTg).includes("hard") ? -10 : 0;
    const hardPickBonus = String(topTg).includes("hard") ? 8 : 0;

    const gloss = clamp(42 + topClay * 0.95 + (topSolids - 60) * 2.2 - topStarch * 2.5 - (topGcc > 75 ? 6 : 0), 18, 96);
    const pick = clamp(38 + avgLatex * 3.8 + avgStarch * 2.4 + hardPickBonus, 20, 96);
    const fold = clamp(36 + avgLatex * 3.5 + softBonus + hardPenalty - avgStarch * 2.2, 18, 95);
    const waterRet = clamp(34 + avgCmc * 82 + avgHase * 42 + (avgSolids - 55) * 1.1, 20, 95);
    const runnability = clamp(48 + (avgSolids >= 60 && avgSolids <= 67.5 ? 20 : 6) + (avgCmc >= 0.25 && avgCmc <= 0.6 ? 16 : 4) - (rollup.totalEvapKgh > 2100 ? 12 : 0) - (avgHase > 0.8 ? 8 : 0), 22, 95);

    return [
      { key: "gloss", labelFa: "براقیت (Gloss 75°)", score: Math.round(gloss), color: "#38bdf8" },
      { key: "pick", labelFa: "مقاومت کشش سطحی (Pick Strength)", score: Math.round(pick), color: "#2dd4bf" },
      { key: "fold", labelFa: "مقاومت ترک تاخوردگی (Fold Resistance)", score: Math.round(fold), color: "#818cf8" },
      { key: "waterRet", labelFa: "حفظ آب / روانی (Water Retention)", score: Math.round(waterRet), color: "#fbbf24" },
      { key: "runnability", labelFa: "پایداری و کاهش گردوغبار (Runnability)", score: Math.round(runnability), color: "#34d399" }
    ];
  }

  function buildLayerHmiJson(calc, batchMode, batchTargetKg) {
    const r = calc.recipe;
    const st = calc.stationMeta;
    return {
      schema: "slmc.hmi.layer.v5",
      generatedAt: new Date().toISOString(),
      line: { code: SPEC.line.code, webWidthM: WEB_WIDTH, trimWidthM: TRIM_WIDTH },
      recipe: {
        id: r.id,
        code: r.code,
        name: r.name,
        station: r.station,
        fluidCode: st.fluidCode,
        mixTank: st.mixTank,
        pressureScreen: st.screen,
        screenMicron: SPEC.line.pressureScreenMicron,
        isStarchOnly: r.isStarchOnly,
        shearMode: r.shearMode
      },
      targets: {
        speedMmin: round(r.speed, 1),
        dryCoatGsm: round(r.gsm, 2),
        wetCoatGsm: round(calc.wetGsm, 2),
        targetSolidsPct: round(r.targetSolids, 2),
        finalSolidsPct: round(calc.finalSolidsPct, 2),
        areaRateM2h: round(calc.areaRateM2h, 1),
        dryRateKgh: round(calc.dryRateKgh, 2),
        wetRateKgh: round(calc.wetRateKgh, 2),
        totalEvapKgh: round(calc.totalEvapKgh, 2)
      },
      batch: {
        mode: batchMode || "pigment",
        requestedKg: round(num(batchTargetKg, 100), 2),
        totalDryKg: round(calc.totalDryKg, 2),
        trimWaterKg: round(calc.trimWaterKg, 2),
        totalWetKg: round(calc.actualWetKg, 2)
      },
      dosingSequence: calc.materials.map(function (m) {
        return {
          step: m.step,
          fluidCode: m.fluidCode,
          material: m.nameEn,
          pph: round(m.pph, 2),
          solidsPct: round(m.solidsPct, 1),
          dryKg: round(m.dryKg, 2),
          wetKg: round(m.wetKg, 2),
          wetSharePct: round(m.wetSharePct, 2)
        };
      }),
      alerts: calc.alerts.map(function (a) {
        return { code: a.code, level: a.level, message: a.titleFa };
      })
    };
  }

  function buildPaperHmiJson(rollup, batchMode, batchTargetKg) {
    const p = rollup.paper;
    return {
      schema: "slmc.hmi.paper.v5",
      generatedAt: new Date().toISOString(),
      line: { code: SPEC.line.code, webWidthM: WEB_WIDTH, trimWidthM: TRIM_WIDTH },
      grade: {
        id: p.id,
        code: p.code,
        nameFa: p.nameFa,
        nameEn: p.nameEn,
        category: p.category,
        baseGsm: p.baseGsm,
        defaultSpeedMmin: rollup.speed
      },
      machineTotals: {
        activeLayers: rollup.activeCount,
        totalDryCoatGsm: round(rollup.totalDryGsm, 2),
        totalWetCoatGsm: round(rollup.totalWetGsm, 2),
        finalBoardGsm: round(rollup.finalBoardGsm, 2),
        areaRateM2h: round(rollup.areaRateM2h, 1),
        totalDryKgh: round(rollup.totalDryKgh, 2),
        totalWetKgh: round(rollup.totalWetKgh, 2),
        totalEvapKgh: round(rollup.totalEvapKgh, 2)
      },
      batchBasis: {
        mode: batchMode || "pigment",
        perLayerTargetKg: round(num(batchTargetKg, 100), 2),
        combinedDryKg: round(rollup.totalBatchDryKg, 2),
        combinedWetKg: round(rollup.totalBatchWetKg, 2)
      },
      layers: rollup.layers.map(function (entry) {
        if (!entry.active) return { station: entry.station, active: false };
        return Object.assign({ active: true }, buildLayerHmiJson(entry.calc, batchMode, batchTargetKg));
      })
    };
  }

  window.SLMC_CALC = {
    WEB_WIDTH: WEB_WIDTH,
    TRIM_WIDTH: TRIM_WIDTH,
    num: num,
    clamp: clamp,
    round: round,
    normalizeLayer: normalizeLayer,
    calcLayer: calcLayer,
    scaleLayerToTarget: scaleLayerToTarget,
    buildLayerRecipeFromPaperSlot: buildLayerRecipeFromPaperSlot,
    calcPaperRollup: calcPaperRollup,
    calcEvapCurves: calcEvapCurves,
    calcPaperMaterialMix: calcPaperMaterialMix,
    calcPerformanceProfile: calcPerformanceProfile,
    buildLayerHmiJson: buildLayerHmiJson,
    buildPaperHmiJson: buildPaperHmiJson
  };
})();
