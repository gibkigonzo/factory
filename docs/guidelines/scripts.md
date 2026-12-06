# Wytyczne: skrypty fabryki

Dotyczą `scripts/`: kontraktu, reguł ryzyka, kolejki, pętli poprawek, dziennika i pomocników workflowów.

## Kod

- TypeScript uruchamiany wprost przez Node (22.18+, usuwanie typów): bez kroku budowania, importy z rozszerzeniem `.ts`, tylko składnia, którą Node usuwa (bez `enum` i `namespace`). Typy sprawdza `npm run typecheck`.
- Skrypt jest deterministyczny: ten sam wejściowy stan daje ten sam wynik. O poziomie ryzyka, kolejce i merge'u nie decyduje model.
- Nazwy w kodzie po angielsku, komentarze i teksty dla właściciela po polsku.
- Zależności npm tylko wtedy, gdy Node ich nie zastąpi; wersje dokładne.

## Formaty

- Bloki w komentarzach (`<!-- factory:… -->`) czytane spoza taśmy są kontraktem opisanym w README („Formaty dla narzędzi”). Zmiana bloku to zmiana README i testu w tym samym PR, a starszy format parser czyta dalej.
- Dane z komentarzy zawsze waliduj: blok bez znacznika, od innego konta niż `github-actions[bot]` albo z nieznaną wartością jest odrzucany.
- JSON w komentarzu zapisuj bez `<` i `>` (`<`, `>`), żeby nie zamknął komentarza HTML.

## Testy

- Testy leżą obok kodu (`*.test.ts`) i używają `node:test`. Uruchamia je `npm test`, bez sieci.
- Dane z GitHuba w testach to małe pliki JSON w katalogu tymczasowym, w kształcie odpowiedzi `gh`.
- Nazwy testów po polsku opisują zachowanie, a przy lekcji z projektu test mówi, czego pilnuje.
