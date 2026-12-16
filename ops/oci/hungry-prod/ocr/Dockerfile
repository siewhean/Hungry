# Open-source menu photo reader (Tesseract) for ingest-menu-photo. No published port; the functions
# container reaches it at http://ocr:8080 inside the Docker network.
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-chi-sim \
      libheif-examples python3 python3-pil ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --no-create-home ocr
COPY server.py layout.py /app/
USER ocr
ENV OMP_THREAD_LIMIT=1
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health')"
CMD ["python3", "-u", "/app/server.py"]
