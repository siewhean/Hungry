"""Phone-only gateway. The web container has no DB access or wallet mounts."""
import gzip
import hashlib
import hmac
import json
import re
import time

from deploy_snapshot import Snapshot
from serve import CONFIG, ROOT, nearby

snapshot = Snapshot(ROOT / "feed.json")
snapshot.start()

DETAIL_FIELDS = frozenset({
    "address", "postal_code", "closure_notice", "description", "venue_image_url", "website_url",
})


def nearby_page(body):
    # The item dictionaries belong to the shared snapshot. Preserve them for detail.
    result = nearby(body, snapshot.current())
    result["items"] = [
        {key: value for key, value in row.items() if key not in DETAIL_FIELDS}
        for row in result["items"]
    ]
    return result


def detail(body):
    if type(body) is not dict or len(body) != 1:
        return None
    key, identifier = next(iter(body.items()))
    prefix = {"dishId": "dsh-", "venueId": "ven-"}.get(key)
    if not prefix or not isinstance(identifier, str) or not re.fullmatch(
        prefix + r"[A-Za-z0-9_-]{1,64}", identifier
    ):
        return None
    source = snapshot.current()
    venue = identifier if key == "venueId" else next(
        (row["venue_id"] for row in source["items"] if row["dish_id"] == identifier),
        None,
    )
    items = [row for row in source["items"] if venue and row["venue_id"] == venue]
    return {"source": source["source"], "asOf": source["asOf"], "items": items}


def app(environ, start_response):
    def reply(status, data=b"", headers=()):
        start_response(status, [
            ("Cache-Control", "private, no-store"),
            ("Content-Length", str(len(data))),
            *headers,
        ])
        return [data]

    auth = environ.get("HTTP_AUTHORIZATION", "").encode()
    if time.time() >= CONFIG["expires"] or not hmac.compare_digest(
        hashlib.sha256(auth).hexdigest(), CONFIG["digest"]
    ):
        return reply("401 Unauthorized")
    if environ["REQUEST_METHOD"] != "POST" or environ["PATH_INFO"] not in ("/v1/nearby", "/v1/detail"):
        return reply("404 Not Found")
    try:
        size = int(environ.get("CONTENT_LENGTH") or 0)
        if not 0 < size <= 256:
            return reply("400 Bad Request")
        body = json.loads(environ["wsgi.input"].read(size))
        result = detail(body) if environ["PATH_INFO"] == "/v1/detail" else nearby_page(body)
        if result is None:
            return reply("400 Bad Request")
    except json.JSONDecodeError:
        return reply("400 Bad Request")
    except (TypeError, KeyError, OverflowError, ValueError, OSError):
        return reply("503 Service Unavailable")
    data = json.dumps(result, separators=(",", ":")).encode()
    headers = [("Content-Type", "application/json")]
    if "gzip" in environ.get("HTTP_ACCEPT_ENCODING", ""):
        data = gzip.compress(data, compresslevel=3)
        headers.append(("Content-Encoding", "gzip"))
    print(int(time.time()), result["source"], result["asOf"], len(result["items"]))
    return reply("200 OK", data, headers)
