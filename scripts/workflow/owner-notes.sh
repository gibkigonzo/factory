#!/usr/bin/env bash
# Polecenia właściciela i kont zaufanych z komentarzy, od najstarszego, jako Markdown dla agentów:
# /change z PR dla recenzentów i oceniacza, /plan z issue dla planera i recenzentów. To decyzje ważniejsze od specu.
#
# Użycie: owner-notes.sh ",właściciel,konto," komentarze-pr.jsonl=change [komentarze-issue.jsonl=plan ...] > owner.md
# Plik to linie {login, body, created_at} z gh api. Liczy się komenda w pierwszej linii komentarza, bez wielkości liter.
set -euo pipefail
TRUSTED=$1
shift
for pair in "$@"; do
  FILE=${pair%=*}
  COMMANDS=${pair##*=}
  if ! [[ "$COMMANDS" =~ ^[a-z]+(,[a-z]+)*$ ]]; then echo "owner-notes: zła lista komend: $COMMANDS" >&2; exit 2; fi
  [ -s "$FILE" ] || continue
  jq -c --arg trusted "$TRUSTED" --arg re "^\\s*/(${COMMANDS//,/|})([\\s:,.!]|$)" \
    'select(.login as $login | ($trusted | contains("," + $login + ",")) and (.body | split("\n")[0] | test($re; "i")))' "$FILE"
done | jq -rs 'sort_by(.created_at) | map("### " + (.created_at | sub("T"; " ") | sub(":[0-9]{2}Z$"; " UTC")) + "\n\n" + .body) | join("\n\n")'
