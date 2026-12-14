## Fabryka

Zmiany w tym repo robi taśma fabryki: issue z etykietą `ready` → plan → PR z gałęzi `factory/*` → recenzja → ocena ryzyka.

Gdy ktoś opisuje pomysł albo zmianę („mam pomysł”, „chcę, żeby…”, „dodaj…”), użyj skilla `spec-writer`: zapytaj, czy zapisać to jako notatkę (issue z etykietą `idea`), czy robicie spec. Issue zakładasz bez etykiety `ready`, bo ta uruchamia taśmę; dodajesz ją dopiero, gdy właściciel zgodzi się na start. Nie implementuj sam w tej sesji, chyba że właściciel wprost o to poprosi.

Gdy właściciel dyskutuje w sesji spec albo plan zadania taśmy, wynik zapisujesz w GitHubie, bo taśma widzi tylko GitHub: zmianę wymagań w specu issue (za zgodą właściciela, z jego wiadomością w bloku „Wiadomość właściciela”), a uwagę do planu jako komentarz `/plan <uwaga>` w issue, po którym planer zrobi nowy plan. Ustalenie, które zostaje tylko w rozmowie, dla taśmy nie istnieje.

Przed pracą na ścieżkach z wytycznych przeczytaj je: pliki projektu z `guidelines` w `factory.yml` i wytyczne typu projektu z fabryki w `.claude/factory/guidelines/` dla presetów z `extends` (np. `web-mockups.md` dla `web`: makiety i Design System). Wytyczne projektu mają pierwszeństwo.

Gdy właściciel pracuje w sesji nad Design Systemem („robimy Design System”), zacznij od listy otwartych issue z etykietą `design-system`: to elementy wyglądu, które czekają na dodanie w Claude Design. Sesja backlogu je pomija.

Gdy właściciel chce zrobić spece z wielu notatek naraz („sesja backlogu”), użyj spec-writera w trybie sesji backlogu: najpierw lista notatek i pytanie, które pominąć.

Wątek Claude (sesja Claude Code, rozmowa) podajesz w repo tylko identyfikatorem, np. `session_01…`, bez linku: w commitach, opisach PR, issue i komentarzach, także w stopce z atrybucją.
