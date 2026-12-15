#!/usr/bin/env bash
# Economy simulation of the empire systems, driven by the game's own PL/pgSQL (docs/ECONOMY_SIM.md explains it).
#
#   tools/economy_sim.sh                 reset the database, simulate, write docs/ECONOMY_SIM.md
#   DAYS=30 PER_STYLE=2 tools/economy_sim.sh
#   REPORT_ONLY=1 tools/economy_sim.sh   rewrite the report from the last run
#
# Settings (environment): DB (openwar_test_d), PGHOST (127.0.0.1), PGPASSWORD (openwar_dev), DAYS (365),
# PER_STYLE (2 players per play style), SEED (0.42), SWEEP (1: run emp_sweep hourly), CHECKPOINTS (1,7,30,90,365),
# BLOCK_BUILDINGS (6 buildings per block of the made-up city: 63 blocks),
# OUT (docs/ECONOMY_SIM.md). Needs build/openwar-server and build/openwar-import, PostgreSQL with PostGIS in $DB,
# psql and python3. THE DATABASE IS WIPED: never point it at a database you care about.
set -euo pipefail
cd "$(dirname "$0")/.."
export DB=${DB:-openwar_test_d} PGHOST=${PGHOST:-127.0.0.1} PGPASSWORD=${PGPASSWORD:-openwar_dev}
DAYS=${DAYS:-365} PER_STYLE=${PER_STYLE:-2} SEED=${SEED:-0.42} SWEEP=${SWEEP:-1}
export CHECKPOINTS=${CHECKPOINTS:-1,7,30,90,365} OUT=${OUT:-docs/ECONOMY_SIM.md}
case "$DB" in openwar|openwar_prod*|postgres) echo "refusing to wipe $DB"; exit 1;; esac
PSQL() { PGOPTIONS="-c search_path=openwar,pg_catalog,public,extensions" psql -X -q -t -A -v ON_ERROR_STOP=1 -h "$PGHOST" -U openwar "$DB" "$@"; }

if [ -z "${REPORT_ONLY:-}" ]; then
    START=$(date +%s)
    echo "== reset $DB from server/migrations"
    PSQL -c "DROP SCHEMA IF EXISTS sim CASCADE" -c "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
    OPENWAR_DB_NAME=$DB OPENWAR_DB_PASSWORD=$PGPASSWORD OPENWAR_MIGRATIONS=server/migrations ./build/openwar-server migrate >/dev/null
    echo "== test map (tests/fixtures/overpass_small.json)"
    IMP="env OPENWAR_DB_NAME=$DB OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$PGPASSWORD ./build/openwar-import"
    $IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
    $IMP load test-city tests/fixtures/overpass_small.json >/dev/null
    # the fixture has three buildings that can be owned: add a made-up grid city (tools/economy_sim_city.py)
    CITY=$(mktemp --suffix=.json); trap 'rm -f "$CITY"' EXIT
    python3 tools/economy_sim_city.py "$CITY" "${BLOCK_BUILDINGS:-6}" >/dev/null
    $IMP load test-city "$CITY" >/dev/null
    # one simulated client per player makes far more calls per minute than the per-player limit allows a person
    PSQL -c "UPDATE settings SET value = '1000000' WHERE key = 'limits.player_per_minute'"
    echo "== simulated clock and players"
    PSQL -f tools/economy_sim.sql
    PSQL -c "INSERT INTO sim.config VALUES ('seed', '$SEED'), ('sweep', '$SWEEP'), ('per_style', '$PER_STYLE'), ('days', '$DAYS')" \
         -c "INSERT INTO sim.state VALUES ('start', (SELECT t FROM sim.clock)::text)" \
         -c "SELECT setseed($SEED)" -c "SELECT sim.make_players($PER_STYLE)" -c "SELECT sim.record_milestones(0)" >/dev/null
    echo "== $DAYS days, $PER_STYLE players per style"
    PSQL -c "SELECT setseed($SEED)" -c "CALL sim.run(1, $DAYS, '{${CHECKPOINTS}}')" 2>&1 | sed -u 's/^psql:[^ ]* NOTICE: */  /'
    WALL=$(( $(date +%s) - START ))
    PSQL -c "INSERT INTO sim.state VALUES ('wall', '$((WALL / 60)) min $((WALL % 60)) s') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value"
    echo "== errors: $(PSQL -c 'SELECT count(*) FROM sim.errors') (sim.errors), $(PSQL -c "SELECT count(*) FROM emp_audit WHERE action = 'settle.error'") (settle.error)"
fi
python3 tools/economy_sim_report.py
