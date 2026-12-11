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

  // ISO week number at index `idx` of the season starting in `start` (week 53 only when that year has one).
  function seasonWeek(start, idx) {
    const n = weeksIn(start);
    return 40 + idx <= n ? 40 + idx : idx - (n - 40);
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

  // Off-season week-to-week swings are noise around a low baseline, so they get no direction.
  function headline(frPct, chPct, offSeason = false) {
    if (offSeason) return "It's between flu seasons in France and Switzerland";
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
        { label: "Sentinel swabs positive for flu", value: s.pct.toFixed(1) + "%", unit: s.n == null ? "swab count not published" : "of " + int(s.n) + " swabs", chip: changeChip(s.pct, prev(s0, "pct"), "pts", 1),
          foot: "Réseau Sentinelles · " + wk(s) },
      ],
      switzerland: [
        { label: "GP visits for flu-like illness", value: int(cg.rate), unit: "per 100,000", chip: changeChip(cg.rate, prev(cg0, "rate"), "pct"),
          foot: (cg.share == null ? "" : cg.share.toFixed(2) + "% of all GP consultations · ") + "Sentinella · " + wk(cg) },
        { label: "Lab-confirmed flu cases", value: int(l.cases), unit: "cases, " + l.inc.toFixed(2) + " per 100,000", chip: changeChip(l.cases, prev(l0, "cases"), "pct"),
          foot: "Mandatory reporting to the FOPH · " + wk(l) + " · late reports still arrive" },
        { label: "Sentinel swabs positive for flu", value: cs.pct.toFixed(1) + "%", unit: cs.n == null ? "swab count not published" : "of " + int(cs.n) + " swabs", chip: changeChip(cs.pct, prev(cs0, "pct"), "pts", 1),
          foot: "Sentinella · " + wk(cs) },
      ],
    };
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function asOf(data) {
    const d = new Date(data.generated);
    const fr = data.france.gp[data.france.gp.length - 1].week, ch = data.switzerland.gp[data.switzerland.gp.length - 1].week;
    return "France: week " + weekNo(fr) + " · Switzerland: week " + weekNo(ch) +
      " · updated " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }

  function legendLabels(breaks, unit) {
    const n = breaks.length;
    return [0, ...breaks].map((b, i) =>
      i === 0 ? "under " + breaks[0] + unit : i === n ? breaks[n - 1] + unit + "+" : breaks[i - 1] + " to " + breaks[i]);
  }

  function ranked(rows, key, n) {
    return rows.filter((r) => r[key] != null).sort((a, b) => b[key] - a[key]).slice(0, n);
  }

  function weeksText(weeks) {
    const nums = weeks.map(weekNo);
    return nums.length > 1 ? "weeks " + nums.slice(0, -1).join(", ") + " and " + nums[nums.length - 1] : "week " + nums[0];
  }

  function placeInfo(kind, row, weeks) {
    if (kind === "fr") {
      return row.name + " · " + row.er.toFixed(2) + "% of emergency visits · SOS Médecins" +
        (row.sos == null ? ": no data" : " " + row.sos.toFixed(1) + "%");
    }
    return row.name + " · " + int(row.cases) + " cases in " + weeksText(weeks) + " · " + row.per100k.toFixed(1) + " per 100,000";
  }

  function isoMonday(label) {
    const [y, w] = weekParts(label);
    const jan4 = Date.UTC(y, 0, 4);
    const dow = (new Date(jan4).getUTCDay() + 6) % 7;
    return jan4 + ((w - 1) * 7 - dow) * 864e5;
  }

  // Weekly positivity from `fromWeek`, leaving out weeks with fewer than 10 swabs.
  function positivitySeries(swabs, fromWeek) {
    return swabs.filter((r) => r.week >= fromWeek && r.n >= 10 && r.pct != null)
      .map((r) => ({ week: r.week, pct: r.pct, n: r.n, t: isoMonday(r.week) }));
  }

  // Runs of points no more than `maxDays` apart, so a missing week breaks the line.
  function segments(points, maxDays = 8) {
    const out = [];
    points.forEach((p, i) => {
      if (!i || p.t - points[i - 1].t > maxDays * 864e5) out.push([]);
      out[out.length - 1].push(p);
    });
    return out;
  }

  const SUBTYPES = [["h1n1", "A(H1N1)pdm09"], ["h3n2", "A(H3N2)"], ["aunk", "A, not subtyped"], ["b", "B"]];

  function subtypeRows(data) {
    return [["France", data.france.swabs], ["Switzerland", data.switzerland.swabs]].map(([country, swabs]) => {
      const from = seasonFrom(swabs);
      const sum = Object.fromEntries(SUBTYPES.map(([k]) => [k, 0]));
      swabs.filter((r) => r.week >= from).forEach((r) => SUBTYPES.forEach(([k]) => { sum[k] += r[k] || 0; }));
      const total = SUBTYPES.reduce((n, [k]) => n + sum[k], 0);
      const pct = (k) => (total ? (sum[k] / total) * 100 : 0).toFixed(1);
      return {
        country, total, from,
        segs: SUBTYPES.filter(([k]) => sum[k] > 0).map(([k, name]) => ({ key: k, name, n: sum[k], share: Number(pct(k)) })),
        counts: SUBTYPES.map(([k, name]) => name + ": " + int(sum[k]) + " (" + pct(k) + "%)").join(" · "),
      };
    });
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
    const offSeason = seasonIndex(fr.week) === null && seasonIndex(ch.week) === null;
    doc.getElementById("ft-headline").textContent = headline(fr.pct, ch.pct, offSeason);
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
    const start = cur ? cur.start : (all.length ? all[all.length - 1].start : 0);
    const weekOf = (i) => seasonWeek(start, i);

    const svg = s(doc, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": (country === "france" ? "France" : "Switzerland") + ": GP visits for flu-like illness per 100,000 by week of season, " +
        (cur ? cur.label : "") + " against the ten seasons before" });
    for (let v = 0; v <= yMax; v += step) {
      svg.append(s(doc, "line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v ? "#eef1f5" : "#dde3ea" }));
      svg.append(s(doc, "text", { x: L - 8, y: Y(v), dy: "0.32em", "text-anchor": "end" }, int(v)));
    }
    [...Array(xMax + 1).keys()].filter((i) => [40, 44, 48, 52, 4, 8, 12, 16, 20].includes(weekOf(i))).forEach((i) => svg.append(s(doc, "text", { class: "ft-week", x: X(i), y: H - B + 20, "text-anchor": "middle" }, "W" + weekOf(i))));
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

  const BLUES = ["#dbe8f8", "#a9c8ef", "#6fa2e3", "#2a78d6", "#1a56a3"];
  const ORANGES = ["#fde4d6", "#f8bd9a", "#f2915e", "#e0652c", "#a8431a"];
  const OVERSEAS = [["01", "Guadeloupe"], ["02", "Martinique"], ["03", "Guyane"], ["04", "Réunion"], ["06", "Mayotte"]];
  const SMALL_CANTONS = ["BS", "AI", "AR", "NW", "OW", "ZG"];
  const MEASURES = {
    er: { digits: 2, title: "flu share of emergency visits" },
    sos: { digits: 1, title: "flu share of SOS Médecins house calls" },
  };

  // Map areas: a path per place, focusable, telling #ft-map-info about itself. One highlight path,
  // returned for the caller to draw last, outlines the place in use, so shapes never move and
  // focus is never lost. A finger lifting off a place keeps it selected until the next tap.
  function areas(doc, group, shapes, info) {
    const hl = s(doc, "path", { class: "ft-hl", d: "M0,0", fill: "none", stroke: "#16202b", "stroke-width": 2,
      "stroke-linejoin": "round", "pointer-events": "none", visibility: "hidden" });
    shapes.forEach((sh) => {
      const p = s(doc, "path", { d: sh.d, class: "ft-area", fill: sh.fill, tabindex: "0", "aria-label": sh.text });
      const on = () => { hl.setAttribute("d", sh.d); hl.setAttribute("visibility", "visible"); info(sh.text); };
      const off = () => { hl.setAttribute("visibility", "hidden"); info(null); };
      p.addEventListener("pointerenter", on); p.addEventListener("focus", on);
      p.addEventListener("pointerleave", (ev) => { if (ev.pointerType !== "touch") off(); });
      p.addEventListener("blur", off);
      group.appendChild(p);
    });
    return hl;
  }

  function scale(doc, id, breaks, ramp, unit) {
    doc.getElementById(id).replaceChildren(...legendLabels(breaks, unit).map((label, i) => {
      const step = h(doc, "span", {}, label);
      step.style.setProperty("--step", ramp[i]);
      return step;
    }));
  }

  function bars(doc, id, rows, key, color, fmt, info, infoText) {
    const max = rows.length ? rows[0][key] : 1;
    doc.getElementById(id).replaceChildren(...rows.map((r) => {
      const li = h(doc, "li", { tabindex: "0" });
      const bar = h(doc, "span", { class: "ft-bar" });
      bar.style.width = (r[key] / max) * 100 + "%";
      bar.style.background = color;
      const track = h(doc, "span", { class: "ft-bar-track" });
      track.append(bar);
      li.append(h(doc, "span", { class: "ft-bar-name" }, r.name), track, h(doc, "span", { class: "ft-bar-value" }, fmt(r[key])));
      const on = () => { li.classList.add("is-active"); info(infoText(r)); };
      const off = () => { li.classList.remove("is-active"); info(null); };
      li.addEventListener("pointerenter", on); li.addEventListener("focus", on);
      li.addEventListener("pointerleave", off); li.addEventListener("blur", off);
      return li;
    }));
  }

  function renderMap(doc, data, map) {
    const infoEl = doc.getElementById("ft-map-info");
    const idle = infoEl.textContent;
    const info = (text) => { infoEl.textContent = text || idle; infoEl.classList.toggle("is-active", !!text); };
    const regions = data.france.regions, cantons = data.switzerland.lab.cantons;
    const weeksLabel = weeksText(cantons.weeks);

    // Switzerland: drawn once.
    const chBreaks = classBreaks(cantons.rows.map((c) => c.per100k));
    const byId = new Map(cantons.rows.map((c) => [c.id, c]));
    const chSvg = s(doc, "svg", { viewBox: `0 0 ${map.inset.width} ${map.inset.height}`, role: "img",
      "aria-label": "Swiss cantons shaded by lab-confirmed flu cases per 100,000, " + weeksLabel });
    const chAreas = s(doc, "g");
    chSvg.append(chAreas);
    const chHl = areas(doc, chAreas, map.inset.cantons.filter((c) => byId.has(c.id)).map((c) => {
      const k = byId.get(c.id);
      return { d: c.d, fill: ORANGES[classOf(k.per100k, chBreaks)], text: placeInfo("ch", k, cantons.weeks) };
    }), info);
    map.inset.lakes.forEach((d) => chSvg.append(s(doc, "path", { d, class: "ft-lake" })));
    map.inset.cantons.forEach((c) => {
      const k = byId.get(c.id);
      if (!k || SMALL_CANTONS.includes(k.abbr)) return;
      chSvg.append(s(doc, "text", { class: "ft-abbr", x: c.c[0], y: c.c[1], dy: "0.32em", "text-anchor": "middle",
        fill: classOf(k.per100k, chBreaks) >= 4 ? "#ffffff" : "#16202b" }, k.abbr));
    });
    chSvg.append(chHl);
    doc.getElementById("ft-map-ch").replaceChildren(chSvg);
    scale(doc, "ft-legend-ch", chBreaks, ORANGES, "");
    doc.getElementById("ft-legend-ch-title").textContent = "lab-confirmed cases per 100,000, " + weeksLabel;
    doc.getElementById("ft-top-ch-sub").textContent = "Lab-confirmed cases per 100,000, " + weeksLabel;
    bars(doc, "ft-top-ch", ranked(cantons.rows, "per100k", 6), "per100k", COLORS.switzerland, (v) => v.toFixed(1), info,
      (r) => placeInfo("ch", r, cantons.weeks));

    // France: redrawn when the measure changes.
    const drawFrance = (measure) => {
      const m = MEASURES[measure];
      const byCode = new Map(regions.rows.map((r) => [r.code, r]));
      const values = regions.rows.map((r) => r[measure]).filter((v) => v != null);
      const breaks = classBreaks(values);
      const fill = (v) => (v == null ? "#eef1f5" : BLUES[classOf(v, breaks)]);
      const ink = (v) => (v != null && classOf(v, breaks) >= 3 ? "#ffffff" : "#16202b");
      const fmt = (v) => (v == null ? "no data" : v.toFixed(m.digits) + "%");
      const title = m.title + ", " + weeksText([regions.week]);

      const svg = s(doc, "svg", { viewBox: `0 0 ${map.main.width} ${map.main.height}`, role: "img",
        "aria-label": "French regions shaded by " + title + ", with Switzerland's outline" });
      const g = s(doc, "g");
      svg.append(g);
      const frHl = areas(doc, g, map.main.fr.filter((f) => byCode.has(f.code)).map((f) => {
        const r = byCode.get(f.code);
        return { d: f.d, fill: fill(r[measure]), text: placeInfo("fr", r) };
      }), info);
      svg.append(s(doc, "path", { d: map.main.ch, class: "ft-ch-outline" }));
      const [x0, y0, x1, y1] = map.main.chBox;
      svg.append(s(doc, "text", { class: "ft-callout", x: (x0 + x1) / 2, y: (y0 + y1) / 2, dy: "0.32em", "text-anchor": "middle" }, "CH, enlarged →"));
      map.main.fr.forEach((f) => {
        const r = byCode.get(f.code);
        if (!r) return;
        svg.append(s(doc, "text", { x: f.c[0], y: f.c[1], dy: "0.32em", "text-anchor": "middle", fill: ink(r[measure]) }, fmt(r[measure])));
      });
      svg.append(frHl);
      doc.getElementById("ft-map-fr").replaceChildren(svg);

      doc.getElementById("ft-overseas").replaceChildren(...OVERSEAS.filter(([code]) => byCode.has(code)).map(([code]) => {
        const r = byCode.get(code);
        const tile = h(doc, "div", { class: "ft-tile", tabindex: "0" });
        tile.style.background = fill(r[measure]);
        tile.style.color = ink(r[measure]);
        tile.append(h(doc, "strong", {}, r.name), h(doc, "span", {}, fmt(r[measure])));
        const on = () => info(placeInfo("fr", r));
        tile.addEventListener("pointerenter", on); tile.addEventListener("focus", on);
        tile.addEventListener("pointerleave", () => info(null)); tile.addEventListener("blur", () => info(null));
        return tile;
      }));
      scale(doc, "ft-legend-fr", breaks, BLUES, "%");
      doc.getElementById("ft-legend-fr-title").textContent = title;
      doc.getElementById("ft-top-fr-sub").textContent = title.charAt(0).toUpperCase() + title.slice(1);
      bars(doc, "ft-top-fr", ranked(regions.rows, measure, 6), measure, COLORS.france, fmt, info, (r) => placeInfo("fr", r));
    };

    const buttons = [...doc.querySelectorAll("#ft-map-toggle button")];
    const pick = (btn) => {
      buttons.forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
      drawFrance(btn.dataset.measure);
    };
    buttons.forEach((b) => b.addEventListener("click", () => pick(b)));
    pick(buttons.find((b) => b.getAttribute("aria-pressed") === "true") || buttons[0]);
  }

  const SUBTYPE_COLORS = { h1n1: "#6250d6", h3n2: "#eda100", aunk: "#c5ccd4", b: "#1baf7a" };

  function renderPositivity(doc, data) {
    const box = doc.getElementById("ft-positivity");
    const latest = [data.france.swabs, data.switzerland.swabs].map((sw) => (sw.length ? sw[sw.length - 1].week : "0000-W01")).sort().pop();
    const from = seasonStart(latest) - 1 + "-W40";
    const series = [["france", "France", data.france.swabs], ["switzerland", "Switzerland", data.switzerland.swabs]]
      .map(([key, name, sw]) => ({ key, name, pts: positivitySeries(sw, from) })).filter((x) => x.pts.length);
    if (!series.length) { box.replaceChildren(h(doc, "p", { class: "ft-note" }, "No swab results for these weeks.")); return; }
    const W = 720, H = 260, L = 44, R = 70, T = 12, B = 30;
    const all = series.flatMap((x) => x.pts);
    const t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t));
    const yMax = Math.max(10, Math.ceil(Math.max(...all.map((p) => p.pct)) / 10) * 10);
    const yStep = yMax > 40 ? 20 : 10;
    const X = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - v / yMax) * (H - T - B);

    const svg = s(doc, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": "Weekly share of sentinel swabs positive for flu in France and Switzerland since week 40 of " + from.slice(0, 4) });
    for (let v = 0; v <= yMax; v += yStep) {
      svg.append(s(doc, "line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v ? "#eef1f5" : "#dde3ea" }));
      svg.append(s(doc, "text", { x: L - 8, y: Y(v), dy: "0.32em", "text-anchor": "end" }, v + "%"));
    }
    const first = new Date(t0);
    for (let y = first.getUTCFullYear(), m = first.getUTCMonth() + 1; Date.UTC(y, m, 1) <= t1; m++) {
      if (m > 11) { m = 0; y++; }
      if (m % 3 !== 0) continue;
      const t = Date.UTC(y, m, 1);
      if (t < t0 || t > t1) continue;
      svg.append(s(doc, "text", { class: "ft-week", x: X(t), y: H - B + 18, "text-anchor": "middle" }, m === 0 ? "Jan " + y : MONTHS[m]));
    }
    const rule = s(doc, "line", { y1: T, y2: H - B, stroke: "#8b96a3", "stroke-dasharray": "3 3", visibility: "hidden" });
    svg.append(rule);
    series.forEach((x) => segments(x.pts).forEach((run) => {
      svg.append(s(doc, "path", { d: path(run.map((p) => [X(p.t), Y(p.pct)])), fill: "none", stroke: COLORS[x.key], "stroke-width": 2.25, "stroke-linejoin": "round" }));
    }));
    const ends = series.map((x) => ({ x, p: x.pts[x.pts.length - 1] })).map((e) => ({ ...e, ly: Y(e.p.pct) }));
    if (ends.length === 2 && Math.abs(ends[0].ly - ends[1].ly) < 16) {
      const mid = (ends[0].ly + ends[1].ly) / 2, up = ends[0].ly <= ends[1].ly ? 0 : 1;
      ends[up].ly = mid - 8; ends[1 - up].ly = mid + 8;
    }
    ends.forEach((e) => {
      svg.append(s(doc, "circle", { cx: X(e.p.t), cy: Y(e.p.pct), r: 4.5, fill: COLORS[e.x.key], stroke: "#ffffff", "stroke-width": 2 }));
      svg.append(s(doc, "text", { class: "ft-end", x: X(e.p.t) + 9, y: e.ly, dy: "0.32em" }, e.p.pct.toFixed(1) + "%"));
    });
    const dots = s(doc, "g");
    svg.append(dots);
    const hit = s(doc, "rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" });
    svg.append(hit);
    box.replaceChildren(svg);
    const tip = tooltip(doc, box);
    const weeks = [...new Set(all.map((p) => p.week))].sort();
    hit.addEventListener("pointermove", (ev) => {
      const r = svg.getBoundingClientRect();
      const t = t0 + ((((ev.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (t1 - t0);
      const wk = weeks.reduce((a, b) => (Math.abs(isoMonday(b) - t) < Math.abs(isoMonday(a) - t) ? b : a));
      const tw = isoMonday(wk);
      const hits = series.map((x) => ({ x, p: x.pts.find((p) => p.week === wk) })).filter((e) => e.p);
      rule.setAttribute("x1", X(tw)); rule.setAttribute("x2", X(tw)); rule.setAttribute("visibility", "visible");
      dots.replaceChildren(...hits.map((e) => s(doc, "circle", { cx: X(tw), cy: Y(e.p.pct), r: 4, fill: COLORS[e.x.key], stroke: "#ffffff", "stroke-width": 2 })));
      tip.show(["Week " + weekNo(wk) + ", " + weekParts(wk)[0],
        ...series.map((x) => { const p = x.pts.find((q) => q.week === wk); return x.name + ": " + (p ? p.pct.toFixed(1) + "% of " + int(p.n) + " swabs" : "no result"); })],
        X(tw) / W, X(tw) > W * 0.6);
    });
    hit.addEventListener("pointerleave", () => { tip.hide(); rule.setAttribute("visibility", "hidden"); dots.replaceChildren(); });
  }

  function renderSubtypes(doc, data) {
    doc.getElementById("ft-subtypes").replaceChildren(...subtypeRows(data).map((row) => {
      const wrap = h(doc, "div", { class: "ft-sub-row" });
      const head = h(doc, "div", { class: "ft-sub-head" });
      const name = h(doc, "strong");
      name.append(h(doc, "span", { class: "ft-swatch " + (row.country === "France" ? "ft-swatch-fr" : "ft-swatch-ch") }), doc.createTextNode(row.country));
      head.append(name, h(doc, "span", { class: "ft-sub-total" }, int(row.total) + " positive swabs since week 40 of " + row.from.slice(0, 4)));
      wrap.append(head);
      if (!row.total) {
        wrap.append(h(doc, "p", { class: "ft-note" }, "No positive swabs yet this season."));
        return wrap;
      }
      const stack = h(doc, "div", { class: "ft-stack", role: "img",
        "aria-label": row.country + ": " + row.segs.map((g) => g.name + " " + g.share + "%").join(", ") });
      row.segs.forEach((g) => {
        const seg = h(doc, "span", { class: "ft-seg", title: g.name + ": " + int(g.n) + " swabs, " + g.share.toFixed(1) + "%" });
        seg.style.flex = g.n + " 1 0px";
        seg.style.background = SUBTYPE_COLORS[g.key];
        stack.append(seg);
      });
      wrap.append(stack, h(doc, "p", { class: "ft-sub-counts" }, row.counts));
      return wrap;
    }));
  }

  function renderLabs(doc, data) {
    renderPositivity(doc, data);
    renderSubtypes(doc, data);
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
    weekParts, weeksIn, seasonStart, seasonLabel, seasonIndex, seasons, seasonWeek, change, direction, headline,
    dominant, summary, classBreaks, classOf, weekNo, SUBTYPE_NAMES, changeChip, cardRows, asOf, start,
    legendLabels, ranked, weeksText, placeInfo, isoMonday, positivitySeries, segments, subtypeRows,
  };
})();

if (typeof document !== "undefined" && FluTracker.start) {
  document.addEventListener("DOMContentLoaded", () => FluTracker.start(document));
}
