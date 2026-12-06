# Makiety i Design System

- Styl projektu (kolory, typografia, odstępy, komponenty z wytycznymi) to Design System w Claude Design. Zmienia go właściciel; zmiana idzie najpierw do systemu, potem do motywu w repo.
- Makiety widoków to HTML w `design/`, złożony z tokenów i komponentów systemu. Makieta nie dodaje niczego, czego system nie ma, np. nowego koloru.
- Gdy makieta potrzebuje czegoś, czego system nie ma (np. obrysu karty albo wariantu odznaki), najpierw zmiana w Design Systemie, a dopiero potem makieta. PR z makietą wymienia w opisie każdy nowy element wyglądu i jego miejsce w systemie. Wariant wspólnego komponentu w kodzie powstaje tylko wtedy, gdy ma go system.
- Element do dodania w Design Systemie zapisujesz jako issue z etykietą `design-system` (bez `idea` i bez `ready`): co, skąd i gdzie w systemie. Takie notatki zakłada też fabryka po merge'u PR z nowymi elementami wyglądu. Gdy właściciel pracuje w sesji nad Design Systemem, zacznij od listy otwartych notatek `design-system`. Po zmianie w systemie załóż zadanie zgrania motywu i makiet z systemem i zamknij notatkę z linkiem do niego.
- Makiety właściciel akceptuje na zrzutach przy 390 i 1280 px, a do repo trafiają przez PR.
- Ekran ma wyglądać jak jego makieta. „Agent może zmienić” w specu dotyczy tylko tego, czego makieta nie pokazuje.
