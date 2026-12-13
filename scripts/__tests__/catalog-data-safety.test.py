import csv
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from openpyxl import Workbook


ROOT = Path(__file__).resolve().parents[2]


class CatalogDataSafetyTest(unittest.TestCase):
    def test_legacy_workbook_writers_fail_without_touching_fixture(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            scripts = directory / "scripts"
            data = directory / "data"
            scripts.mkdir()
            data.mkdir()
            filename = data / "Hungry F&B Database.xlsx"
            workbook = Workbook()
            workbook.active.title = "Sheet1"
            workbook.active.append(["Stall / Restaurant Name", "Logo URL"])
            workbook.active.append(["Fixture stall", "https://example.com/approved.png"])
            workbook.create_sheet("Evidence").append(["Preserve this"])
            workbook.save(filename)
            original = filename.read_bytes()
            (data / "scrape_results.json").write_text('[{"row_index": 2, "isClosed": "Yes"}]')
            for script in ("remove_closed_and_invalid.py", "enrich_empty_columns.py", "enrich_chain_logos.py"):
                with self.subTest(script=script):
                    target = scripts / script
                    shutil.copyfile(ROOT / "scripts" / script, target)
                    result = subprocess.run([sys.executable, target], cwd=directory, capture_output=True, text=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertRegex(result.stderr, r"retired|discontinued")
                    self.assertEqual(filename.read_bytes(), original)

    def test_catalog_approval_uses_exact_source_labels(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            workbook = Workbook()
            venues = workbook.active
            venues.title = "Public F&B Directory"
            venues.append(["SFA Licence", "F&B Name", "Latitude", "Longitude"])
            venues.append(["TEST01", "Fixture Noodles", 1.34, 103.82])
            menu = workbook.create_sheet("Menu Items")
            menu.append(["F&B Name", "Applicable SFA Licence(s)", "Menu Item", "Source Type"])
            menu.append(["Fixture Noodles", "TEST01", "Example soup", "Unofficial blog"])
            menu.append(["Fixture Noodles", "TEST01", "Example noodles", "Official website"])
            filename = directory / "fixture.xlsx"
            workbook.save(filename)
            subprocess.run(
                [sys.executable, "scripts/load_public_fnb_catalog.py", str(filename), "--out", temp],
                cwd=ROOT, check=True, capture_output=True,
            )
            with (directory / "dishes.csv").open() as result:
                dishes = {row["name"]: row for row in csv.DictReader(result)}
            self.assertEqual(dishes["Example soup"]["menu_approved_for_display"], "false")
            self.assertEqual(dishes["Example soup"]["menu_rights_status"], "unverified")
            self.assertEqual(dishes["Example noodles"]["menu_rights_status"], "operator_owned")

    def test_unresolved_stalls_cannot_retain_stale_mappings(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            input_path = directory / "input.json"
            mapping = directory / "mapping.csv"
            output = directory / "mapped.json"
            report = directory / "report.json"
            input_path.write_text(json.dumps({
                "stalls": [
                    {"id": "missing-number", "venueId": "old"},
                    {"id": "missing-mapping", "unitNumber": "01-02", "venueId": "old"},
                    {"id": "mapped", "unitNumber": "01-03", "venueId": "old"},
                ],
            }))
            mapping.write_text("unit_number,venue_id\n01-03,approved\n")
            subprocess.run(
                [sys.executable, "scripts/floorplan/map_stalls.py", "--in", str(input_path),
                 "--mapping-csv", str(mapping), "--out", str(output), "--report", str(report)],
                cwd=ROOT, check=True, capture_output=True,
            )
            stalls = json.loads(output.read_text())["stalls"]
            self.assertNotIn("venueId", stalls[0])
            self.assertNotIn("venueId", stalls[1])
            self.assertEqual(stalls[2]["venueId"], "approved")


if __name__ == "__main__":
    unittest.main()
