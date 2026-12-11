"""Download the open flu surveillance data for France and Switzerland and write the flu tracker's JSON.

Run from the repo root:  python scripts/flu/update_data.py [--out PATH]
Standard library only. Exits 1 and leaves the old file alone when any source fails.
"""
import argparse
import csv
import io
import json
import os
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone

ODISSE = "https://odisse.santepubliquefrance.fr/api/explore/v2.1/catalog/datasets/{}/exports/csv?delimiter=,"
FOPH = "https://idd.bag.admin.ch/api/v1/export/latest/{}/csv"
SOURCES = {
    "fr_gp": "https://www.sentiweb.fr/api/v1/datasets/rest/incidence?indicator=3&geo=PAY&span=all",
    "fr_er": ODISSE.format("grippe-passages-aux-urgences-et-actes-sos-medecins-france"),
    "fr_er_reg": ODISSE.format("grippe-passages-urgences-et-actes-sos-medecin_reg"),
    "fr_viro": ODISSE.format("ira-virologie-rusmg"),
    "ch_gp": FOPH.format("INFLUENZA_sentinella"),
    "ch_lab": FOPH.format("INFLUENZA_oblig"),
    "ch_viro": FOPH.format("RESPVIRUSES_sentinella"),
}
DEFAULT_OUT = "health/flu-tracker/data/flu.json"
STALE_DAYS = 8 * 7

# Swiss cantons in the order of their federal (BFS) numbers: id = position + 1.
CANTONS = ["ZH", "BE", "LU", "UR", "SZ", "OW", "NW", "GL", "ZG", "FR", "SO", "BS", "BL", "SH", "AR",
           "AI", "SG", "GR", "AG", "TG", "TI", "VD", "VS", "NE", "GE", "JU"]
CANTON_NAMES = {
    "ZH": "Zürich", "BE": "Bern", "LU": "Lucerne", "UR": "Uri", "SZ": "Schwyz", "OW": "Obwalden",
    "NW": "Nidwalden", "GL": "Glarus", "ZG": "Zug", "FR": "Fribourg", "SO": "Solothurn", "BS": "Basel-Stadt",
    "BL": "Basel-Landschaft", "SH": "Schaffhausen", "AR": "Appenzell Ausserrhoden", "AI": "Appenzell Innerrhoden",
    "SG": "St. Gallen", "GR": "Graubünden", "AG": "Aargau", "TG": "Thurgau", "TI": "Ticino", "VD": "Vaud",
    "VS": "Valais", "NE": "Neuchâtel", "GE": "Geneva", "JU": "Jura",
}
ALL_AGES = "Tous âges"


def parse_csv(text):
    """Rows of a CSV export as dicts; empty cells and NA become None."""
    rows = list(csv.DictReader(io.StringIO(text.lstrip("﻿"))))
    if not rows:
        raise ValueError("empty CSV")
    return [{k: (None if v in ("", "NA") else v) for k, v in row.items()} for row in rows]


def week_label(value):
    """2026-W49, 2026-S49 or 202649 -> '2026-W49'."""
    m = re.fullmatch(r"(\d{4})(?:-[WS])?(\d{2})", str(value))
    if not m:
        raise ValueError(f"not an ISO week: {value!r}")
    return f"{m.group(1)}-W{m.group(2)}"


def require(rows, columns, source):
    for col in columns:
        if not rows or col not in rows[0]:
            raise ValueError(f"{source}: missing column {col}")


def _by_week(rows):
    return sorted(rows, key=lambda r: r["week"])


def fr_gp(doc):
    """Réseau Sentinelles flu-like illness per 100,000 with its 95% interval."""
    data = doc.get("data") if isinstance(doc, dict) else None
    if not data:
        raise ValueError("fr_gp: no data")
    require(data, ["week", "inc100", "inc100_low", "inc100_up"], "fr_gp")
    return _by_week([{"week": week_label(r["week"]), "rate": r["inc100"], "low": r["inc100_low"], "up": r["inc100_up"]}
                     for r in data if r["inc100"] is not None])


def fr_er(rows):
    """Flu share of emergency visits and SOS Médecins calls, all ages, in percent."""
    require(rows, ["semaine", "sursaud_cl_age_gene", "taux_passages_grippe_sau", "taux_actes_grippe_sos"], "fr_er")
    out = []
    for r in rows:
        if r["sursaud_cl_age_gene"] != ALL_AGES or r["taux_passages_grippe_sau"] is None:
            continue
        sos = r["taux_actes_grippe_sos"]
        out.append({"week": week_label(r["semaine"]),
                    "er": round(float(r["taux_passages_grippe_sau"]) / 1000, 2),
                    "sos": None if sos is None else round(float(sos) / 1000, 1)})
    return _by_week(out)


def fr_regions(rows):
    """The same shares by region for the latest week."""
    require(rows, ["semaine", "reglib", "sursaud_cl_age_gene", "taux_passages_grippe_sau",
                   "taux_actes_grippe_sos", "region"], "fr_er_reg")
    rows = [r for r in rows if r["sursaud_cl_age_gene"] == ALL_AGES and r["taux_passages_grippe_sau"] is not None]
    if not rows:
        raise ValueError("fr_er_reg: no all-ages rows")
    latest = max(week_label(r["semaine"]) for r in rows)
    out = []
    for r in rows:
        if week_label(r["semaine"]) != latest:
            continue
        sos = r["taux_actes_grippe_sos"]
        out.append({"code": r["region"], "name": r["reglib"],
                    "er": round(float(r["taux_passages_grippe_sau"]) / 1000, 2),
                    "sos": None if sos is None else round(float(sos) / 1000, 1)})
    return {"week": latest, "rows": out}


def _swab_week(week):
    return {"week": week, "pct": None, "n": None, "h1n1": 0, "h3n2": 0, "aunk": 0, "b": 0}


def fr_swabs(rows):
    """Réseau Sentinelles swab results (national rows): positivity, tests and subtype counts."""
    require(rows, ["theme", "indicateur", "reg", "date_lib", "valeur"], "fr_viro")
    counts = {"Influenza A(H1N1)": "h1n1", "Influenza A(H3N2)": "h3n2", "Influenza A non sous-typés": "aunk",
              "Influenza B": "b", "Total tests Grippe": "n"}
    weeks = {}
    for r in rows:
        if r["reg"] != "99" or r["valeur"] is None:
            continue
        week = week_label(r["date_lib"])
        if r["theme"] == "Influenza" and r["indicateur"] == "Pourcentage":
            weeks.setdefault(week, _swab_week(week))["pct"] = round(float(r["valeur"]), 1)
        elif r["theme"] in counts and r["indicateur"] == "Nombre":
            weeks.setdefault(week, _swab_week(week))[counts[r["theme"]]] = int(round(float(r["valeur"])))
    return _by_week([w for w in weeks.values() if w["pct"] is not None])


def ch_gp(rows):
    """Sentinella flu-like illness per 100,000 and share of consultations, national, all ages."""
    require(rows, ["temporal", "temporal_type", "georegion", "agegroup", "sex", "incValue", "prctConsultations"], "ch_gp")
    return _by_week([{"week": week_label(r["temporal"]), "rate": round(float(r["incValue"]), 1),
                      "share": None if r["prctConsultations"] is None else round(float(r["prctConsultations"]), 2)}
                     for r in rows
                     if r["temporal_type"] == "week" and r["georegion"] == "CH" and r["agegroup"] == "all"
                     and r["sex"] == "all" and r["incValue"] is not None])


def ch_lab(rows):
    """Lab-confirmed cases: national by week, and by canton over the two latest weeks."""
    require(rows, ["valueCategory", "temporal", "temporal_type", "georegion", "georegion_type", "agegroup",
                   "sex", "type", "value", "pop", "incValue"], "ch_lab")
    rows = [r for r in rows if r["valueCategory"] == "cases" and r["temporal_type"] == "iso_week"
            and r["sex"] == "all" and r["type"] == "all" and r["agegroup"] == "all" and r["value"] is not None]
    national = _by_week([{"week": week_label(r["temporal"]), "cases": int(float(r["value"])),
                          "inc": round(float(r["incValue"]), 2)}
                         for r in rows if r["georegion"] == "CH" and r["incValue"] is not None])
    cantonal = [r for r in rows if r["georegion_type"] == "canton" and r["georegion"] in CANTON_NAMES]
    weeks = sorted({week_label(r["temporal"]) for r in cantonal})[-2:]
    sums = {}
    for r in cantonal:
        if week_label(r["temporal"]) in weeks:
            s = sums.setdefault(r["georegion"], {"cases": 0, "pop": float(r["pop"])})
            s["cases"] += int(float(r["value"]))
    cantons = [{"abbr": abbr, "id": CANTONS.index(abbr) + 1, "name": CANTON_NAMES[abbr], "cases": s["cases"],
                "per100k": round(s["cases"] / s["pop"] * 1e5, 1)}
               for abbr, s in sorted(sums.items(), key=lambda kv: CANTONS.index(kv[0]))]
    return {"national": national, "cantons": {"weeks": weeks, "rows": cantons}}


def ch_swabs(rows):
    """Sentinella swab results: influenza positivity, swabs tested and subtype counts."""
    require(rows, ["valueCategory", "temporal", "temporal_type", "georegion", "pathogen", "type", "subtype",
                   "testResult", "value", "prctPathogen"], "ch_viro")
    counts = {("A", "h1n1"): "h1n1", ("A", "h3n2"): "h3n2", ("A", "unknown"): "aunk", ("B", "all"): "b"}
    weeks = {}
    tested = {}
    for r in rows:
        if r["georegion"] != "CH" or r["temporal_type"] != "week" or r["value"] is None:
            continue
        week = week_label(r["temporal"])
        if r["valueCategory"] == "samples" and r["pathogen"] == "all" and r["testResult"] == "all":
            tested[week] = int(float(r["value"]))
        elif r["valueCategory"] == "detections" and r["pathogen"] == "influenza":
            key = (r["type"], r["subtype"])
            if key == ("all", "all") and r["prctPathogen"] is not None:
                weeks.setdefault(week, _swab_week(week))["pct"] = round(float(r["prctPathogen"]), 1)
            elif key in counts:
                weeks.setdefault(week, _swab_week(week))[counts[key]] = int(float(r["value"]))
    for week, w in weeks.items():
        w["n"] = tested.get(week)
    return _by_week([w for w in weeks.values() if w["pct"] is not None])


def trim(series, seasons):
    """Keep whole seasons: from week 40 of the season `seasons - 1` before the latest one."""
    if not series:
        return []
    year, week = (int(x) for x in series[-1]["week"].split("-W"))
    start = year if week >= 40 else year - 1
    first = f"{start - seasons + 1}-W40"
    return [r for r in series if r["week"] >= first]


def fetch(url):
    # Sentiweb answers 501 to requests without an Accept header.
    req = urllib.request.Request(url, headers={"User-Agent": "jeffreypost.dev flu tracker", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        if resp.status != 200:
            raise ValueError(f"HTTP {resp.status}")
        return resp.read().decode("utf-8")


def today():
    return datetime.now(timezone.utc).date()


def build(raw, now):
    """The tracker's JSON from the raw text of every source; errors name the source."""
    def run(sid, fn):
        try:
            return fn(json.loads(raw[sid]) if sid == "fr_gp" else parse_csv(raw[sid]))
        except (ValueError, KeyError, TypeError) as e:
            msg = str(e)
            raise ValueError(msg if msg.startswith(sid + ":") else f"{sid}: {msg}") from e

    lab = run("ch_lab", ch_lab)
    return {
        "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "france": {"gp": trim(run("fr_gp", fr_gp), 11), "er": trim(run("fr_er", fr_er), 3),
                   "regions": run("fr_er_reg", fr_regions), "swabs": trim(run("fr_viro", fr_swabs), 3)},
        "switzerland": {"gp": trim(run("ch_gp", ch_gp), 11),
                        "lab": {"national": trim(lab["national"], 3), "cantons": lab["cantons"]},
                        "swabs": trim(run("ch_viro", ch_swabs), 3)},
    }


def _week_end(label):
    year, week = (int(x) for x in label.split("-W"))
    return date.fromisocalendar(year, week, 7)


def _summer_pause(label, on):
    """Some series (the French swab results) stop after week 20 and restart in September."""
    year, week = (int(x) for x in label.split("-W"))
    on_year, on_week, _ = on.isocalendar()
    return week <= 20 and year == on_year and 21 <= on_week <= 39


def problems(data, on):
    """One message per series that is empty or whose latest week ended more than 8 weeks before `on`,
    except a series that paused after week 20 while it is still summer."""
    fr, ch = data["france"], data["switzerland"]
    latest = {
        "france.gp": fr["gp"], "france.er": fr["er"], "france.swabs": fr["swabs"],
        "france.regions": [{"week": fr["regions"]["week"]}] if fr["regions"]["rows"] else [],
        "switzerland.gp": ch["gp"], "switzerland.lab": ch["lab"]["national"], "switzerland.swabs": ch["swabs"],
        "switzerland.cantons": [{"week": w} for w in ch["lab"]["cantons"]["weeks"]] if ch["lab"]["cantons"]["rows"] else [],
    }
    out = []
    for name, series in latest.items():
        if not series:
            out.append(f"{name}: no rows")
        elif (on - _week_end(series[-1]["week"])) > timedelta(days=STALE_DAYS) and not _summer_pause(series[-1]["week"], on):
            out.append(f"{name}: latest week {series[-1]['week']} is more than 8 weeks old")
    return out


def _same_data(path, data):
    """True when the file at `path` holds the same data, ignoring when it was generated."""
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        return False
    strip = lambda d: {k: v for k, v in d.items() if k != "generated"}  # noqa: E731
    return strip(old) == strip(data)


def main(argv):
    parser = argparse.ArgumentParser(description="Update the flu tracker data.")
    parser.add_argument("--out", default=DEFAULT_OUT)
    args = parser.parse_args(argv)
    raw, errors = {}, []
    for sid, url in SOURCES.items():
        try:
            raw[sid] = fetch(url)
        except Exception as e:  # noqa: BLE001 - every failure is reported by source
            errors.append(f"{sid}: download failed: {e}")
    if not errors:
        try:
            data = build(raw, datetime.now(timezone.utc))
            errors = problems(data, today())
        except ValueError as e:
            errors = [str(e)]
    if errors:
        print("\n".join(errors))
        return 1
    if _same_data(args.out, data):
        print("no change since the last update")
    else:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        tmp = args.out + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, args.out)
    fr, ch = data["france"], data["switzerland"]
    for name, week in [("fr_gp", fr["gp"][-1]["week"]), ("fr_er", fr["er"][-1]["week"]),
                       ("fr_er_reg", fr["regions"]["week"]), ("fr_viro", fr["swabs"][-1]["week"]),
                       ("ch_gp", ch["gp"][-1]["week"]), ("ch_lab", ch["lab"]["national"][-1]["week"]),
                       ("ch_viro", ch["swabs"][-1]["week"])]:
        print(f"{name}: latest week {week}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
