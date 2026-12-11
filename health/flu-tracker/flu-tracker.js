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

  // Change on the week before: relative for counts and rates, in points for shares.
  function changeChip(value, prev, kind, digits = 1) {
    if (value == null || prev == null || (kind === "pct" && !prev)) return { text: "", cls: "" };
    const d = kind === "pct" ? Math.round(((value - prev) / prev) * 100) : Number((value - prev).toFixed(digits));
    const text = (d > 0 ? "+" : "") + (kind === "pct" ? d + "%" : d.toFixed(digits) + " pts");
    return { text, cls: d > 0 ? "is-up" : d < 0 ? "is-down" : "" };
  }

  const int = (v) => Math.round(v).toLocaleString("en-US");
  const lastTwo = (s) => [s[s.length - 1], s.length > 1 ? s[s.length - 2] : null];

  function cardRows(data) {
    const fr = data.france, ch = data.switzerland;
    const [g, g0] = lastTwo(fr.gp), [e, e0] = lastTwo(fr.er), [s, s0] = lastTwo(fr.swabs);
    const [cg, cg0] = lastTwo(ch.gp), [l, l0] = lastTwo(ch.lab.national), [cs, cs0] = lastTwo(ch.swabs);
    const prev = (r, k) => (r ? r[k] : null);
    const wk = (r) => "week " + weekNo(r.week);
    return {
      france: [
        { label: "GP visits for flu-like illness", value: int(g.rate), unit: "per 100,000", chip: changeChip(g.rate, prev(g0, "rate"), "pct"),
          foot: "Réseau Sentinelles · " + wk(g) + " · 95% interval " + int(g.low) + " to " + int(g.up) },
        { label: "Emergency department visits for flu", value: e.er.toFixed(2) + "%", unit: "of all visits", chip: changeChip(e.er, prev(e0, "er"), "pts", 2),
          foot: (e.sos == null ? "" : "SOS Médecins house calls for flu: " + e.sos.toFixed(1) + "% · ") + wk(e) },
        { label: "Sentinel swabs positive for flu", value: s.pct.toFixed(1) + "%", unit: "of " + int(s.n) + " swabs", chip: changeChip(s.pct, prev(s0, "pct"), "pts", 1),
          foot: "Réseau Sentinelles · " + wk(s) },
      ],
      switzerland: [
        { label: "GP visits for flu-like illness", value: int(cg.rate), unit: "per 100,000", chip: changeChip(cg.rate, prev(cg0, "rate"), "pct"),
          foot: (cg.share == null ? "" : cg.share.toFixed(2) + "% of all GP consultations · ") + "Sentinella · " + wk(cg) },
        { label: "Lab-confirmed flu cases", value: int(l.cases), unit: "cases, " + l.inc.toFixed(2) + " per 100,000", chip: changeChip(l.cases, prev(l0, "cases"), "pct"),
          foot: "Mandatory reporting to the FOPH · " + wk(l) + " · late reports still arrive" },
        { label: "Sentinel swabs positive for flu", value: cs.pct.toFixed(1) + "%", unit: "of " + int(cs.n) + " swabs", chip: changeChip(cs.pct, prev(cs0, "pct"), "pts", 1),
          foot: "Sentinella · " + wk(cs) },
      ],
    };
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function asOf(data) {
    const d = new Date(data.generated);
    const fr = data.france.gp[data.france.gp.length - 1].week, ch = data.switzerland.gp[data.switzerland.gp.length - 1].week;
    return "France: week " + weekNo(fr) + " · Switzerland: week " + weekNo(ch) +
      " · checked " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }

  // ---------- drawing (browser only) ----------

  const SVG = "http://www.w3.org/2000/svg";
  const COLORS = { france: "#2a78d6", switzerland: "#eb6834" };

  function h(doc, tag, attrs, text) {
    const node = doc.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (v != null) node.setAttribute(k, v); });
    if (text != null) node.textContent = text;
    return node;
  }

  function s(doc, tag, attrs, text) {
    const node = doc.createElementNS(SVG, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (v != null) node.setAttribute(k, v); });
    if (text != null) node.textContent = text;
    return node;
  }

  function path(points) {
    return points.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
  }

  // A tooltip box inside a positioned chart container; lines[0] is the bold first line.
  function tooltip(doc, box) {
    const tip = h(doc, "div", { class: "ft-tip", role: "status" });
    tip.hidden = true;
    box.appendChild(tip);
    return {
      show(lines, xFrac, flip) {
        tip.replaceChildren(...lines.map((t, i) => h(doc, i ? "span" : "strong", i === lines.length - 1 && lines.length > 2 ? { class: "ft-tip-sub" } : {}, t)));
        tip.hidden = false;
        const x = xFrac * box.clientWidth;
        tip.style.top = "6px";
        tip.style.left = (flip ? Math.max(0, x - tip.offsetWidth - 12) : Math.min(box.clientWidth - tip.offsetWidth, x + 12)) + "px";
      },
      hide() { tip.hidden = true; },
    };
  }

  function renderNow(doc, data) {
    const fr = change(data.france.gp, "rate"), ch = change(data.switzerland.gp, "rate");
    doc.getElementById("ft-headline").textContent = headline(fr.pct, ch.pct);
    doc.getElementById("ft-summary").textContent = summary(data);
    doc.getElementById("ft-asof").textContent = asOf(data);
  }

  function renderCards(doc, data) {
    const rows = cardRows(data);
    [["france", "ft-cards-fr"], ["switzerland", "ft-cards-ch"]].forEach(([country, id]) => {
      doc.getElementById(id).replaceChildren(...rows[country].map((r) => {
        const row = h(doc, "div", { class: "ft-row" });
        const value = h(doc, "div", { class: "ft-row-value" });
        value.append(h(doc, "span", { class: "ft-big" }, r.value), h(doc, "span", { class: "ft-unit" }, r.unit));
        if (r.chip.text) value.append(h(doc, "span", { class: "ft-chg " + r.chip.cls, title: "Change on the week before" }, r.chip.text));
        row.append(h(doc, "span", { class: "ft-row-label" }, r.label), value, h(doc, "span", { class: "ft-row-foot" }, r.foot));
        return row;
      }));
    });
  }

  function renderSeasons(doc, data, country) {
    const box = doc.getElementById("ft-season-chart");
    const color = COLORS[country];
    const all = seasons(data[country].gp);
    const cur = all.find((x) => x.current);
    const past = all.filter((x) => !x.current);
    const W = 720, H = 300, L = 44, R = 70, T = 14, B = 34;
    const xMax = Math.max(32, ...all.flatMap((x) => x.pts.map((p) => p[0])));
    const max = Math.max(...all.flatMap((x) => x.pts.map((p) => p[1])), 1);
    const step = max > 400 ? 200 : max > 200 ? 100 : 50;
    const yMax = Math.ceil(max / step) * step;
    const X = (i) => L + (i / xMax) * (W - L - R);
    const Y = (v) => T + (1 - v / yMax) * (H - T - B);
    const weekOf = (i) => (i <= 12 ? 40 + i : i - 12);

    const svg = s(doc, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": (country === "france" ? "France" : "Switzerland") + ": GP visits for flu-like illness per 100,000 by week of season, " +
        (cur ? cur.label : "") + " against the ten seasons before" });
    for (let v = 0; v <= yMax; v += step) {
      svg.append(s(doc, "line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v ? "#eef1f5" : "#dde3ea" }));
      svg.append(s(doc, "text", { x: L - 8, y: Y(v), dy: "0.32em", "text-anchor": "end" }, int(v)));
    }
    [0, 4, 8, 12, 16, 20, 24, 28, 32].forEach((i) => svg.append(s(doc, "text", { class: "ft-week", x: X(i), y: H - B + 20, "text-anchor": "middle" }, "W" + weekOf(i))));
    past.forEach((x) => svg.append(s(doc, "path", { d: path(x.pts.map((p) => [X(p[0]), Y(p[1])])), fill: "none", stroke: "#c9d1da", "stroke-width": 1.25 })));
    const rule = s(doc, "line", { y1: T, y2: H - B, stroke: "#8b96a3", "stroke-dasharray": "3 3", visibility: "hidden" });
    svg.append(rule);
    if (cur && cur.pts.length) {
      svg.append(s(doc, "path", { d: path(cur.pts.map((p) => [X(p[0]), Y(p[1])])), fill: "none", stroke: color, "stroke-width": 2.75, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      const end = cur.pts[cur.pts.length - 1];
      svg.append(s(doc, "circle", { cx: X(end[0]), cy: Y(end[1]), r: 5, fill: color, stroke: "#ffffff", "stroke-width": 2 }));
      svg.append(s(doc, "text", { class: "ft-end", x: X(end[0]) + 9, y: Y(end[1]), dy: "0.32em" }, int(end[1])));
    }
    const hit = s(doc, "rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" });
    svg.append(hit);
    box.replaceChildren(svg);
    const tip = tooltip(doc, box);
    hit.addEventListener("pointermove", (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(xMax, Math.round(((((ev.clientX - r.left) / r.width) * W) - L) / (W - L - R) * xMax)));
      const vals = past.map((x) => (x.pts.find((p) => p[0] === i) || [])[1]).filter((v) => v != null);
      const cp = cur && cur.pts.find((p) => p[0] === i);
      rule.setAttribute("x1", X(i)); rule.setAttribute("x2", X(i)); rule.setAttribute("visibility", "visible");
      tip.show(["Week " + weekOf(i),
        (cur ? cur.label : "This season") + ": " + (cp ? int(cp[1]) + " per 100,000" : "no data yet"),
        "Ten seasons before: " + (vals.length ? int(Math.min(...vals)) + " to " + int(Math.max(...vals)) : "no data")], X(i) / W, i > xMax * 0.62);
    });
    hit.addEventListener("pointerleave", () => { tip.hide(); rule.setAttribute("visibility", "hidden"); });

    doc.getElementById("ft-season-key").style.borderTopColor = color;
    doc.getElementById("ft-season-label").textContent = cur ? (cur.ended ? "Last season, " + cur.label + " (ended)" : "This season, " + cur.label) : "This season";
    doc.getElementById("ft-season-source").textContent = "Source: " + (country === "france" ? "Réseau Sentinelles" : "FOPH Sentinella");
  }

  function setupSeasons(doc, data) {
    const tabs = [...doc.querySelectorAll("#ft-season-tabs [role=tab]")];
    const pick = (btn) => {
      tabs.forEach((t) => t.setAttribute("aria-selected", t === btn ? "true" : "false"));
      renderSeasons(doc, data, btn.dataset.country);
    };
    tabs.forEach((t) => t.addEventListener("click", () => pick(t)));
    pick(tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0]);
  }

  function start(doc) {
    const get = (url) => fetch(url, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(url + ": HTTP " + r.status); return r.json(); });
    Promise.all([get("data/flu.json"), get("map.json")])
      .then(([data, map]) => {
        renderNow(doc, data);
        renderCards(doc, data);
        setupSeasons(doc, data);
        if (typeof renderMap === "function") renderMap(doc, data, map);
        if (typeof renderLabs === "function") renderLabs(doc, data);
      })
      .catch((err) => {
        doc.getElementById("ft-error").hidden = false;
        doc.getElementById("ft-headline").textContent = "";
        if (typeof console !== "undefined") console.error(err);
      });
  }

  return {
    weekParts, weeksIn, seasonStart, seasonLabel, seasonIndex, seasons, change, direction, headline,
    dominant, summary, classBreaks, classOf, weekNo, SUBTYPE_NAMES, changeChip, cardRows, asOf, start,
  };
})();

if (typeof document !== "undefined" && FluTracker.start) {
  document.addEventListener("DOMContentLoaded", () => FluTracker.start(document));
}
