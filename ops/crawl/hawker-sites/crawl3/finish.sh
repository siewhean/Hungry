#!/bin/sh
# After all 4 groups finish: joins their results into one file to attach in the task.
set -e
cd "$(dirname "$0")"
mkdir -p result
cat part1/out/pages.jsonl part2/out/pages.jsonl part3/out/pages.jsonl part4/out/pages.jsonl > result/pages.jsonl 2>/dev/null || true
cat part1/out/log.csv part2/out/log.csv part3/out/log.csv part4/out/log.csv > result/log.csv 2>/dev/null || true
cd result && zip -q -9 ../crawl3_result.zip pages.jsonl log.csv && cd ..
echo "pages: $(wc -l < result/pages.jsonl), zip ready: $(pwd)/crawl3_result.zip"
