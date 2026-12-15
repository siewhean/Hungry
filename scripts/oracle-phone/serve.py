"""One-device read-only pilot. No database credentials are loaded in this process."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import gzip, hmac, json, math, time
from collections import defaultdict

ROOT = Path.home()/".hungry-phone-pilot"
CONFIG = json.loads((ROOT/"access.json").read_text())
data = None
stamp = None

def load():
    global stamp,data
    path=ROOT/"feed.json"
    mtime=path.stat().st_mtime_ns
    if mtime!=stamp:
        data=json.loads(path.read_text())
        stamp=mtime
    if time.time()-data["asOf"] > 600: raise ValueError("stale")
    return data

def diverse_page(pool, limit=500):
    # Preserve every venue in the ordinary first page. Promote reviewed dietary
    # options only at the expense of extra unreviewed items from those venues.
    selected = set()
    venues = set()
    for i, (_, _, row) in enumerate(pool[:limit]):
        if row["venue_id"] not in venues:
            selected.add(i)
            venues.add(row["venue_id"])
    for i, (_, _, row) in enumerate(pool):
        if len(selected) >= limit:
            break
        if row.get("dietary_flags"):
            selected.add(i)
    for i in range(min(len(pool), limit)):
        if len(selected) >= limit:
            break
        selected.add(i)
    return [pool[i][2] for i in sorted(selected)]


def nearby(body, source=None):
    lat,lng=float(body["lat"]),float(body["lng"])
    if not (1.285<=lat<=1.395 and 103.63<=lng<=103.765): raise ValueError()
    if source is None:
        source=load()
    venues=defaultdict(list)
    for row in source["items"]:
        d=math.hypot((row["lat"]-lat)*111195,(row["lng"]-lng)*111160)
        if d<5500:
            venues[row["venue_id"]].append((d,row))
    # Rotate through outlets before returning seconds from any one menu.
    pool=[]
    for menu in venues.values():
        menu.sort(key=lambda pair:(not pair[1].get("dietary_flags"),not pair[1].get("taste_vector"),pair[1]["price"]>20,-(pair[1]["review_count"] or 0),pair[1]["dish_id"]))
        for i,(distance,row) in enumerate(menu[:16]):
            pool.append((distance+i*240,row["dish_id"],row))
    items=diverse_page(sorted(pool))
    return {"source":source["source"],"asOf":source["asOf"],"items":items}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        if self.path!="/v1/nearby" or time.time()>=CONFIG["expires"] or not hmac.compare_digest(
            self.headers.get("Authorization","").encode(), ("Bearer "+CONFIG["token"]).encode()):
            return self.send_error(401)
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=256: raise ValueError()
            result=nearby(json.loads(self.rfile.read(size)))
            payload=gzip.compress(json.dumps(result,separators=(",",":")).encode(),compresslevel=3)
        except (OSError,KeyError,TypeError,ValueError):
            return self.send_error(503)
        self.send_response(200)
        self.send_header("Cache-Control","private, no-store")
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Encoding","gzip")
        self.send_header("Content-Length",str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
        print(int(time.time()), result["source"],result["asOf"],len(result["items"]),flush=True)

if __name__=="__main__":
    http=HTTPServer(("127.0.0.1",51839),Handler)
    http.timeout=5
    while time.time()<CONFIG["expires"]:
        http.handle_request()
