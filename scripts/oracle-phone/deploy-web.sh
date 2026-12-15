#!/usr/bin/env bash
set -euo pipefail
cd /opt/hungry-phone
docker run -d --restart unless-stopped --name hungry-phone-web --network hungry-prod_default \
  --read-only --cap-drop ALL --security-opt no-new-privileges --memory 320m --cpus 1 --pids-limit 32 \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=8m --log-opt max-size=5m --log-opt max-file=2 \
  -v "$PWD/web:/state/.hungry-phone-pilot:ro,z" hungry-phone-web:5
