#!/usr/bin/env bash
set -euo pipefail

# Compiles the shared dynamic Munchy master (.riv/.rev) AND all 12 standalone
# Singapore Noodle Collection 01 Rive files in one pass.
# Run from the repository root (Hungry-main/).

COSTUMES=(
  laksa
  hokkien-mee
  char-kway-teow
  bak-chor-mee
  wanton-mee
  prawn-mee
  mee-rebus
  mee-siam
  mee-soto
  mee-goreng
  lor-mee
  fishball-noodles
)

if ! command -v rive >/dev/null 2>&1; then
  echo "Error: 'rive' CLI not found on PATH. Install Rive CLI first." >&2
  exit 1
fi

echo "==> [0/12] Building shared dynamic master: rive/munchy"
rive rive/munchy --verify
rive rive/munchy --publish --rev=rive/munchy/build/munchy.rev
cp rive/munchy/build/munchy.riv assets/rive/munchy.riv

i=0
for slug in "${COSTUMES[@]}"; do
  i=$((i + 1))
  proj="rive/costumes/${slug}"
  out_riv="assets/rive/costumes/${slug}/${slug}.riv"
  echo "==> [${i}/12] Building standalone costume Rive file: ${proj} -> ${out_riv}"
  rive "${proj}" --verify
  rive "${proj}" --publish --rev="${proj}/build/munchy-${slug}.rev"
  cp "${proj}/build/munchy-${slug}.riv" "${out_riv}"
done

echo ""
echo "Done! Compiled assets/rive/munchy.riv + all 12 assets/rive/costumes/<slug>/<slug>.riv files."
