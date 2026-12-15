"""Offline regression tests for the private gateway only."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from deploy_snapshot import Snapshot


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "feed.json"
        self.now = 1000
        self.store = Snapshot(self.path, lambda: self.now)
        self.row = dict(dish_id="1", venue_id="A", name="test", venue_name="test",
                        dietary_flags=[], lat=1.338, lng=103.698, price=1)

    def publish(self, date, **override):
        doc = dict(source="HUNGRYDB", asOf=date, items=[self.row])
        tmp = self.path.with_suffix(".new")
        tmp.write_text(json.dumps({**doc, **override}))
        tmp.replace(self.path)
        self.store.refresh()

    def test_new_generation_preserves_inflight_read(self):
        self.publish(999)
        first = self.store.current()
        self.publish(1000)
        self.assertEqual(first["asOf"], 999)
        self.assertEqual(self.store.current()["asOf"], 1000)
        self.path.unlink()
        self.assertEqual(self.store.current()["asOf"], 1000)

    def test_expiry_checked_without_new_write(self):
        with self.assertRaises(ValueError):
            self.store.current()
        self.publish(400)
        self.assertEqual(self.store.current()["asOf"], 400)
        self.now += 1
        with self.assertRaises(ValueError):
            self.store.current()

    def test_broken_snapshots_do_not_replace_valid_data(self):
        self.publish(999)
        for date, changes in [
            (1001, {}), (399, {}), (998, {}), (1000, {"source": "unexpected"}),
            (1000, {"items": []}), (1000, {"items": [{}]}),
        ]:
            with self.assertRaises(ValueError):
                self.publish(date, **changes)
            self.assertEqual(self.store.current()["asOf"], 999)
        self.path.write_text("{")
        with self.assertRaises(ValueError):
            self.store.refresh()
        self.assertEqual(self.store.current()["asOf"], 999)

    def test_promotions_retain_all_first_page_outlets(self):
        with patch.object(Path, "read_text", return_value="{}"):
            from serve import diverse_page
        pool = [(i, str(i), dict(venue_id=v, dietary_flags=["beef_free"] if i == 4 else []))
                for i, v in enumerate("AAABC")]
        rows = diverse_page(pool, 4)
        self.assertEqual([r["venue_id"] for r in rows], list("AABC"))
        self.assertEqual(len(diverse_page(pool, 5)), 5)


if __name__ == "__main__":
    unittest.main()
