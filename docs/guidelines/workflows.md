# Wytyczne: workflowy taśmy

Dotyczą `.github/workflows/` i `templates/workflows/`. Każda zmiana tu to zmiana zabezpieczeń fabryki: zatwierdza ją człowiek.

## Uprawnienia

- Job z Claude ma tylko prawo odczytu, a repo bez poświadczeń git. Zwraca JSON albo patch jako artefakt.
- Zapisy (etykiety, komentarze, commity, issue) robi osobny job bez Claude, po sprawdzeniu wyjścia schematem z `scripts/agents/output.ts`.
- Uprawnienia z workflowu projektu są sufitem: job bierze z nich tylko swoje minimum, wpisane w `permissions` joba.
- Przy `pull_request_target` job nie pobiera kodu PR i nie uruchamia Claude. Dotyczy to dziennika, kolejki i galerii zrzutów.
- Na taśmę wchodzą tylko zdarzenia od właściciela, zaufanych kont (`trusted`) i workflowów fabryki.

## Etapy

- Etapy łączy `workflow_dispatch`; etap uruchamia następny sam, bo zdarzenia od `GITHUB_TOKEN` nie uruchamiają workflowów.
- Wynik etapu sprawdzaj warunkiem „nie sukces”, a nie `failure()` ani `cancelled()`: job bez runnera nie daje żadnego z nich.
- Artefakty mają `retention-days: 1`, bo przekazują dane tylko w jednym przebiegu.
- Każde miejsce, które dodaje etykietę `blocked`, dopisuje blok `factory:blocked-reason` tym samym filtrem `jq`.

## Logika

- Logika siedzi w skryptach TypeScriptu (`scripts/workflow/cli.ts`) z testami, a YAML tylko wywołuje skrypt i zapisuje wynik. Dłuższy blok `bash` z decyzjami to sygnał, że należy do skryptu.
- Teksty dla właściciela w komentarzach są po polsku i krótkie, bo czyta je na telefonie.

## Testy

- Zasady z tego pliku pilnuje `scripts/workflow/workflows.test.ts` na samych plikach YAML. Nowa zasada bezpieczeństwa dostaje tam test.
