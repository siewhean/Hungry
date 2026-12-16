"""Read one menu photo from stdin inside the reader container and print its lines as TSV:
file <tab> line <tab> name <tab> price_cents. Used by menu-batch.sh."""
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, "/app")
import layout  # noqa: E402

name = sys.argv[1]
ext = os.path.splitext(name)[1].lower()
data = sys.stdin.buffer.read()
with tempfile.TemporaryDirectory() as tmp:
    src = os.path.join(tmp, "in" + (ext if ext in (".jpg", ".jpeg", ".png", ".webp", ".heic") else ".jpg"))
    with open(src, "wb") as f:
        f.write(data)
    if ext == ".heic":
        png = os.path.join(tmp, "in.png")
        subprocess.run(["heif-convert", src, png], check=True, capture_output=True, timeout=60)
        src = png
    items = layout.read_menu(src, tmp, os.environ.get("OCR_LANGS", "eng+chi_sim"), 60)
clean = lambda s: s.replace("\t", " ").replace("\n", " ").replace("\\", "/")
for i, (dish, price) in enumerate(items, 1):
    cents = "" if price is None else str(round(price * 100))
    print(f"{clean(name)}\t{i}\t{clean(dish)}\t{cents}")
