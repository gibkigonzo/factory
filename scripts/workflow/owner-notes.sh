#!/usr/bin/env bash
# Rozmowa z właścicielem jako Markdown dla agentów, od najstarszego wpisu: jego polecenia i odpowiedzi
# (/change z PR, /plan z issue) od właściciela i kont zaufanych, a przy `ask` także pytania taśmy (planera albo
# implementera) z opcjami. Bez pytań odpowiedź „/plan A” nic nie znaczy (lekcja z aplikacji: planer nie widział
# pytania implementera i odczytał „A” jako opcję z innej sprawy). Pytania trafiają do pliku tylko wtedy, gdy jest
# choć jedno polecenie właściciela; same pytania bez odpowiedzi nie są rozmową.
#
# Użycie: owner-notes.sh ",właściciel,konto," komentarze-pr.jsonl=change [komentarze-issue.jsonl=plan,ask ...] > owner.md
# Plik to linie {login, body, created_at} z gh api. Komenda liczy się w pierwszej linii komentarza, bez wielkości liter.
set -euo pipefail
TRUSTED=$1
shift
for pair in "$@"; do
  FILE=${pair%=*}
  KINDS=${pair##*=}
  if ! [[ "$KINDS" =~ ^[a-z]+(,[a-z]+)*$ ]]; then echo "owner-notes: zła lista komend: $KINDS" >&2; exit 2; fi
  [ -s "$FILE" ] || continue
  COMMANDS=$(tr ',' '\n' <<<"$KINDS" | grep -vx ask | paste -sd '|' -)
  ASK=$(tr ',' '\n' <<<"$KINDS" | grep -qx ask && echo true || echo false)
  jq -c --arg trusted "$TRUSTED" --arg re "^\\s*/(${COMMANDS:-(?!)})([\\s:,.!]|$)" --argjson ask "$ASK" '
    if .login as $login | ($trusted | contains("," + $login + ",")) and (.body | split("\n")[0] | test($re; "i")) then
      {created_at, kind: "owner", body}
    elif $ask and .login == "github-actions[bot]" then
      (.body | capture("(?<q>\\*\\*Pytani[ea] do Ciebie:\\*\\*[\\s\\S]*?Odpowiedz komentarzem[^\\n]*)")? // empty) as $m
      | {created_at, kind: "ask", body: $m.q}
    else empty end' "$FILE"
done | jq -rs '
  if any(.[]; .kind == "owner") then
    sort_by(.created_at)
    | map("### " + (.created_at | sub("T"; " ") | sub(":[0-9]{2}Z$"; " UTC")) + (if .kind == "ask" then " · pytanie taśmy" else "" end) + "\n\n" + .body)
    | join("\n\n")
  else "" end'
