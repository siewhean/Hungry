#!/usr/bin/env bash
# Cron entry point for the VM's nightly backup. Runs nightly.sh, then checks the things that
# would otherwise fail silently, and emails the owner through Resend when anything is wrong:
#   - the backup failed (nightly.sh exited non-zero)
#   - the backup only exists on the VM (no BACKUP_RCLONE_REMOTE), which Always Free can reclaim
#   - the VM disk that holds the database and the backups is over BACKUP_DISK_WARN_PCT full
# A clean night sends nothing. Every run appends one summary line to the log.
#
#   BACKUP_AGE_PUBLIC_KEY, BACKUP_RCLONE_REMOTE, BACKUP_DIR ...  passed through to nightly.sh
#   BACKUP_ALERT_TO        where alerts go (default: REPORT_DIGEST_TO from .env.functions)
#   BACKUP_DISK_WARN_PCT   default 80
#   FUNCTIONS_ENV_FILE     default /opt/hungry-prod/.env.functions (RESEND_API_KEY, RESEND_FROM)
#   NIGHTLY_SCRIPT         default: nightly.sh next to this file (tests point it elsewhere)
#
# crontab (02:40 Singapore = 18:40 UTC):
# 40 18 * * * BACKUP_AGE_PUBLIC_KEY=age1... BACKUP_RCLONE_REMOTE=oci:hungry-backups /opt/hungry-prod/backup/run-nightly.sh >>/var/log/hungry-backup.log 2>&1
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NIGHTLY="${NIGHTLY_SCRIPT:-$HERE/nightly.sh}"
ENV_FILE="${FUNCTIONS_ENV_FILE:-/opt/hungry-prod/.env.functions}"
BACKUP_DIR="${BACKUP_DIR:-/opt/hungry-prod/backups}"
DISK_WARN="${BACKUP_DISK_WARN_PCT:-80}"
STAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# Read one KEY=value from the functions env file without sourcing it (values may hold symbols).
env_value() {
  [ -r "$ENV_FILE" ] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'
}

problems=()
output="$(bash "$NIGHTLY" 2>&1)"
status=$?
printf '%s\n' "$output"
if [ "$status" -ne 0 ]; then
  problems+=("The nightly backup failed (exit $status). Last lines:"$'\n'"$(printf '%s\n' "$output" | tail -n 5)")
fi
if [ -z "${BACKUP_RCLONE_REMOTE:-}" ]; then
  problems+=("BACKUP_RCLONE_REMOTE is not set, so last night's copy exists only on the VM.")
fi

mkdir -p "$BACKUP_DIR" 2>/dev/null || true
disk_pct="$(df -P "$BACKUP_DIR" 2>/dev/null | awk 'NR==2 { gsub("%", "", $5); print $5 }')"
if [[ "$disk_pct" =~ ^[0-9]+$ ]] && [ "$disk_pct" -ge "$DISK_WARN" ]; then
  problems+=("The VM disk holding the backups is ${disk_pct}% full (warning line ${DISK_WARN}%).")
fi

if [ "${#problems[@]}" -eq 0 ]; then
  echo "$STAMP backup-check ok disk=${disk_pct:-?}%"
  exit 0
fi

echo "$STAMP backup-check PROBLEM: ${#problems[@]} issue(s)" >&2

api_key="$(env_value RESEND_API_KEY)"
sender="$(env_value RESEND_FROM)"
recipient="${BACKUP_ALERT_TO:-$(env_value REPORT_DIGEST_TO)}"
recipient="${recipient:-usehungrysingapore@gmail.com}"
if [ -z "$api_key" ] || [ -z "$sender" ]; then
  echo "$STAMP backup-check could not send an alert: RESEND_API_KEY or RESEND_FROM missing in $ENV_FILE" >&2
  exit 1
fi

body="Hungry backup check on the OCI VM, $STAMP"
for p in "${problems[@]}"; do body+=$'\n\n'"- $p"; done
body+=$'\n\n'"Log: /var/log/hungry-backup.log on the VM."

payload="$(BODY="$body" FROM="$sender" TO="$recipient" python3 -c '
import json, os
print(json.dumps({"from": os.environ["FROM"], "to": [os.environ["TO"]],
                  "subject": "Hungry backup needs attention", "text": os.environ["BODY"]}))')"

if curl -fsS --max-time 20 https://api.resend.com/emails \
  -H "Authorization: Bearer $api_key" -H "Content-Type: application/json" \
  --data "$payload" >/dev/null; then
  echo "$STAMP backup-check alert sent to $recipient" >&2
else
  echo "$STAMP backup-check alert email FAILED" >&2
fi
exit 1
