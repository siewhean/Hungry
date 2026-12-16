"""Menu photo text reader for the ingest-menu-photo function, using Tesseract (open source).

POST /ocr with the image bytes as the body and the image type as Content-Type. Returns
{"text": "...", "items": [{"name", "price"}], "mode": "layout" | "plain"}. In layout mode the text
holds one "name $price" line per dish (see layout.py); plain mode is Tesseract's own line reading. Only reachable inside the Docker network (no published port), and every request
must carry the shared token in the X-OCR-Token header. Free: nothing leaves the server.
"""
import hmac
import json
import os
import shutil
import subprocess
import tempfile
import threading

import layout
from PIL import Image
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOKEN = os.environ.get("OCR_TOKEN", "")
LANGS = os.environ.get("OCR_LANGS", "eng+chi_sim")
MAX_BYTES = 10 * 1024 * 1024
TIMEOUT_S = int(os.environ.get("OCR_TIMEOUT_S", "45"))
SLOTS = threading.Semaphore(int(os.environ.get("OCR_PARALLEL", "2")))
TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic"}


def read_text(data: bytes, content_type: str) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "in" + TYPES[content_type])
        with open(src, "wb") as f:
            f.write(data)
        if content_type == "image/heic":
            png = os.path.join(tmp, "in.png")
            subprocess.run(["heif-convert", src, png], check=True, capture_output=True, timeout=TIMEOUT_S)
            src = png
        try:
            items = layout.read_menu(src, tmp, LANGS, TIMEOUT_S)
        except (OSError, ValueError, Image.DecompressionBombError):
            raise subprocess.CalledProcessError(1, "layout")
        if items:
            return {"text": layout.as_lines(items), "mode": "layout",
                    "items": [{"name": n, "price": p} for n, p in items]}
        # Nothing matched by position: fall back to Tesseract's own line reading.
        out = subprocess.run(
            ["tesseract", src, "stdout", "-l", LANGS, "--psm", "4"],
            check=True, capture_output=True, timeout=TIMEOUT_S,
        )
        return {"text": out.stdout.decode("utf-8", "replace"), "mode": "plain", "items": []}


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict) -> None:
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send(200, {"ok": True, "langs": LANGS})
        else:
            self._send(404, {"error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/ocr":
            return self._send(404, {"error": "not_found"})
        if not TOKEN or not hmac.compare_digest(self.headers.get("X-OCR-Token", ""), TOKEN):
            return self._send(401, {"error": "bad_token"})
        content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if content_type not in TYPES:
            return self._send(415, {"error": "unsupported_type"})
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BYTES:
            return self._send(413, {"error": "bad_size"})
        data = self.rfile.read(length)
        if not SLOTS.acquire(timeout=TIMEOUT_S):
            return self._send(503, {"error": "busy"})
        try:
            result = read_text(data, content_type)
        except subprocess.TimeoutExpired:
            return self._send(504, {"error": "timeout"})
        except subprocess.CalledProcessError:
            return self._send(422, {"error": "unreadable_image"})
        finally:
            SLOTS.release()
        self._send(200, result)

    def log_message(self, fmt: str, *args) -> None:  # one short line per request, no image data
        print("%s %s" % (self.command, self.path), flush=True)


if __name__ == "__main__":
    if not TOKEN:
        raise SystemExit("OCR_TOKEN is not set")
    if not shutil.which("tesseract"):
        raise SystemExit("tesseract is not installed")
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
