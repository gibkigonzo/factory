#!/usr/bin/env bash
# Etap `wake`: czeka do resetu limitu subskrypcji (godzina z otwartych issue „Taśma czeka na limit”) albo, z NOTE
# `daily-RRRRMMDD`, do północy UTC po wyczerpaniu dziennego limitu przebiegów, i wtedy wznawia taśmę. Uruchamia go
# workflow_dispatch zaraz po trafieniu limitu, bo harmonogram GitHuba przychodzi z wielogodzinnym opóźnieniem.
# Job żyje najwyżej 6 h, więc dłuższe czekanie (np. limit tygodniowy) uruchamia ten etap od nowa.
#
# Zmienne: NOTE, WORKFLOW (plik workflowu projektu), WAKE_BUDGET (minuty snu w jednym przebiegu, opcjonalnie),
# GH_TOKEN, GH_REPO. Wznowienie robi resume.sh, tak jak /start i job line.
set -euo pipefail

DIR=$(cd "$(dirname "$0")" && pwd)
limit() { node "$DIR/limit-cli.ts" "$@"; }

NOTE=${NOTE:-}
if ! [[ "$NOTE" =~ ^(daily-[0-9]{8})?$ && "${WORKFLOW:-}" =~ ^[A-Za-z0-9_.-]+$ ]]; then
  echo "::error::Nieoczekiwane wejście etapu wake; nic nie robię."
  exit 1
fi
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
STARTED=$(date +%s)
BUDGET=()
if [ -n "${WAKE_BUDGET:-}" ]; then BUDGET=(--budget "$WAKE_BUDGET"); fi
DEFAULT=$(gh api "repos/$GH_REPO" --jq .default_branch)

while :; do
  if [ -n "$NOTE" ]; then echo '[]' > "$TMP/stops.json"
  else gh issue list --label factory:stopped --state open --limit 20 --json number,body > "$TMP/stops.json"; fi
  PLAN=$(limit wake-plan --issues "$TMP/stops.json" --note "$NOTE" --started "$STARTED" "${BUDGET[@]}")
  ACTION=$(sed -n 's/^action=//p' <<<"$PLAN"); SECONDS_LEFT=$(sed -n 's/^seconds=//p' <<<"$PLAN")
  case "$ACTION" in
    exit) echo "::notice::Nie ma na co czekać: taśma nie czeka na limit."; exit 0 ;;
    go) break ;;
    rearm)
      ARGS=(-f stage=wake)
      if [ -n "$NOTE" ]; then ARGS+=(-f note="$NOTE"); fi
      gh workflow run "$WORKFLOW" --ref "$DEFAULT" "${ARGS[@]}"
      echo "::notice::Reset jest dalej niż budżet przebiegu; etap wake uruchomiony od nowa."
      exit 0 ;;
    sleep) echo "Czekam ${SECONDS_LEFT} s."; sleep "$SECONDS_LEFT" ;;
    *) echo "::error::Nieznany plan: $PLAN"; exit 1 ;;
  esac
done

if [ -n "$NOTE" ]; then
  gh workflow run "$WORKFLOW" --ref "$DEFAULT" -f stage=queue
  echo "::notice::Nowa doba UTC: dzienny limit przebiegów odnowiony, kolejka uruchomiona."
  exit 0
fi
STATE=$(limit line-state --issues "$TMP/stops.json")
STOPPED=$(sed -n 's/^stopped=//p' <<<"$STATE"); EXPIRED=$(sed -n 's/^expired=//p' <<<"$STATE")
if [ "$STOPPED" = true ] || [ -z "$EXPIRED" ]; then
  echo "::notice::Taśmę trzyma /stop albo nie ma limitu po czasie; wznowi ją /start."
  exit 0
fi
# shellcheck disable=SC2086 # numery issue po spacji
RESUMED=$(MESSAGE="Limit subskrypcji odnowiony; taśma wznowiona automatycznie." QUEUE=true \
  bash "$DIR/resume.sh" $EXPIRED)
echo "::notice::Limit subskrypcji odnowiony; wznowione etapy: $RESUMED."
