// Flu tracker: draws the page from data/flu.json (updated daily by a workflow) and map.json.
// The helpers at the top are pure and tested in tests/flu_tracker_test.ts; rendering follows.
var FluTracker = (function () {
  "use strict";

  const SUBTYPE_NAMES = { h1n1: "A(H1N1)", h3n2: "A(H3N2)", aunk: "influenza A (not subtyped)", b: "B" };

  function weekParts(label) {
    const [y, w] = label.split("-W").map(Number);
    return [y, w];
  }

  // ISO weeks in a year: 53 when it starts on a Thursday, or on a Wednesday in a leap year.
  function weeksIn(y) {
    const p = (x) => (x + Math.floor(x / 4) - Math.floor(x / 100) + Math.floor(x / 400)) % 7;
    return p(y) === 4 || p(y - 1) === 3 ? 53 : 52;
  }

  // A flu season runs from week 40 to week 20; off-season weeks belong to the season that just ended.
  function seasonStart(label) {
    const [y, w] = weekParts(label);
    return w >= 40 ? y : y - 1;
  }

  function seasonLabel(start) {
    return start + "–" + String(start + 1).slice(2);
  }

  function seasonIndex(label) {
    const [y, w] = weekParts(label);
    if (w >= 40) return w - 40;
    if (w <= 20) return w + weeksIn(y - 1) - 40;
    return null;
  }

  function seasons(gp, keep = 10) {
    if (!gp.length) return [];
    const lastWeek = gp[gp.length - 1].week;
    const latest = seasonStart(lastWeek);
    const byStart = new Map();
    gp.forEach((r) => {
      const idx = seasonIndex(r.week);
      const start = seasonStart(r.week);
      if (idx === null || start < latest - keep) return;
      if (!byStart.has(start)) byStart.set(start, []);
      byStart.get(start).push([idx, r.rate]);
    });
    return [...byStart.keys()].sort((a, b) => a - b).map((start) => ({
      label: seasonLabel(start),
      start,
      current: start === latest,
      ended: start === latest && seasonIndex(lastWeek) === null,
      pts: byStart.get(start).sort((a, b) => a[0] - b[0]),
    }));
  }

  function change(series, key) {
    const last = series[series.length - 1];
    const prev = series.length > 1 ? series[series.length - 2] : null;
    const before = prev ? prev[key] : null;
    return {
      week: last.week,
      value: last[key],
      prev: before,
      pct: before ? Math.round(((last[key] - before) / before) * 100) : null,
    };
  }

  function direction(pct) {
    if (pct === null || Math.abs(pct) <= 5) return "level";
    return pct > 0 ? "rising" : "falling";
  }

  function headline(frPct, chPct) {
    const fr = direction(frPct), ch = direction(chPct);
    return fr === ch ? "Flu is " + fr + " in France and Switzerland" : "Flu is " + fr + " in France and " + ch + " in Switzerland";
  }

  function dominant(swabs, fromWeek) {
    const sum = { h1n1: 0, h3n2: 0, aunk: 0, b: 0 };
    swabs.filter((r) => r.week >= fromWeek).forEach((r) => Object.keys(sum).forEach((k) => { sum[k] += r[k] || 0; }));
    const total = sum.h1n1 + sum.h3n2 + sum.aunk + sum.b;
    if (!total) return null;
    const key = Object.keys(sum).reduce((a, b) => (sum[b] > sum[a] ? b : a));
    const share = sum[key] / total;
    return share > 0.5 ? { key, share: Math.round(share * 1000) / 1000, total } : null;
  }

  function weekNo(label) {
    return weekParts(label)[1];
  }

  function changeWords(pct, suffix) {
    if (pct === null) return "";
    if (pct === 0) return ", unchanged" + suffix;
    return ", " + (pct > 0 ? "up " : "down ") + Math.abs(pct) + "%" + suffix;
  }

  function seasonFrom(swabs) {
    return swabs.length ? seasonStart(swabs[swabs.length - 1].week) + "-W40" : "9999-W99";
  }

  function summary(data) {
    const fr = change(data.france.gp, "rate");
    const ch = change(data.switzerland.gp, "rate");
    let text = "In week " + weekNo(fr.week) + ", French GPs saw " + Math.round(fr.value) +
      " visits for flu-like illness per 100,000 people" + changeWords(fr.pct, " on the week before") + ". " +
      "Swiss GPs saw " + Math.round(ch.value) + " in week " + weekNo(ch.week) + changeWords(ch.pct, "") + ".";
    const dFr = dominant(data.france.swabs, seasonFrom(data.france.swabs));
    const dCh = dominant(data.switzerland.swabs, seasonFrom(data.switzerland.swabs));
    if (dFr && dCh && dFr.key === dCh.key) {
      text += " " + SUBTYPE_NAMES[dFr.key] + " makes up most positive swabs in both countries.";
    } else {
      if (dFr) text += " " + SUBTYPE_NAMES[dFr.key] + " makes up most positive swabs in France.";
      if (dCh) text += " " + SUBTYPE_NAMES[dCh.key] + " makes up most positive swabs in Switzerland.";
    }
    return text;
  }

  // Four breaks for five equal classes, on a round step that covers the week's maximum.
  function classBreaks(values, classes = 5) {
    const raw = Math.max(...values, 0) / classes;
    let step = 1;
    if (raw > 0) {
      const n = Math.floor(Math.log10(raw));
      const candidates = [];
      [n, n + 1].forEach((e) => [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8].forEach((m) => candidates.push(Number((m * 10 ** e).toPrecision(12)))));
      step = candidates.find((c) => c >= raw);
    }
    const out = [];
    for (let i = 1; i < classes; i++) out.push(Number((i * step).toPrecision(12)));
    return out;
  }

  function classOf(v, breaks) {
    return breaks.filter((b) => v >= b).length;
  }

  return {
    weekParts, weeksIn, seasonStart, seasonLabel, seasonIndex, seasons, change, direction, headline,
    dominant, summary, classBreaks, classOf, weekNo, SUBTYPE_NAMES,
  };
})();

if (typeof document !== "undefined" && FluTracker.start) {
  document.addEventListener("DOMContentLoaded", () => FluTracker.start(document));
}
