# Factory — instrukcje dla Claude

Factory to generyczna fabryka oprogramowania oparta na Claude Code, dla stron WWW i gier w Godot. Opis dla ludzi jest w [README.md](README.md).

## Źródło prawdy

- Źródłem prawdy jest prywatny dokument projektowy właściciela w Claude Docs. Link jest w `CLAUDE.local.md`, który nie trafia do repo. Czytaj dokument narzędziami docs, nie przez WebFetch.
- Gdy repo i dokument się rozjeżdżają, zapytaj użytkownika, które jest aktualne. Dokumentu nie zmieniaj bez jego zgody.

## Prywatność (repo jest publiczne)

- Nie umieszczaj w repo linków do prywatnych dokumentów, rozmów ani artefaktów Claude.
- Wątek Claude (sesja Claude Code, rozmowa) podajesz tylko identyfikatorem, np. `session_01…`, bez linku. Dotyczy commitów, opisów PR, issue i komentarzy, także stopki z atrybucją.
- Nie podawaj nazw, ścieżek ani szczegółów prywatnych projektów właściciela. Pisz generycznie, jakiego typu jest projekt, np. „aplikacja webowa z danymi użytkownika” albo „gra w Godot”.
- Dotyczy to też commitów, issue, PR i komentarzy.

## Zasady pracy

- Z użytkownikiem rozmawiaj po polsku.
- Commit, push i wszystko, co publiczne (repo, issue, PR), rób dopiero po zgodzie użytkownika.
- Prawie każda zmiana w tym repo należy do strefy bramek fabryki, czyli jest High. Fabryka niczego nie scala: każdy PR scala właściciel.
- Fabryka nie zmienia własnych zabezpieczeń: workflowów, uprawnień, hooków ani konfiguracji. Każdą taką zmianę zatwierdza człowiek.
- Nie scalaj PR-ów, także przez `merge_pull_request` z konektora GitHub, nawet jeśli masz do tego uprawnienia.
- Wszystkie progi to wartości startowe do kalibracji na danych z dziennika.
- Prywatne projekty właściciela wymienione w `CLAUDE.local.md` służą tylko jako materiał do analizy. Niczego w nich nie zmieniaj. Zakaz nie dotyczy repo testowego fabryki (piaskownicy) ani projektów, które właściciel podłączył do taśmy, np. pilota: w nich fabryka i Claude zakładają i zmieniają issue oraz PR-y.
- `factory-init`: przebieg jest w `skills/factory-init`. Zmiany przebiegu ustalamy razem z użytkownikiem; nie projektuj ich sam.

## Gdzie co jest

- Jak taśma działa i formaty dla narzędzi: [README.md](README.md).
- Decyzje, ich powody i odrzucone opcje: [docs/decisions.md](docs/decisions.md). Nową decyzję dopisz do sekcji jej tematu z datą; nie dopisuj jej tutaj.
- Wytyczne, które czytasz przed pracą na tych ścieżkach:

| Plik | Czego dotyczy |
| --- | --- |
| [docs/guidelines/workflows.md](docs/guidelines/workflows.md) | `.github/workflows/`, `templates/workflows/`: uprawnienia, etapy, testy YAML |
| [docs/guidelines/scripts.md](docs/guidelines/scripts.md) | `scripts/`: TypeScript bez budowania, determinizm, formaty, testy |

- Reguły dla sesji w projektach: `templates/claude/CLAUDE.md`; instrukcje typu projektu: `guidelines` w presetach (`presets/`, pliki w `presets/guidelines/`).

## Otwarte pytania

Są na końcu [docs/decisions.md](docs/decisions.md).
