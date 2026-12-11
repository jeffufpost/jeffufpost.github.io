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

if (failures) { console.log(`${failures} FAILED`); Deno.exit(1); }
console.log("ALL PASS");
