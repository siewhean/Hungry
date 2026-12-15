"""Single writer and lock-free readers of a validated, immutable feed generation."""
import json
import os
import threading
import time


class Snapshot:
    def __init__(self, path, clock=time.time):
        self.path = path
        self.clock = clock
        self._latest = None
        self._stamp = None

    def _fresh(self, doc):
        if not doc or type(doc.get("asOf")) is not int or not 0 <= self.clock() - doc["asOf"] <= 600:
            raise ValueError("missing, stale or future snapshot")
        return doc

    def current(self):
        # Read the published reference once. An in-flight request keeps its generation.
        return self._fresh(self._latest)

    def refresh(self):
        # The producer replaces the file atomically. Derive its identity from the
        # same descriptor we parse, even if another rename races this read.
        with self.path.open("rb") as source:
            info = os.fstat(source.fileno())
            stamp = (info.st_ino, info.st_mtime_ns)
            if stamp == self._stamp:
                return
            doc = json.load(source)
        if not isinstance(doc, dict) or doc.get("source") != "HUNGRYDB":
            raise ValueError("wrong snapshot")
        rows = doc.get("items")
        if not isinstance(rows, list) or not rows or not all(
            isinstance(row, dict) and row.get("dish_id") and row.get("venue_id")
            and row.get("name") and row.get("venue_name")
            and isinstance(row.get("dietary_flags"), list)
            and isinstance(row.get("price"), (int, float)) and row["price"] > 0
            and isinstance(row.get("lat"), (int, float)) and 1.285 <= row["lat"] <= 1.395
            and isinstance(row.get("lng"), (int, float)) and 103.63 <= row["lng"] <= 103.765
            for row in rows
        ):
            raise ValueError("invalid feed rows")
        self._fresh(doc)
        if self._latest and doc["asOf"] < self._latest["asOf"]:
            raise ValueError("snapshot rollback")
        self._latest = doc
        self._stamp = stamp
        print("snapshot loaded", doc["asOf"], len(rows), flush=True)

    def _attempt(self):
        try:
            self.refresh()
        except (OSError, ValueError, TypeError, RecursionError) as error:
            print("snapshot unavailable", type(error).__name__, flush=True)

    def start(self):
        self._attempt()

        def watch():
            while True:
                time.sleep(2)
                self._attempt()

        threading.Thread(target=watch, daemon=True, name="phone-refresh").start()
