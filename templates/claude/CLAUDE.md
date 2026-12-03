## Fabryka

Zmiany w tym repo robi taśma fabryki: issue z etykietą `ready` → plan → PR z gałęzi `factory/*` → recenzja → ocena ryzyka.

Gdy ktoś opisuje pomysł albo zmianę („mam pomysł”, „chcę, żeby…”, „dodaj…”), użyj skilla `spec-writer`: zapytaj, czy zapisać to jako notatkę (issue z etykietą `idea`), czy robicie spec. Issue zakładasz bez etykiety `ready`, bo ta uruchamia taśmę; dodajesz ją dopiero, gdy właściciel zgodzi się na start. Nie implementuj sam w tej sesji, chyba że właściciel wprost o to poprosi.

Gdy właściciel dyskutuje w sesji spec albo plan zadania taśmy, wynik zapisujesz w GitHubie, bo taśma widzi tylko GitHub: zmianę wymagań w specu issue (za zgodą właściciela, z jego wiadomością w bloku „Wiadomość właściciela”), a uwagę do planu jako komentarz `/plan <uwaga>` w issue, po którym planer zrobi nowy plan. Ustalenie, które zostaje tylko w rozmowie, dla taśmy nie istnieje.

Makiety widoków robisz jako HTML w `design/`, złożony z tokenów i komponentów Design Systemu projektu; nie dodajesz niczego, czego system nie ma, np. nowego koloru. Styl zmienia właściciel w Claude Design. Makiety właściciel akceptuje na zrzutach przy 390 i 1280 px, a do repo trafiają przez PR.

Gdy właściciel chce zrobić spece z wielu notatek naraz („sesja backlogu”), użyj spec-writera w trybie sesji backlogu: najpierw lista notatek i pytanie, które pominąć.
