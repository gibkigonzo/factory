# Decyzje fabryki

Jak taśma działa, opisuje [README](../README.md). Tu są decyzje, ich powody i odrzucone opcje, od najstarszego tematu. Nowa decyzja trafia do sekcji swojego tematu z datą.

## Ryzyko (5 i 14 listopada, 6 grudnia 2026)

- Poziom zmiany to najwyższy wynik z pięciu reguł: strefy, zachowanie i odwracalność (LLM, tylko w górę), brak testów, rozmiar, dowody. Progi są w `base`.
- Poziomy są trzy: Low, Medium i High (6 grudnia 2026). Fabryka niczego nie scala: każdy PR scala właściciel, a poziom mówi mu, ile uwagi wymaga zmiana (Low szybki przegląd, Medium uważne przejrzenie, High dokładne sprawdzenie). Medium dają strefa `shared`, ścieżka spoza mapy stref, brak oceny oceniacza, brak testów strefy, rozmiar ponad próg Low i słabsze braki dowodów (uwaga `medium`, brak dowodu kryterium, niska pewność recenzenta). 400 linii / 15 plików to próg podziału (`risk.size.split`).
- Powód: automerge Low okazał się nieosiągalny dla aplikacji, w której prawie każdy PR dotyka stref High (w pilocie aplikacji strefy dały High w 24 z 25 PR), a dwa poziomy nie odróżniały zmiany we wspólnej logice od zmiany w bezpieczeństwie. Odrzucone: dalsze strojenie stref pod automerge (fabryka uczyłaby się omijać własne strefy).
- Historia: Medium z oknem weta 24 h usunęliśmy 14 listopada, bo okno łatwo przegapić (w pilocie 2 z 10 werdyktów Medium wymagały `/change`); dzisiejsze Medium nie ma okna weta ani merge'u. `/veto` odpowiada, że okna nie ma.

## Dystrybucja (8 listopada 2026)

- Cel: jak najmniej obsługi. Projekt ma tylko `factory.yml`, regułę w `CLAUDE.md` i cienki workflow z jednym jobem `uses: gibkigonzo/factory/.github/workflows/pipeline.yml@<wersja>`. Etapy, skille, presety i skrypty przychodzą z fabryki w tej wersji, a uprawnienia projektu są sufitem taśmy. Każde ręczne kopiowanie to etap przejściowy.
- Projekty używają `@main`; po stabilizacji tag `v1` (zmiany zgodne same, niezgodne w `v2`).
- Repo jest też marketplace'em pluginu do pracy lokalnej; taśma go nie potrzebuje.
- Skille i reguły dla sesji Claude Code projekt dostaje z hooka startu sesji (21 listopada 2026), bez kopii w repo: przy 30 projektach każda zmiana skilla to byłoby 30 ręcznych kopii. Hook (`templates/claude/hooks/factory.sh`, ten sam w każdym projekcie) pobiera z fabryki w wersji `factory_ref` z workflowu skille z `templates/claude/session-skills.txt` i reguły z `templates/claude/CLAUDE.md`, a git pomija kopie lokalnie. Z fabryki nie uruchamia kodu, kopiuje tylko Markdown. Sprawdzone w sesji w chmurze na piaskownicy. Odrzucone: skill wgrany na konto claude.ai (za mocne powiązanie z kontem i bez wersji projektu) i automatyczny PR z kopią (przy każdej zmianie PR High w każdym projekcie).

## Godot w CI

- Workflow instaluje przypiętą wersję edytora i szablony eksportu na runnerze Ubuntu, zanim uruchomi `claude-code-action` z `--allowedTools "Bash(godot:*)"`.
- `--headless` nie renderuje obrazu; zrzuty wymagają `xvfb-run` z rendererem `opengl3`.
- Playtestu w taśmie nie ma (6 grudnia 2026). Agent sprawdza, czy zmiana działa, uruchamiając grę bez okna: zrzuty ekranu przez `xvfb-run` i logi z gry. Właściciel gra w wersję z `main`, którą jego serwer udostępnia po każdym merge'u, a uwagi zgłasza jak każde inne zadanie. Odrzucone: bramka playtestu przed merge'em (blokuje taśmę na czas właściciela, a wersja z `main` daje to samo bez czekania).

## Praca z telefonu

- Każdy krok właściciela (spec, akceptacja, przegląd i merge PR, zatrzymanie i wznowienie taśmy) musi dać się zrobić z telefonu, bez komputera. Taśma działa na GitHub Actions, a komendy idą z GitHub Mobile; wielkość liter nie ma znaczenia, a na nieznaną komendę taśma odpowiada.
- Issue z aplikacji Claude zakłada oficjalny serwer MCP GitHuba jako konektor claude.ai, także w zwykłym czacie (sprawdzone w #3). Konektor łączy się przez własną aplikację GitHub, która musi mieć repo w instalacji, inaczej zapis kończy się 403.

## Kontrakt projektu (6 listopada 2026)

- Warstwy: `base` → presety z `extends` → `factory.yml`. Listy się sumują, pojedyncze wartości nadpisuje późniejsza warstwa. Schemat jest w `scripts/config/spec.ts`.
- Projekt nie zmienia progów z `base`; może dodać wyjątek od bramki jakości dla ścieżki, zawsze z powodem.
- Strefa z `factory.yml` projektu wygrywa ze strefą z presetu, także niższą (6 grudnia 2026), bo preset zna typ projektu, a nie jego układ. Warunki: wzorzec projektu co najmniej tak konkretny jak wzorzec presetu (liczba segmentów bez `*` i `?`), a strefy `factory` i `security` tylko w górę. Każde zastąpienie widać w raporcie ryzyka, a zmiana `factory.yml` i tak jest High. Lekcja z aplikacji: wpis `src/lib/**` w `code` nic nie zmieniał, bo preset `web` daje tej ścieżce `shared`, a z sumy list wygrywał wyższy poziom. Odrzucone: usunięcie presetu `web` z aplikacji (trzeba by przepisać jego pozostałe wpisy ręcznie).
- Koszt pilnuje `daily_runs`, dzienny limit przebiegów z Claude (plan, implementacja, recenzja). Nowe zadanie ponad limit czeka do jutra; rundy poprawek otwartego PR limitu nie sprawdzają.

## Perspektywy i modele (7 listopada 2026)

- Pięć perspektyw z `base` ocenia każdy PR. Dodatkowe (z katalogu fabryki albo `.factory/perspectives/`) projekt włącza w `reviewers.extra`; perspektywa z `paths` albo `zones` ocenia tylko zmiany, których dotyczy.
- Najpierw tanie strażniki deterministyczne w CI (rozmiar paczki, Lighthouse, axe), recenzent LLM dopiero wtedy, gdy projekt go potrzebuje.
- Sekcja `models` ustawia model na każdym etapie; wartości startowe są w `base`.
- Wysiłek (`effort`) i doradca (`advisor`) to opcje projektu bez wartości w `base` (29 listopada 2026): wzór z zespołu modeli, w którym silny model planuje na wysokim wysiłku, rutyna idzie na średnim, a doradca odzywa się przed planem, przy powtarzającym się błędzie i przed końcem. Najpierw eksperyment na pilocie z pomiarem rund i kosztu w dzienniku. Doradca jest eksperymentalny w Claude Code, więc ponowna próba sesji rusza bez niego.

## Taśma w GitHub Actions (7 listopada 2026)

- Claude działa w jobach tylko z prawem odczytu i zwraca JSON albo patch. Zapisy robią osobne joby bez Claude.
- Etapy łączy `workflow_dispatch`. Zmiany podpisuje `github-actions[bot]`; własna aplikacja GitHub fabryki przyjdzie, gdy będzie potrzebna.
- `runs-on` jest ustawieniem: VPS właściciela podłączymy później jako self-hosted runner, tylko dla repo prywatnych.
- Kod projektu buduje `runs_on` (implementer i CI), a planer, recenzenci i oceniacz ryzyka mogą działać na `agents_runs_on`. Aplikacja na macOS i Androida buduje się w taśmie na Linuksie (z Android SDK i NDK runnera), a macOS zostaje dla workflowu wydania (3 grudnia 2026). Lekcja z aplikacji: w dwa dni runner macOS cztery razy nie został przydzielony w 15 minut, więc implementacja i CI recenzji były anulowane i PR stał bez werdyktu. Koszt: clippy w taśmie nie kompiluje kodu tylko dla macOS (`cfg(target_os = "macos")`).
- Etap anulowany przez GitHub, zwykle bez runnera, taśma ponawia raz sama, a przy drugim anulowaniu zgłasza blokadę w issue i PR (2 grudnia 2026). Lekcja z aplikacji: na macOS działa jeden job naraz, a czekający dłużej niż 15 minut GitHub anuluje, więc przy kilku zadaniach naraz drugie przepadało bez śladu. Warunek łapie każdy wynik etapu poza sukcesem, bo job, który nie dostał runnera, nie daje ani `failure`, ani `cancelled`: przepuściły go po kolei `failure() || cancelled()` i porównanie z `cancelled`.
- Repo publiczne potrzebuje polityki zdarzeń Actions dla workflowu taśmy (3 grudnia 2026). Od 2 grudnia GitHub domyślnie blokuje `pull_request_target` w repo publicznych; przebieg kończy się `startup_failure` bez komunikatu na stronie przebiegu, a po merge'u nie ruszały dziennik, kolejka i przegląd architektury. Taśma przy tym zdarzeniu nie pobiera kodu PR, więc zgoda jest bezpieczna. Ograniczenia aktorów nie ustawiamy, bo etapy uruchamiają konto właściciela i `github-actions[bot]`. Odrzucone: przejście na `pull_request` (workflow z gałęzi PR, czyli PR mógłby zmienić własną taśmę).
- Artefakty żyją 1 dzień (29 listopada 2026), bo przekazują dane tylko między jobami jednego przebiegu. Lekcja z pilota: zrzuty z domyślnych 90 dni retencji zapełniły limit miejsca konta na artefakty (ok. 1 GB) i dzienny przebieg padł.

## Dziennik (7 listopada, 6 grudnia 2026)

- Po każdej ocenie ryzyka taśma dodaje w PR nowy komentarz „Gotowe do Twojej decyzji” z poziomem i najważniejszym powodem (`factory:ready-data`), bo powiadomienie mówi właścicielowi, że PR czeka, a blok niesie zużycie rundy dla dziennika.
- Dziennik to przypięte issue „Dziennik taśmy”, odświeżane po ocenie, po zamknięciu PR fabryki i raz dziennie: rozkład poziomów, rundy, czas od `ready` do merge'u, koszt i problemy taśmy. Statystyki wszystkich zadań, także bez PR, trafiają do `journal.csv` i `journal.json` na gałęzi `factory-journal`.
- Tryb cienia (7 listopada – 6 grudnia 2026) zakończył się razem z automerge'em: znikły reakcje 👍/👎, Bramki 1 i 2, Etapy i sekcja `shadow` w `base`. Dawne komentarze `factory:shadow` dziennik czyta dalej jako zwykłe oceny. Lekcja: zgodność werdyktów mierzyła model, który miał scalać, a gdy scalania nie ma, zostaje tylko pytanie, ile uwagi zmiana wymaga.

## Spec (7, 11 i 12 listopada 2026)

- Spec powstaje w sesji Claude Code na repo projektu (z telefonu: zakładka Code). Skill i regułę z `templates/claude/CLAUDE.md` sesja dostaje z hooka startu; bez reguły sesja od razu implementuje. ZIP do zwykłego czatu (`npm run skill:zip`) to opcja.
- Spec-writer najpierw pyta „notatka czy spec?”. Notatka to issue z etykietą `idea`. Spec trafia do issue bez `ready`, a `ready` spec-writer dodaje dopiero na zgodę właściciela. Każde issue ma blok „Wiadomość właściciela” z oryginałem; spec ma pierwszeństwo.
- Pytania w rundach: najwyżej 5 w wiadomości, kolejna runda tylko o to, co otworzyły odpowiedzi. Po 3 rundach z otwartymi decyzjami spec-writer proponuje podział.
- Taśma planuje tylko issue ze specem (sekcje w `SPEC_SECTIONS`). `/split` na notatce działa, a na zadaniu w toku odpowiada „za późno”. Issue zakłada konto właściciela, więc strażnik taśmy je przepuszcza.

## Dyskusja o specu i planie (29 listopada 2026)

- Dyskusja w Claude Code, decyzja w GitHubie: agenci taśmy widzą tylko GitHub, więc ustalenie z rozmowy trafia do specu (za zgodą właściciela) albo do komentarza `/plan`.
- Plan uzasadnia decyzje (`decisions`: wybór, powód, odrzucone opcje), a plan z nowymi pakietami bez decyzji nie przechodzi sprawdzenia. Lekcja z aplikacji: planer wybrał starszą wersję skrzyni bez magazynu dla Androida, a plan nie mówił dlaczego.
- Decyzja właściciela to pytanie w issue z opcjami i rekomendacją (`blocked` + `question`), a nie sama blokada; inne zadania idą dalej. Pytanie dotyczy tylko zadania i produktu; brak uprawnienia czy narzędzia to problem taśmy. Implementer czyta źródła zależności spoza repo (`read_dirs`, np. z presetu `rust`), bo API pakietów nowszych niż wiedza modelu sprawdza w kodzie. Wzór: fabryka agentów, w której agent nie pyta na czacie, tylko w zgłoszeniu.
- `/plan <uwaga>` działa, gdy plan czeka. Planer czyta rozmowę z issue: pytania taśmy i wszystkie `/plan`, od najstarszego (lekcja z aplikacji: bez pytania planer odczytał „/plan A” jako opcję z innej sprawy). Odpowiada na każdą uwagę w `replies`, a recenzenci i oceniacz dostają je razem z `/change`. Plan, który od razu trafia do implementera, poprawia `/change` w PR.

## Projektowanie zadań (3 grudnia 2026)

- Decyzja zapada tam, gdzie jest już konkretna. Architekturę ogólną (warstwy, granice, gdzie co leży) ustala `factory-init`. Model danych ustala sesja backlogu dla paczki: spec-writer proponuje encje, relacje i źródło prawdy, właściciel zatwierdza je z paczką, a pierwsze zadanie dopisuje je do `CLAUDE.md`. Nowa encja albo moduł zgodne ze specem trafiają do `CLAUDE.md` w tym samym PR, a zmiana modelu albo granic modułów, której spec nie przesądza, to pytanie w planie.
- Planer rozpisuje każde kryterium na 1–4 przypadki testowe (sytuacja → wynik), implementer zaczyna od nich, a recenzent testów je rozlicza. Lekcja z aplikacji: nieprecyzyjne kryteria („6 px poza każdą krawędzią” przy przyciskach 8 px od siebie, dostępność `/plan`) wychodziły dopiero w trzeciej rundzie poprawek.
- Projekt rozwiązania wynika ze specu i konwencji, a nie z progu Low (6 grudnia 2026). Planer celuje w Low tylko zakresem zmiany; obejście strefy (kopia zamiast wspólnego komponentu) to błąd planu, a `maintainability` zgłasza je jako `medium`. Inaczej fabryka uczyłaby się omijać własne strefy: poziom ryzyka ma opisywać zmianę, a nie nią sterować. Lekcja z aplikacji: planer karty ryzyka odrzucił wspólną odznakę z `CLAUDE.md` projektu, „bo `src/components/**` podniósłby zadanie do High”.
- Odrzucone: model danych i mapa modułów w `factory-init` (na starcie projektu to spekulacja, z którą walczą kolejne zadania) i testy zatwierdzane przez właściciela przed kodem (za ciężkie na telefon).

## Koszt (7 listopada 2026)

- Każdy etap z Claude zapisuje zużycie; dziennik pokazuje koszt na PR, etap i recenzenta, także zablokowanych zadań i rund bez werdyktu.
- Agenci piszą zwięźle: werdykt najwyżej 2 zdania i 5 uwag, plan i opis PR bez powtarzania specu. Teksty dla właściciela są po polsku.
- O angielskich instrukcjach (skille, perspektywy, protokół) decydujemy po 5–10 PR pilota, na podstawie pomiaru.

## Pilot (6 listopada 2026)

- `claude-code-action` loguje się subskrypcją: sekret `CLAUDE_CODE_OAUTH_TOKEN` dodaje właściciel.
- Pilot to strona WWW: fabryka odtwarza w Nuxt układ i wygląd istniejącej strony osoby trzeciej, z lorem ipsum i placeholderami. Godot jest drugim projektem.

## factory-init (8 listopada 2026)

- Sesja z AI ustala konwencje projektu (w `CLAUDE.md` i `factory.yml`), zanim taśma dostanie pierwsze zadanie. Pytania agent dobiera do typu projektu: dla frontendu style, tokeny wyglądu, wspólne elementy i semantykę HTML (13 listopada), dla gry nazwy i strukturę scen.
- Lekcja z pilota: bez spisanych konwencji agent sam wybrał styl kodu, a recenzent nie miał czego pilnować.
- Pierwsza sesja (15 listopada, aplikacja desktopowa i mobilna) dała skill `skills/factory-init`: pięć rund po najwyżej 5 pytań z rekomendacją i realnymi alternatywami, szkic `CLAUDE.md` i `factory.yml` po każdej rundzie, szkielet pustego repo z oficjalnych generatorów i commit dopiero po zgodzie. Lekcja: framework frontu ustala się w rundzie 1 razem z narzędziem do makiet; zmiana po rundach kosztowała odbudowę szkieletu.

## Kolejka i pętla poprawek (8–14 listopada 2026)

- Zadania ze wspólnymi plikami (z planu i z otwartego PR) nie idą równolegle: drugie czeka z `queued`, tak jak zadanie ponad `wip_limit`. Testy spoza ścieżek strefy liczą się dla niej przez `zone_tests`.
- Czerwone CI albo `request_changes` odsyła PR do implementera, do `risk.max_review_rounds` rund; werdykt powstaje po pętli. Po każdej poprawce cały panel ocenia PR od nowa, a nie tylko perspektywy z uwagami: dokładniej, choć drożej (14 listopada 2026). Rundy po `/change` (`factory:change-N`) i rundy konfliktu (`factory:conflict-N`, najwyżej 2 na PR) nie liczą się do limitu.
- Implementer, który nie może dokończyć, zgłasza `blocked`: wtedy nie ma PR ani recenzji. Pliki tymczasowe i pozostałości po debugowaniu usuwa przed oddaniem zmiany (lekcja z pilota: `tmp-dump.spec.ts` został w PR, 14 listopada). Runda bez zmian w plikach jest dopuszczalna z wyjaśnieniem. Zadaniem rundy są uwagi, nie issue od nowa; lekcja z pilota: implementer pominął uwagę właściciela jako „już w main”.
- Uwagi recenzentów nie przepadają (22 listopada 2026). Uwaga `medium` odsyła PR do implementera także przy `approve`, bo protokół opisuje ją jako „do poprawy przed merge'em”, a nierozstrzygnięta daje Medium. Uwagi, które zostały po pętli (zwykle `low`), raport oceny pokazuje. Po merge'u skrypt bez Claude zakłada z uwag `medium` i poważniejszych osobną notatkę `idea` + `follow-up`, a drobiazgi dopisuje do jednej zbiorczej notatki projektu, którą sesja backlogu domyślnie pomija (29 listopada: w dwa dni pięć osobnych notatek, prawie same drobiazgi w testach; wzór: fabryka agentów, w której triaż odrzuca większość zgłoszeń agentów). Lekcja z aplikacji: recenzenci zauważyli lukę w sprawdzaniu uprawnień, ale zatwierdzili PR, a uwaga trafiła tylko do oceniacza ryzyka, więc właściciel sam zakładał zadanie.
- Cytat w uwadze recenzenta liczy się także ze znakiem diffu (`+`, `-`) na początku linii; lekcja z pilota: pięć prawdziwych cytatów ze znakiem `+` skrypt uznał za zmyślone (14 listopada).
- Każdy recenzent dostaje polecenia `/change` właściciela jako decyzje ważniejsze od specu, `ci.json` z końcówką wyjścia komend i wynik porównania zrzutów (`visual.md`). Lekcje z pilota: recenzent specu zgłosił prośbę właściciela jako „spoza specu”, a inny prosił o log, którego implementer nie mógł pokazać. Ręczną zmianę gałęzi PR właściciel też zapisuje jako `/change`.
- Każda runda zaczyna od scalenia gałęzi głównej; konflikty rozwiązuje implementer, a commit scalenia robi job zapisu tym samym SHA. Lekcja z pilota: dwa równoległe PR zmieniły plik dodany w rundzie poprawek, którego strażnik kolizji nie widział.
- Backlog powstaje w paczkach (21 listopada 2026). Pojedyncze spece z natychmiastowym startem robiły z taśmy jedno zadanie naraz, a sprzeczności między specami widać dopiero przy zestawieniu: w jednej sesji 6 speców aplikacji wyszły 3, których recenzent nie złapie, bo porównuje PR z jego własnym specem. Sesja backlogu w spec-writerze bierze wiele notatek (właściciel wyklucza wybrane), sprawdza sprzeczności, zależności i wspólne elementy, a paczkę uruchamia jedna zgoda. Spec może mieć sekcję „Zależy od: #N”; zadanie dostaje plan dopiero, gdy zależności są scalone, a `wip_limit` ma miejsce, żeby plan powstał na aktualnym kodzie. Zwolnione z kolejki zadanie dostaje nowy plan, chyba że właściciel zatwierdził już jego zależności. Rozstrzyganie konfliktów biznesowych przez planera (część zadania i notatka na resztę) czeka na dane z pierwszych paczek.
- Podział zadania zachowuje zależności (5 grudnia 2026). Planer w „Zależy od” podzadania wpisuje tytuł wcześniejszego rodzeństwa, a workflow zakłada podzadania po kolei i podmienia tytuły na numery. Zależność od zadania podzielonego kolejka rozwiązuje przez jego podzadania (sub-issues GitHuba): zadanie czeka, aż wszystkie będą scalone. Lekcja z aplikacji: dwa podziały zostawiły zależności tytułami, więc podzadania ruszyłyby równolegle, a zadanie zależne od podzielonego czekało na nie bez końca.
- Nowe zależności planer wpisuje do planu, właściciel zatwierdza `/approve`, a instaluje je workflow. Implementer nie dostaje komendy instalacji, bo w jego jobie działa token subskrypcji. Projekt może mieć kilka menedżerów pakietów (`dependencies.ecosystems`, np. `cargo` z flagami `features` i `target` dla pakietu tylko jednej platformy); komendy Rusta działają wtedy z `--locked`, bo `cargo build` sam pobrałby skrzynię dopisaną ręcznie do `Cargo.toml` z pominięciem `/approve` (15 listopada).
- Plan, który kończy się startem implementera, sprawdza kolejkę tak samo jak kolejka: blokują go zadania w toku i czekające z niższym numerem, a nie wszystkie czekające (6 grudnia 2026). Lekcja z aplikacji: kolejka wpuściła niższe z dwóch zadań ze wspólnym plikiem, a jego plan stanął na wyższym, które czekało na niższe; budzik co godzinę dawał mu nowy plan bez końca.
- Zadanie z `planned` i `ready` bez PR to nowy plan, a nie zadanie w toku (6 grudnia 2026). Dostaje miejsce w planowaniu, a jego pliki z poprzedniego planu blokują w `queue-admit` tylko zadania z wyższym numerem. Lekcja z aplikacji: kolejka zwolniła naraz dwa zadania ze wspólnymi plikami; planer niższego uznał wyższe za zadanie w toku, a planer wyższego czekał na niższe, więc oba wróciły do kolejki i nic ich już nie zwolniło.
- Luki zakresu nie przepadają (6 grudnia 2026). Recenzent zapisuje w `scope_gaps` element wzorca albo specu, którego PR nie robi i którego nie obejmuje żadne zadanie, a skrypt po merge'u zakłada z niego osobną notatkę `idea` + `follow-up` (waga `medium`, nie zbiorcza notatka z drobiazgami). Luka nie odsyła PR do implementera i nie zmienia poziomu. Lekcja z aplikacji: implementer uznał wiersze karty z makiety za poza zakresem i zgłosił to jako brak wytycznej, a żadne zadanie ich nie obejmowało.

## Jakość całego projektu (15 listopada 2026)

- Recenzent widzi jeden diff, więc powtórzenia narastające przez kilka PR przechodzą. Lekcja z pilota: strzałki karuzeli zbudowane od nowa w dwóch ekranach, po 14 klas, przeszły recenzje i dopiero osobne zadanie wyciągnęło wspólny komponent.
- W każdym PR skrypt (bez Claude) liczy powtórzenia w całym repo: bloki znaczących linii i zestawy klas, także różniące się jedną klasą. `maintainability` dostaje te, które wprowadza PR, i zgłasza je jako uwagę z cytatem.
- Co `quality.architecture_every_prs` scalonych PR fabryki agent `architect` (tylko odczyt) proponuje najwyżej `quality.architecture_max_issues` refaktorów jako notatki `idea` + `refactor`. Propozycje nie blokują PR; issue zakłada skrypt bez powtórek, a koszt trafia do dziennika przez issue „Przegląd architektury”.
- Mechanizm i progi są w fabryce (`base`); projekt daje konwencje w `CLAUDE.md` i wyłącza ścieżki w `quality.ignore`, zawsze z powodem.
- Przegląd architektury szuka też wąskich gardeł kolejki (13 grudnia 2026). Kolejka wpuszcza naraz tylko zadania bez wspólnych plików, więc plik zmieniany przez większość zadań (wspólne dane testowe, jeden plik testów strony, komponent z wieloma odpowiedzialnościami) puszcza taśmę jedno zadanie po drugim. Lekcja z aplikacji: przy limicie 3 zadań naraz szły 1–3, bo prawie każde dotykało tych samych 3 plików. Plan, który czeka na wspólne pliki, niesie blok `factory:queue-wait`, a dziennik liczy z niego czas oczekiwań na plik. Skrypt daje agentowi gorące pliki z ostatnich scalonych PR: oczekiwania z bloków, pary zadań na tym samym pliku w tym samym czasie (liczone wstecz, także sprzed bloku) i liczbę zmian, z rozmiarem pliku. Agent proponuje podział jako notatkę `refactor`. Odrzucone: ręczny refaktor gorących plików w jednym projekcie, bo problem wraca w każdym; łagodniejsza kolejka, która wpuszcza zadania na wspólnych plikach, bo zamienia czekanie na konflikty i nowe plany.

## Wydania (15 listopada 2026)

- Merge to nie wydanie: wydanie zaczyna właściciel komendą `/release` (`patch` domyślnie, `minor` albo `major`), także z telefonu. Fabryka sprawdza konto i uruchamia `.github/workflows/release.yml` projektu z wejściem `bump`; wersję, tag i paczki robi workflow projektu.
- Projekty są trunk-based: `main` to jedyna stała gałąź, a niegotowa funkcja jest ukryta, zamiast czekać na długiej gałęzi.

## Zatrzymanie taśmy (11 i 13 listopada 2026)

- `/stop <powód>` zatrzymuje taśmę jak linka bezpieczeństwa: plan, implementacja, recenzja i kolejka czekają (`factory:paused`), a `/start` je wznawia. Dziennik i komendy działają zawsze.
- Limit subskrypcji zatrzymuje taśmę sam: etap czeka zamiast kończyć się blokadą, issue podaje godzinę resetu, a pierwsze zdarzenie po niej wznawia etapy. Lekcja z pilota: runda poprawek trafiła na limit 5 h i skończyła się blokadą.
- Etap `wake` (4 grudnia 2026): zapis limitu uruchamia przez `workflow_dispatch` job, który śpi do resetu i wznawia taśmę; implementer ponad `daily_runs` uruchamia go do północy UTC. Job żyje najwyżej 6 h, więc dłuższe czekanie (limit tygodniowy) uruchamia etap od nowa, a godzinę czyta przy każdym przebudzeniu z issue limitu. Lekcja z aplikacji: harmonogram GitHuba jest „best effort”, dzienny przegląd przychodził z kilkunastogodzinnym opóźnieniem, a budzik co godzinę (cron `47 * * * *`, 3 grudnia) odpalił dwa razy na dobę. Budzik zostaje jako zapas. Koszt: w repo publicznym zero, w prywatnym do 5,5 h minut runnera Ubuntu na każdy limit. Odrzucone: zaplanowane zadanie Claude (zużywa tę samą subskrypcję i wiąże taśmę z kontem claude.ai) i zewnętrzny cron (token z prawem uruchamiania workflowów w obcej usłudze).
- Agenci zgłaszają problemy taśmy (narzędzia i komendy, nie zadanie) w `line_problem`. Dziennik je zbiera, a decyzja o `/stop` należy do właściciela. Lekcja z pilota: szum ostrzeżenia `vue-tsc` przy kodzie 0 implementer czterokrotnie opisał w założeniach jako błąd.

## Zrzuty ekranu (10 i 12 listopada 2026)

- Projekt podaje w `evidence.screenshots` komendę, która zapisuje `<nazwa>@<szerokość>.png` (wykonanie) i `.ref.png` (wzorzec). Zrzuty robi kod projektu; czerwona komenda nie zatrzymuje recenzji.
- Taśma porównuje piksele z punktem rozgałęzienia. `ux-visual` dostaje tylko zmienione sekcje, a gdy nic się nie zmieniło, werdykt wystawia skrypt. Inni recenzenci dostają tylko wynik porównania, bez obrazów (koszt).
- Galeria w PR to linki, bo GitHub nie pokazuje w komentarzach obrazów z repo prywatnego. Obrazy leżą na gałęzi `factory-screenshots`, a job galerii działa bez Claude i bez kodu PR.
- Wzorzec jest celem także przy kryteriach tylko z wymiarami: widoczna różnica to `high` u `ux-visual`, a „Agent może zmienić” dotyczy tylko tego, czego wzorzec nie pokazuje. Recenzent kolejnej rundy nie żąda odwrotności poprzednich uwag; sąsiednie grubości czcionki to najwyżej `medium`.
- Brak zmian wyglądu dowodzi porównanie taśmy, a nie stały test pikselowy w repo. Lekcja z pilota: wzorce zrzutów całej strony psuły e2e każdego PR ze zmianą wyglądu.
- Później, gdy projekt tego potrzebuje: zrzuty pojedynczych komponentów.

## Wspólne elementy (13 listopada 2026)

- O wspólnych elementach decyduje właściciel w konwencjach projektu; nowy wspólny komponent albo wariant widzi w planie jako „Wspólny element: …”.
- Gdy element nie pasuje, wspólny komponent dostaje wariant zamiast nadpisania w miejscu użycia (`maintainability` zgłasza nadpisanie jako `medium`). Przycisk to `button`, link to `a`, także gdy na razie nic nie robi; pilnuje tego `accessibility-web`. Lekcja z pilota: `span` udający przycisk, ze wspólną klasą nadpisaną przez `!important`, przeszedł recenzję bez uwag.

## Design System i makiety (1 grudnia 2026)

- Styl projektu z wyglądem (kolory, typografia, odstępy, komponenty z wytycznymi) to Design System w Claude Design. Definiuje go i zmienia właściciel. Zmiana stylu idzie najpierw do systemu, potem do motywu w repo, a makieta nie dodaje niczego, czego system nie ma (np. nowego koloru).
- Widoki to makiety HTML w `design/`, złożone z tokenów i komponentów systemu. Robi je Claude w sesji Claude Code, także z telefonu. Właściciel akceptuje je na zrzutach przy 390 i 1280 px, a do repo trafiają przez PR.
- Makieta nie wychodzi poza system (6 grudnia 2026): nowy element wyglądu najpierw trafia do Design Systemu, a PR z makietą wymienia go z miejscem w systemie; `ux-visual` zgłasza element bez tej informacji jako `medium`, także wariant wspólnego komponentu w kodzie, którego nie ma w makietach ani motywie. Lekcja z aplikacji: makiety ekranu zadania dodały obrysy kart, a implementer zrobił z nich wariant wspólnej karty.
- Notatki `design-system` (6 grudnia 2026): recenzent wpisuje nowe elementy wyglądu w `design_system`, a po merge'u fabryka zakłada z nich issue z etykietą `design-system`, bez `idea` i `ready`. Czyta je sesja z Design Systemem: właściciel dodaje elementy w Claude Design, potem zadanie taśmy zgrywa motyw i makiety. Powód: system zmienia tylko właściciel i tylko na komputerze, więc lista musi czekać w jednym miejscu, a nie w komentarzach PR. Odrzucone: jedna zbiorcza notatka, bo element z PR łatwiej zamknąć osobno.
- Powód: Claude Design działa tylko na komputerze, a każdy krok właściciela ma dać się zrobić z telefonu. Styl zmienia się rzadko, a widoków jest dużo. Lekcja z aplikacji: makiety zrobione bez systemu dodały dwa kolory sygnałowe, których system nie ma.

## Wytyczne projektu (4 grudnia 2026)

- Szczegółowe zasady dla części kodu (wymiary komponentów, pisanie typów) leżą w osobnych plikach, a `CLAUDE.md` tylko do nich odsyła. Projekt wpisuje je w `guidelines` w `factory.yml` (plik, ścieżki i opis), a taśma podaje plik planerowi i implementerowi zawsze, a recenzentom, gdy PR zmienia któryś z plików ze ścieżek. Wytyczne mają pierwszeństwo przed ogólnymi regułami perspektyw.
- Powód: sam odsyłacz w `CLAUDE.md` działa tylko, gdy agent go otworzy, a zasady szczegółowe w `CLAUDE.md` rozdmuchują go dla każdego etapu i rozjeżdżają się z Design Systemem. Lekcja z aplikacji: recenzent dostępności nie zauważył obszaru trafienia przycisku (32 px z `::after` do 44 px), uznał przyciski za za małe, a poprawka podniosła je wbrew makietom. Perspektywa `accessibility-web` liczy teraz obszar trafienia, a nie wymiar widoczny.
- Instrukcje proponuje sama fabryka (5 grudnia 2026). Planer, implementer i recenzenci zgłaszają w `convention_gap` konwencję, której nie znaleźli w `CLAUDE.md` ani w wytycznych, a musieli założyć; taśma zapisuje zgłoszenie w komentarzu. Przegląd architektury co `quality.architecture_every_prs` PR czyta te zgłoszenia, `/change` właściciela i uwagi rund poprawek z ostatnich PR, a skrypt bez Claude zakłada najwyżej `quality.conventions_max_issues` notatek `idea` + `conventions` z gotowym tekstem i plikiem. Agent najpierw szuka zasady w `CLAUDE.md`, w plikach wytycznych i w innych dokumentach projektu: doprecyzowuje istniejącą albo dopisuje ją do pliku, którego zakres obejmuje obszar, a nowy plik z wpisem `guidelines` proponuje dopiero dla obszaru bez pliku i z kilkoma zasadami, żeby wytyczne nie rozpadły się na pliki po jednej zasadzie. Instrukcje wprowadza zwykłe zadanie taśmy po zgodzie właściciela, bo sterują agentami. Lekcja z aplikacji: po błędzie recenzenta dostępności właściciel sam ustalał, gdzie zapisać zasadę celu dotyku. Odrzucone: osobny recenzent instrukcji w każdym PR (koszt w każdym PR, a widzi jeden diff) i podpowiedź przy każdym `/change` (do dodania, jeśli przegląd okresowy okaże się za wolny).

- Wytyczne typu projektu dają presety (6 grudnia 2026): wpis `guidelines` w presecie wskazuje plik w `presets/guidelines/` fabryki. Agenci taśmy dostają jego treść w prompcie (repo fabryki nie mają), sesje Claude Code kopię z hooka startu, a przegląd instrukcji ich nie proponuje, bo zmienia je fabryka. Pierwszy: reguła makiet i Design Systemu przeszła z `templates/claude/CLAUDE.md` do presetu `web`, bo gra w Godot jej nie potrzebuje. Powód: reguły wspólne dla typu projektu kopiowane do `CLAUDE.md` każdego projektu rozjeżdżały się, a w regułach sesji dostawał je każdy projekt. Koszt: projekt dostaje wytyczne presetu w sesjach dopiero po skopiowaniu nowej wersji hooka.

## Formaty dla narzędzi (5 grudnia 2026)

- Powód blokady i nowe zależności z planu mają własne bloki (`factory:blocked-reason`, `factory:plan-data`), opisane w README razem z innymi formatami. Każde miejsce, które dodaje etykietę `blocked`, dopisuje blok; workflowy bez skryptów fabryki składają go tym samym filtrem `jq`, a test pilnuje, że filtr jest jeden.
- Pytanie do właściciela też ma blok (`factory:question`): plan i blokada implementera dopisują go pod tekstem pytania. Lekcja z aplikacji: spec ekranu zadania kazał czytać pytanie „według formatu z README”, a README go nie opisywało.
- Ocena ryzyka ma blok `factory:risk-data` z regułami, powodami i najważniejszym powodem (6 grudnia 2026). Najważniejszy powód wybiera skrypt według stałej reguły, a nie model ani aplikacja, i raport pokazuje go też właścicielowi. Lekcja z aplikacji: planer karty „Ryzyko” wstrzymał plan pytaniem, bo reguły były tylko w Markdownie raportu, a pola z najważniejszym powodem nie było nigdzie.
- Komentarz „Gotowe do Twojej decyzji” ma blok `factory:ready-data` z poziomem, najważniejszym powodem i zużyciem rundy (6 grudnia 2026); zastąpił werdykt trybu cienia (`factory:shadow-data`), który parsery czytają dalej.
- Pełny plan zostaje w bloku JSON komentarza, ale to wyjście agenta, a nie kontrakt. Lekcja z aplikacji: implementer tablicy pominął stopki „nowe zależności: N” i powód blokady z makiety, bo README nie opisywało, skąd je czytać, a powód był tylko wolnym tekstem w kilku różnych komentarzach.

## Otwarte pytania

- Czy routines Claude Code reagują na zdarzenia issues i jakie mają limity?
- Gdzie trafia digest: zbiorcze issue, e-mail czy powiadomienie push?
- Licencja publicznego repo.
