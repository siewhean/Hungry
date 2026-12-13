#!/usr/bin/env bash
# Nightly encrypted backup of the self-hosted prod database, run ON the OCI VM by cron.
#   BACKUP_AGE_PUBLIC_KEY   age public key (age1...). The private key stays with sh, never on the VM.
#   BACKUP_DIR              where encrypted copies are kept (default /opt/hungry-prod/backups)
#   BACKUP_KEEP_DAYS        local retention in days (default 14)
#   BACKUP_RCLONE_REMOTE    optional rclone target for an off-VM copy, e.g. oci:hungry-backups
#   DB_CONTAINER            default hungry-prod-db
# The dump is taken inside the database container (pg_dump 17, same as the server), checked with
# pg_restore --list, encrypted with age, and the plain-text file is deleted. A backup that is empty,
# unreadable or not encrypted exits non-zero so cron mail / the monitor can flag it.
# Not covered: storage file bytes (volumes/storage), .env files, Vault secret values.
set -euo pipefail

die() { echo "ERROR: $*" >&2; exit 1; }
say() { echo "==> $*"; }

: "${BACKUP_AGE_PUBLIC_KEY:?BACKUP_AGE_PUBLIC_KEY is not set}"
[[ "$BACKUP_AGE_PUBLIC_KEY" =~ ^age1[a-z0-9]+$ ]] || die "BACKUP_AGE_PUBLIC_KEY must be an age public key starting with age1 (never the AGE-SECRET-KEY private key)"
command -v age >/dev/null || die "age not found"
command -v docker >/dev/null || die "docker not found"

DB_CONTAINER="${DB_CONTAINER:-hungry-prod-db}"
BACKUP_DIR="${BACKUP_DIR:-/opt/hungry-prod/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
[[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] || die "BACKUP_KEEP_DAYS must be a number"
MIN_BYTES="${BACKUP_MIN_BYTES:-1048576}"

umask 077
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PLAIN="$BACKUP_DIR/.hungry-prod-$STAMP.dump"
ENC="$BACKUP_DIR/hungry-prod-$STAMP.dump.age"
trap 'status=$?; rm -f "$PLAIN"; if [ "$status" -ne 0 ]; then rm -f "$ENC"; fi' EXIT

say "dumping $DB_CONTAINER"
docker exec "$DB_CONTAINER" pg_dump -U postgres -Fc --no-owner \
  -n public -n app_private -n auth -n storage -n supabase_migrations postgres >"$PLAIN"

SIZE="$(wc -c <"$PLAIN" | tr -d ' ')"
[ "$SIZE" -ge "$MIN_BYTES" ] || die "dump is only $SIZE bytes; refusing to keep it"
TABLES="$(docker exec -i "$DB_CONTAINER" pg_restore --list <"$PLAIN" | grep -c ' TABLE DATA ' || true)"
[ "$TABLES" -ge 10 ] || die "dump lists only $TABLES tables with data; refusing to keep it"

age -r "$BACKUP_AGE_PUBLIC_KEY" -o "$ENC" "$PLAIN"
head -c 22 "$ENC" | grep -q '^age-encryption.org' || die "encrypted file does not look like an age file"
rm -f "$PLAIN"
say "encrypted copy: $(du -h "$ENC" | cut -f1), $TABLES tables ($ENC)"

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  command -v rclone >/dev/null || die "BACKUP_RCLONE_REMOTE is set but rclone is not installed"
  rclone copy "$ENC" "$BACKUP_RCLONE_REMOTE" --immutable
  say "copied off the VM to $BACKUP_RCLONE_REMOTE"
else
  echo "WARNING: BACKUP_RCLONE_REMOTE is not set; this copy exists only on the VM" >&2
fi

find "$BACKUP_DIR" -maxdepth 1 -name 'hungry-prod-*.dump.age' -mtime "+$KEEP_DAYS" -delete
echo "$ENC"
