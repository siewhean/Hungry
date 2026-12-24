#!/usr/bin/env bash
set -euo pipefail

require_token() {
  if [[ -z "${2//[[:space:]]/}" ]]; then
    printf 'Missing required Mapbox release configuration: %s\n' "$1" >&2
    exit 1
  fi
}

require_token EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN "${EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN:-}"
if [[ "${HUNGRY_MAPBOX_NATIVE_DOWNLOAD_REQUIRED:-0}" == "1" ]]; then
  require_token RNMAPBOX_MAPS_DOWNLOAD_TOKEN "${RNMAPBOX_MAPS_DOWNLOAD_TOKEN:-${MAPBOX_DOWNLOADS_TOKEN:-}}"
fi
