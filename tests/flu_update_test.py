# Run with: python -m unittest tests/flu_update_test.py -v   (from the repo root)
# Checks the flu tracker data updater on small slices shaped like the real exports.
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts", "flu"))
import update_data as u  # noqa: E402

FR_ER = """﻿date_complet,semaine,sursaud_cl_age_gene,taux_passages_grippe_sau,taux_hospit_grippe_sau,taux_actes_grippe_sos
2026-11-23,2026-S48,Tous âges,819.65246096,651.07713059,7543.582573
2026-11-30,2026-S49,00-04 ans,3157.584931,2299.0492653,5580.5355715
2026-11-30,2026-S49,Tous âges,1338.8510224,1137.3623533,9656.2647891
"""

FR_REG = """date_complet,semaine,reglib,sursaud_cl_age_gene,taux_passages_grippe_sau,taux_hospit_grippe_sau,taux_actes_grippe_sos,region
2026-11-23,2026-S48,Île-de-France,Tous âges,2100.5,1500.1,11000.2,11
2026-11-30,2026-S49,Île-de-France,Tous âges,2803.4504005,2000.0,13033.210332,11
2026-11-30,2026-S49,Réunion,Tous âges,827.30093071,600.0,,04
2026-11-30,2026-S49,Grand Est,15-64 ans,913.64574123,839.32853717,12021.160161,44
"""

FR_VIRO = """sous_chapitre,theme,indicateur,type,reg,date_lib,valeur,unite,categorie,date
virologie,Influenza A(H1N1),Nombre,Effectif,99,2026-S49,158.0,Nombre,Tous âges,2026-11-30
virologie,Influenza A(H3N2),Nombre,Effectif,99,2026-S49,19.0,Nombre,Tous âges,2026-11-30
virologie,Influenza A non sous-typés,Nombre,Effectif,99,2026-S49,8.0,Nombre,Tous âges,2026-11-30
virologie,Influenza B,Nombre,Effectif,99,2026-S49,6.0,Nombre,Tous âges,2026-11-30
virologie,Influenza,Pourcentage,Taux,99,2026-S49,16.8224299065421,%,Tous âges,2026-11-30
virologie,Total tests Grippe,Nombre,Effectif,99,2026-S49,214.0,Nombre,Tous âges,2026-11-30
virologie,Influenza B,Nombre,Effectif,84,2026-S49,99.0,Nombre,Tous âges,2026-11-30
"""

CH_GP = """valueCategory,temporal,temporal_type,georegion,georegion_type,agegroup,agegroup_type,sex,value,popExtrapolation,totalConsultationsExtrapolation,incValue,prctConsultations,trend,prct,deltaValue,deltaIncValue,incValuePrctChange,valueMean5y,dataComplete
consultations,2026-W48,week,CH,country,all,agegroup_ili_ari,all,5600.1,191576.4,11746,61.3,1.02,rising,100,NA,NA,NA,NA,TRUE
consultations,2026-W49,week,CH,country,all,agegroup_ili_ari,all,6479.3,191576.4,11746,70.99,1.16,rising,100,NA,NA,NA,NA,TRUE
consultations,2026-W49,week,region_1,sentinella_region,all,agegroup_ili_ari,all,900,1,1,80.0,1.3,NA,13,NA,NA,NA,NA,TRUE
consultations,2026-W49,week,CH,country,0 - 4,agegroup_ili_ari,all,1,1,1,178.0,1.0,NA,1,NA,NA,NA,NA,TRUE
consultations,2026,year,CH,country,all,agegroup_ili_ari,all,1,1,1,3611.41,1.2,NA,1,NA,NA,NA,NA,TRUE
"""

CH_LAB = """valueCategory,temporal,temporal_type,georegion,georegion_type,agegroup,agegroup_type,sex,type,value,pop,incValue,prct,inc14d,trend,deltaValue,deltaIncValue,incValuePrctChange,valueMean5y,dataComplete
cases,2026-W47,iso_week,GE,canton,all,agegroup_ili_ari,all,all,12,536000,2.24,1,NA,NA,NA,NA,NA,NA,TRUE
cases,2026-W48,iso_week,GE,canton,all,agegroup_ili_ari,all,all,30,536000,5.6,1,NA,NA,NA,NA,NA,NA,TRUE
cases,2026-W49,iso_week,GE,canton,all,agegroup_ili_ari,all,all,29,536000,5.41,1,NA,NA,NA,NA,NA,NA,TRUE
cases,2026-W49,iso_week,unknown,canton,all,agegroup_ili_ari,all,all,3,NA,NA,1,NA,NA,NA,NA,NA,NA,TRUE
cases,2026-W48,iso_week,CH,country,all,agegroup_ili_ari,all,all,228,9127125,2.5,100,NA,rising,NA,NA,NA,NA,TRUE
cases,2026-W49,iso_week,CH,country,all,agegroup_ili_ari,all,all,342,9127125,3.75,99.4,NA,rising,NA,NA,NA,NA,TRUE
cases,2026-W49,iso_week,CHFL,CHFL,all,agegroup_ili_ari,all,A,300,9164254,3.27,99,NA,NA,NA,NA,NA,NA,TRUE
"""

CH_VIRO = """valueCategory,temporal,temporal_type,georegion,georegion_type,pathogen,type,subtype,testResult,testResult_type,value,prctPathogenType,prctPathogenSubtype,prctTypeSubtype,prctPathogen,lowerCiPathogen,upperCiPathogen,prctPathogenMean3w,prctSamples,dataComplete,defaultView
samples,2026-W49,week,CH,country,all,all,all,all,pcr,58,NA,NA,NA,NA,NA,NA,NA,100,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,all,all,positive,pcr,12,NA,NA,NA,20.6896551724138,12.2,32.7,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,A,all,positive,pcr,53,NA,NA,NA,NA,NA,NA,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,A,h1n1,positive,pcr,38,NA,NA,NA,NA,NA,NA,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,A,h3n2,positive,pcr,1,NA,NA,NA,NA,NA,NA,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,A,unknown,positive,pcr,14,NA,NA,NA,NA,NA,NA,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,B,all,positive,pcr,8,NA,NA,NA,NA,NA,NA,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,influenza,B,victoria,positive,pcr,6,NA,NA,NA,NA,NA,NA,NA,NA,TRUE,FALSE
detections,2026-W49,week,CH,country,sars-cov-2,all,all,positive,pcr,5,NA,NA,NA,8.6,NA,NA,NA,NA,TRUE,FALSE
"""


class ParsingTest(unittest.TestCase):
    def test_parse_csv_strips_bom_and_na(self):
        self.assertEqual(u.parse_csv("﻿a,b\n1,NA\n")[0], {"a": "1", "b": None})

    def test_parse_csv_rejects_empty(self):
        with self.assertRaises(ValueError):
            u.parse_csv("a,b\n")

    def test_week_label_formats(self):
        for v in ("2026-W49", "2026-S49", 202649):
            self.assertEqual(u.week_label(v), "2026-W49")
        self.assertEqual(u.week_label("2026-W01"), "2026-W01")
        self.assertEqual(u.week_label(202601), "2026-W01")

    def test_missing_column_names_source(self):
        with self.assertRaises(ValueError) as e:
            u.require([{"x": "1"}], ["semaine"], "fr_er")
        self.assertEqual(str(e.exception), "fr_er: missing column semaine")


class FranceTest(unittest.TestCase):
    def test_fr_gp_sorted_with_interval(self):
        doc = {"data": [{"week": 202649, "inc100": 187, "inc100_low": 171, "inc100_up": 203},
                        {"week": 202648, "inc100": 149, "inc100_low": 136, "inc100_up": 162}]}
        self.assertEqual(u.fr_gp(doc), [{"week": "2026-W48", "rate": 149, "low": 136, "up": 162},
                                        {"week": "2026-W49", "rate": 187, "low": 171, "up": 203}])

    def test_fr_er_converts_to_percent(self):
        rows = u.fr_er(u.parse_csv(FR_ER))
        self.assertEqual([r["week"] for r in rows], ["2026-W48", "2026-W49"])
        self.assertEqual(rows[-1], {"week": "2026-W49", "er": 1.34, "sos": 9.7})

    def test_fr_regions_latest_week_only(self):
        out = u.fr_regions(u.parse_csv(FR_REG))
        self.assertEqual(out["week"], "2026-W49")
        self.assertEqual(out["rows"], [{"code": "11", "name": "Île-de-France", "er": 2.8, "sos": 13.0},
                                       {"code": "04", "name": "Réunion", "er": 0.83, "sos": None}])

    def test_fr_swabs_counts(self):
        self.assertEqual(u.fr_swabs(u.parse_csv(FR_VIRO)),
                         [{"week": "2026-W49", "pct": 16.8, "n": 214, "h1n1": 158, "h3n2": 19, "aunk": 8, "b": 6}])


class SwitzerlandTest(unittest.TestCase):
    def test_ch_gp_national_all_ages(self):
        self.assertEqual(u.ch_gp(u.parse_csv(CH_GP)),
                         [{"week": "2026-W48", "rate": 61.3, "share": 1.02},
                          {"week": "2026-W49", "rate": 71.0, "share": 1.16}])

    def test_ch_lab_cantons_two_latest_weeks(self):
        out = u.ch_lab(u.parse_csv(CH_LAB))
        self.assertEqual(out["national"], [{"week": "2026-W48", "cases": 228, "inc": 2.5},
                                           {"week": "2026-W49", "cases": 342, "inc": 3.75}])
        self.assertEqual(out["cantons"]["weeks"], ["2026-W48", "2026-W49"])
        self.assertEqual(out["cantons"]["rows"], [{"abbr": "GE", "id": 25, "name": "Geneva", "cases": 59, "per100k": 11.0}])

    def test_ch_swabs_counts(self):
        self.assertEqual(u.ch_swabs(u.parse_csv(CH_VIRO)),
                         [{"week": "2026-W49", "pct": 20.7, "n": 58, "h1n1": 38, "h3n2": 1, "aunk": 14, "b": 8}])


class TrimTest(unittest.TestCase):
    def test_trim_keeps_whole_seasons(self):
        rows = [{"week": f"{y}-W{w:02d}"} for y in range(2014, 2027) for w in range(1, 53)]
        rows = [r for r in rows if "2014-W40" <= r["week"] <= "2026-W49"]
        kept = u.trim(rows, 11)
        self.assertEqual(kept[0]["week"], "2016-W40")
        self.assertEqual(kept[-1]["week"], "2026-W49")


FR_GP = '{"data": [{"week": 202649, "inc100": 187, "inc100_low": 171, "inc100_up": 203}]}'
FIXTURES = {"fr_gp": FR_GP, "fr_er": FR_ER, "fr_er_reg": FR_REG, "fr_viro": FR_VIRO,
            "ch_gp": CH_GP, "ch_lab": CH_LAB, "ch_viro": CH_VIRO}


def fake_fetch(overrides=None):
    by_url = {url: sid for sid, url in u.SOURCES.items()}

    def fetch(url):
        sid = by_url[url]
        return (overrides or {}).get(sid, FIXTURES[sid])
    return fetch


def fresh_data(**changes):
    week = [{"week": "2026-W49"}]
    data = {"generated": "2026-12-11T05:23:00Z",
            "france": {"gp": week, "er": week, "regions": {"week": "2026-W49", "rows": [{}]}, "swabs": week},
            "switzerland": {"gp": week, "lab": {"national": week, "cantons": {"weeks": ["2026-W48", "2026-W49"], "rows": [{}]}},
                            "swabs": week}}
    for path, value in changes.items():
        country, key = path.split("__")
        data[country][key] = value
    return data


class CommandTest(unittest.TestCase):
    TODAY = __import__("datetime").date(2026, 12, 11)

    def test_problems_none_when_fresh(self):
        self.assertEqual(u.problems(fresh_data(), self.TODAY), [])

    def test_problems_flags_stale_series(self):
        found = u.problems(fresh_data(switzerland__swabs=[{"week": "2026-W30"}]), self.TODAY)
        self.assertEqual(len(found), 1)
        self.assertIn("switzerland.swabs", found[0])
        self.assertIn("2026-W30", found[0])

    def test_problems_flags_empty_series(self):
        found = u.problems(fresh_data(france__gp=[]), self.TODAY)
        self.assertEqual(len(found), 1)
        self.assertIn("france.gp", found[0])

    def test_problems_allows_the_summer_pause(self):
        # Sentinelles swab results stop after week 20 and restart in September.
        from datetime import date
        self.assertEqual(u.problems(fresh_data(france__swabs=[{"week": "2026-W20"}]), date(2026, 8, 15)), [])

    def test_problems_flags_a_pause_once_the_season_starts(self):
        from datetime import date
        found = u.problems(fresh_data(france__swabs=[{"week": "2026-W20"}]), date(2026, 10, 20))
        self.assertEqual(len(found), 1)
        self.assertIn("france.swabs", found[0])

    def test_build_contract(self):
        from datetime import datetime, timezone
        data = u.build({sid: FIXTURES[sid] for sid in u.SOURCES}, datetime(2026, 12, 11, 5, 23, tzinfo=timezone.utc))
        self.assertEqual(data["generated"], "2026-12-11T05:23:00Z")
        self.assertEqual(data["france"]["gp"][-1]["rate"], 187)
        self.assertEqual(data["france"]["regions"]["week"], "2026-W49")
        self.assertEqual(data["switzerland"]["lab"]["cantons"]["rows"][0]["abbr"], "GE")
        self.assertEqual(data["switzerland"]["swabs"][-1]["n"], 58)

    def test_main_writes_file_on_success(self):
        import io as _io, json, tempfile
        from contextlib import redirect_stdout
        from unittest import mock
        with tempfile.TemporaryDirectory() as d, mock.patch.object(u, "fetch", fake_fetch()), \
                mock.patch.object(u, "today", lambda: self.TODAY), redirect_stdout(_io.StringIO()):
            out = os.path.join(d, "data", "flu.json")
            self.assertEqual(u.main(["--out", out]), 0)
            with open(out, encoding="utf-8") as f:
                self.assertEqual(json.load(f)["switzerland"]["gp"][-1]["rate"], 71.0)

    def test_main_keeps_file_when_data_unchanged(self):
        # Only the timestamp would differ: the file stays as it was, so the workflow commits nothing.
        import io as _io, json, tempfile
        from contextlib import redirect_stdout
        from unittest import mock
        with tempfile.TemporaryDirectory() as d, mock.patch.object(u, "fetch", fake_fetch()), \
                mock.patch.object(u, "today", lambda: self.TODAY), redirect_stdout(_io.StringIO()):
            out = os.path.join(d, "flu.json")
            self.assertEqual(u.main(["--out", out]), 0)
            with open(out, encoding="utf-8") as f:
                data = json.load(f)
            data["generated"] = "2000-01-01T00:00:00Z"
            with open(out, "w", encoding="utf-8") as f:
                json.dump(data, f)
            self.assertEqual(u.main(["--out", out]), 0)
            with open(out, encoding="utf-8") as f:
                self.assertEqual(json.load(f)["generated"], "2000-01-01T00:00:00Z")

    def test_fetch_sends_accept_header(self):
        # Sentiweb answers 501 to requests without an Accept header.
        from unittest import mock
        seen = {}

        class Resp:
            status = 200
            def read(self): return b"ok"
            def __enter__(self): return self
            def __exit__(self, *a): return False

        def urlopen(req, timeout):
            seen.update({k.lower(): v for k, v in req.header_items()})
            return Resp()
        with mock.patch.object(u.urllib.request, "urlopen", urlopen):
            self.assertEqual(u.fetch("https://example.org/x"), "ok")
        self.assertEqual(seen.get("accept"), "*/*")

    def test_main_writes_nothing_on_failure(self):
        import io as _io, tempfile
        from contextlib import redirect_stdout
        from unittest import mock
        buf = _io.StringIO()
        with tempfile.TemporaryDirectory() as d, mock.patch.object(u, "fetch", fake_fetch({"ch_lab": "<html>"})), \
                mock.patch.object(u, "today", lambda: self.TODAY), redirect_stdout(buf):
            out = os.path.join(d, "flu.json")
            self.assertEqual(u.main(["--out", out]), 1)
            self.assertFalse(os.path.exists(out))
        self.assertIn("ch_lab", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
