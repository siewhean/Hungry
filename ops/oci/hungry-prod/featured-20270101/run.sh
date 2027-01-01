#!/bin/bash
# Prints the SQL to send to the database. "trial" takes everything back at the end, "apply" keeps it, "undo" removes it.
set -eu
cd "$(dirname "$0")"
D=20270101120000_featured_counts_stay_fresh; A=20261231171500_featured_candidate_continuation; B=20261231190000_featured_eligibility_precomputed; C=20270101014000_top_picks_verified_dietary_claims
start() { echo "\\set ON_ERROR_STOP 1"; echo "\\timing on"; echo "begin; set local lock_timeout='5s'; set local statement_timeout='900s';"; }
up() { for f in $A $B $C $D; do cat "$f.sql"; echo; cat "${f#*_}.smoke.sql"; echo; done; cat verify.sql; echo; }
case "${1:-}" in
  trial) start; up; echo "rollback;";;
  apply) start; up; echo "commit;";;
  undo) start; for f in $D $C $B $A; do cat "$f.down.sql"; echo; done; echo "commit;";;
  *) echo "use: run.sh trial|apply|undo" >&2; exit 2;;
esac
