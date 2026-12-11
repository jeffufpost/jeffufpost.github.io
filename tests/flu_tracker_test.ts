// Run with: quarto run tests/flu_tracker_test.ts
// Loads health/flu-tracker/flu-tracker.js without a document and checks its pure helpers.
const here = new URL(".", import.meta.url);
const src = await Deno.readTextFile(new URL("../health/flu-tracker/flu-tracker.js", here));
// deno-lint-ignore no-explicit-any
const FT = new Function(src + "\nreturn FluTracker;")() as any;

let failures = 0;
function eq(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log(`PASS ${name}`);
  else { console.log(`FAIL ${name}: got ${g}, want ${w}`); failures++; }
}
function has(name: string, text: string, part: string) {
  if (typeof text === "string" && text.includes(part)) console.log(`PASS ${name}`);
  else { console.log(`FAIL ${name}: ${JSON.stringify(text)} lacks ${JSON.stringify(part)}`); failures++; }
}

// ISO weeks of a year: 53 when it starts on a Thursday, or on a Wednesday in a leap year.
function isoWeeks(y: number) {
  const p = (x: number) => (x + Math.floor(x / 4) - Math.floor(x / 100) + Math.floor(x / 400)) % 7;
  return p(y) === 4 || p(y - 1) === 3 ? 53 : 52;
}
function weekly(from: string, to: string, rate = (_i: number) => 100) {
  const out: { week: string; rate: number }[] = [];
  for (let y = 2010; y <= 2030; y++) {
    for (let w = 1; w <= isoWeeks(y); w++) {
      const week = `${y}-W${String(w).padStart(2, "0")}`;
      if (week >= from && week <= to) out.push({ week, rate: rate(out.length) });
    }
  }
  return out;
}

// seasonIndex
eq("week 40 starts a season", FT.seasonIndex("2026-W40"), 0);
eq("week 53 of 2026", FT.seasonIndex("2026-W53"), 13);
eq("week 1 after a 53-week year", FT.seasonIndex("2027-W01"), 14);
eq("week 1 after a 52-week year", FT.seasonIndex("2025-W01"), 13);
eq("summer week is outside the season", FT.seasonIndex("2026-W30"), null);

// seasons
const ss = FT.seasons(weekly("2014-W40", "2026-W49"));
eq("keeps this season and ten before", ss.length, 11);
eq("oldest kept season", ss[0].label, "2016–17");
eq("latest season", { label: ss[10].label, current: ss[10].current, ended: ss[10].ended }, { label: "2026–27", current: true, ended: false });
eq("only one current season", ss.filter((s: { current: boolean }) => s.current).length, 1);
eq("2026–27 points so far", ss[10].pts.length, 10);
const summer = FT.seasons(weekly("2014-W40", "2026-W25"));
eq("off-season: latest season has ended", { label: summer[summer.length - 1].label, ended: summer[summer.length - 1].ended }, { label: "2025–26", ended: true });
eq("53-week season runs to index 33", FT.seasons(weekly("2020-W40", "2021-W20")).pop().pts.pop()[0], 33);

// change, direction, headline
eq("weekly change", FT.change([{ week: "2026-W48", rate: 149 }, { week: "2026-W49", rate: 187 }], "rate"), { week: "2026-W49", value: 187, prev: 149, pct: 26 });
eq("no change from zero", FT.change([{ week: "2026-W48", rate: 0 }, { week: "2026-W49", rate: 4 }], "rate").pct, null);
eq("level within 5%", FT.direction(4), "level");
eq("rising", FT.direction(6), "rising");
eq("falling", FT.direction(-6), "falling");
eq("headline both rising", FT.headline(26, 16), "Flu is rising in France and Switzerland");
eq("headline mixed", FT.headline(26, -12), "Flu is rising in France and falling in Switzerland");
eq("headline both level", FT.headline(3, -2), "Flu is level in France and Switzerland");

// dominant subtype and summary
const swabs = (h1n1: number, h3n2: number, aunk: number, b: number) => [
  { week: "2026-W39", pct: 1, n: 50, h1n1: 0, h3n2: 0, aunk: 0, b: 90 },
  { week: "2026-W49", pct: 20, n: 100, h1n1, h3n2, aunk, b },
];
eq("dominant counts only this season", FT.dominant(swabs(158, 19, 8, 6), "2026-W40"), { key: "h1n1", share: 0.827, total: 191 });
eq("no dominant subtype under half", FT.dominant(swabs(4, 3, 2, 1), "2026-W40"), null);
const data = (frWeek: string) => ({
  france: { gp: [{ week: "2026-W48", rate: 149 }, { week: frWeek, rate: 187 }], swabs: swabs(158, 19, 8, 6) },
  switzerland: { gp: [{ week: "2026-W48", rate: 61.3 }, { week: "2026-W49", rate: 71.0 }], swabs: swabs(38, 1, 14, 8) },
});
eq("summary", FT.summary(data("2026-W49")), "In week 49, French GPs saw 187 visits for flu-like illness per 100,000 people, up 26% on the week before. Swiss GPs saw 71 in week 49, up 16%. A(H1N1) makes up most positive swabs in both countries.");
has("summary names France's own week", FT.summary(data("2026-W50")), "In week 50, French GPs");
has("summary names Switzerland's own week", FT.summary(data("2026-W50")), "Swiss GPs saw 71 in week 49");

// map classes
eq("breaks for emergency shares", FT.classBreaks([0.1, 2.8]), [0.6, 1.2, 1.8, 2.4]);
eq("breaks for canton rates", FT.classBreaks([0, 12.8]), [3, 6, 9, 12]);
eq("breaks for a peak week", FT.classBreaks([1.2, 9.4]), [2, 4, 6, 8]);
eq("top class", FT.classOf(2.8, [0.6, 1.2, 1.8, 2.4]), 4);
eq("bottom class", FT.classOf(0.1, [0.6, 1.2, 1.8, 2.4]), 0);

// change chips, cards and the as-of line
eq("relative change chip", FT.changeChip(187, 149, "pct"), { text: "+26%", cls: "is-up" });
eq("points change chip", FT.changeChip(1.34, 0.82, "pts", 2), { text: "+0.52 pts", cls: "is-up" });
eq("falling points chip", FT.changeChip(16.5, 20.7, "pts", 1), { text: "-4.2 pts", cls: "is-down" });
eq("no chip from zero", FT.changeChip(4, 0, "pct"), { text: "", cls: "" });
const full = {
  generated: "2026-12-11T05:23:00Z",
  france: {
    gp: [{ week: "2026-W48", rate: 149, low: 136, up: 162 }, { week: "2026-W49", rate: 187, low: 171, up: 203 }],
    er: [{ week: "2026-W48", er: 0.82, sos: 7.5 }, { week: "2026-W49", er: 1.34, sos: 9.7 }],
    swabs: [{ week: "2026-W48", pct: 14.6, n: 281, h1n1: 20, h3n2: 2, aunk: 1, b: 0 }, { week: "2026-W49", pct: 16.8, n: 214, h1n1: 28, h3n2: 2, aunk: 6, b: 0 }],
  },
  switzerland: {
    gp: [{ week: "2026-W48", rate: 61.3, share: 1.02 }, { week: "2026-W49", rate: 71.0, share: 1.16 }],
    lab: { national: [{ week: "2026-W48", cases: 228, inc: 2.5 }, { week: "2026-W49", cases: 342, inc: 3.75 }] },
    swabs: [{ week: "2026-W48", pct: 16.5, n: 91, h1n1: 9, h3n2: 0, aunk: 4, b: 2 }, { week: "2026-W49", pct: 20.7, n: 58, h1n1: 0, h3n2: 0, aunk: 10, b: 2 }],
  },
};
const cards = FT.cardRows(full);
eq("France GP card", cards.france[0], { label: "GP visits for flu-like illness", value: "187", unit: "per 100,000", chip: { text: "+26%", cls: "is-up" }, foot: "Réseau Sentinelles · week 49 · 95% interval 171 to 203" });
eq("France emergency card", cards.france[1], { label: "Emergency department visits for flu", value: "1.34%", unit: "of all visits", chip: { text: "+0.52 pts", cls: "is-up" }, foot: "SOS Médecins house calls for flu: 9.7% · week 49" });
eq("Swiss lab card", cards.switzerland[1], { label: "Lab-confirmed flu cases", value: "342", unit: "cases, 3.75 per 100,000", chip: { text: "+50%", cls: "is-up" }, foot: "Mandatory reporting to the FOPH · week 49 · late reports still arrive" });
eq("Swiss swab card", cards.switzerland[2].unit, "of 58 swabs");
eq("as-of line", FT.asOf(full), "France: week 49 · Switzerland: week 49 · updated 11 Dec 2026");

// map helpers
eq("legend labels with a unit", FT.legendLabels([0.6, 1.2, 1.8, 2.4], "%"), ["under 0.6%", "0.6 to 1.2", "1.2 to 1.8", "1.8 to 2.4", "2.4%+"]);
eq("legend labels without a unit", FT.legendLabels([3, 6, 9, 12], ""), ["under 3", "3 to 6", "6 to 9", "9 to 12", "12+"]);
const regionRows = [
  { code: "11", name: "Île-de-France", er: 2.8, sos: 13.0 },
  { code: "04", name: "Réunion", er: 0.83, sos: null },
  { code: "44", name: "Grand Est", er: 1.42, sos: 10.0 },
];
eq("ranking skips missing values", FT.ranked(regionRows, "sos", 6).map((r: { code: string }) => r.code), ["11", "44"]);
eq("ranking keeps the top n", FT.ranked(regionRows, "er", 2).map((r: { code: string }) => r.code), ["11", "44"]);
eq("region info", FT.placeInfo("fr", regionRows[0]), "Île-de-France · 2.80% of emergency visits · SOS Médecins 13.0%");
eq("region info without SOS Médecins", FT.placeInfo("fr", regionRows[1]), "Réunion · 0.83% of emergency visits · SOS Médecins: no data");
eq("canton info", FT.placeInfo("ch", { abbr: "TI", name: "Ticino", cases: 46, per100k: 12.8 }, ["2026-W48", "2026-W49"]), "Ticino · 46 cases in weeks 48 and 49 · 12.8 per 100,000");
eq("weeks wording", FT.weeksText(["2026-W49"]), "week 49");

// labs
eq("Monday of an ISO week", new Date(FT.isoMonday("2026-W49")).toISOString().slice(0, 10), "2026-11-30");
eq("Monday of week 1 in late December", new Date(FT.isoMonday("2026-W01")).toISOString().slice(0, 10), "2025-12-29");
const pos = FT.positivitySeries([
  { week: "2025-W30", pct: 5, n: 40 }, { week: "2025-W40", pct: 2, n: 30 }, { week: "2025-W41", pct: 50, n: 4 }, { week: "2026-W49", pct: 20.7, n: 58 },
], "2025-W40");
eq("positivity keeps weeks from the start with 10+ swabs", pos.map((p: { week: string }) => p.week), ["2025-W40", "2026-W49"]);
const runs = FT.segments([{ t: FT.isoMonday("2026-W40") }, { t: FT.isoMonday("2026-W41") }, { t: FT.isoMonday("2026-W44") }]);
eq("a gap of more than a week splits the line", runs.map((r: unknown[]) => r.length), [2, 1]);
const subs = FT.subtypeRows(full);
eq("subtype counts text", subs[0].counts, "A(H1N1)pdm09: 48 (81.4%) · A(H3N2): 4 (6.8%) · A, not subtyped: 7 (11.9%) · B: 0 (0.0%)");
eq("subtype segments skip zero counts", subs[0].segs.map((g: { key: string }) => g.key), ["h1n1", "h3n2", "aunk"]);
eq("subtype totals", subs.map((r: { country: string; total: number }) => [r.country, r.total]), [["France", 59], ["Switzerland", 27]]);

// review fixes
eq("week 53 in a 53-week season", FT.seasonWeek(2026, 13), 53);
eq("week 1 after week 53", FT.seasonWeek(2026, 14), 1);
eq("week 1 after week 52", FT.seasonWeek(2025, 13), 1);
eq("week 40", FT.seasonWeek(2025, 0), 40);
eq("off-season headline", FT.headline(18, 5, true), "It's between flu seasons in France and Switzerland");
const noCount = JSON.parse(JSON.stringify(full));
noCount.switzerland.swabs[1].n = null;
eq("missing swab count is not shown as zero", FT.cardRows(noCount).switzerland[2].unit, "swab count not published");

if (failures) { console.log(`${failures} FAILED`); Deno.exit(1); }
console.log("ALL PASS");
