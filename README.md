# Factory

Fabryka do wytwarzania oprogramowania, oparta na Claude Code i GitHub Actions. Zamienia rozmowę o pomyśle w zweryfikowany pull request z oceną ryzyka. Ty decydujesz, co się scala, i robisz to z telefonu.

> **Fabryka niczego nie scala.** Taśma prowadzi zadanie od pomysłu do PR z oceną ryzyka, a merge zawsze należy do Ciebie. Poziom Low, Medium albo High mówi, ile uwagi wymaga zmiana.

## Co potrafi

- **Spec z rozmowy, także z telefonu.** Skill `spec-writer` zapisuje pomysł jako notatkę albo dopytuje w krótkich rundach i zakłada issue z kryteriami akceptacji, które da się sprawdzić maszynowo. Z wielu notatek naraz robi paczkę speców, sprawdzoną pod kątem sprzeczności i zależności.
- **Plan i implementacja.** Planer rozpisuje zmianę, a każde kryterium na przypadki testowe, i uzasadnia decyzje. Gdy wybór należy do Ciebie, pyta w issue z opcjami i rekomendacją. Implementer zaczyna od testów przypadków i oddaje PR albo zgłasza blokadę zamiast połowicznej zmiany.
- **Recenzja i pętla poprawek.** CI uruchamia komendy projektu, a panel perspektyw (poprawność, testy, bezpieczeństwo, utrzymanie, zgodność ze specem i dodatkowe, np. wygląd) ocenia PR. Uwagi wracają do implementera, do 3 rund.
- **Ocena ryzyka.** Deterministyczne reguły i ocena modelu, która może poziom tylko podnieść. Wynik: **Low** (wystarczy szybki przegląd), **Medium** (warto przejrzeć uważnie) albo **High** (wymaga dokładnego sprawdzenia), z raportem czytelnym na telefonie.
- **Dziennik.** Przypięte issue pokazuje rozkład poziomów, rundy, czas do merge'u, koszt i problemy taśmy.
- **Wygląd według wzorca.** Styl projektu żyje w Design Systemie w Claude Design, widoki to makiety HTML w repo, a taśma porównuje z nimi zrzuty ekranu.
- **Jakość całego projektu.** Recenzenci widzą powtórzenia, które wprowadza PR, a okresowy przegląd architektury proponuje refaktory i brakujące wytyczne. Uwagi, które zostały po pętli, trafiają do backlogu.
- **Kolejka i odporność.** Zadania ruszają w kolejności zależności i w limicie zadań naraz. Taśmę zatrzymasz jedną komendą, a etap przerwany przez GitHub ponawia sama.
- **Bezpieczeństwo.** Claude działa tylko z prawem odczytu, a zapisy robią skrypty. Nowe pakiety instaluje workflow po Twojej zgodzie.

**Nowy projekt** zaczynasz sesją ze skillem `factory-init`: kilka rund pytań z rekomendacjami ustala konwencje w `CLAUDE.md` i `factory.yml`, a przy pustym repo sesja buduje szkielet z oficjalnych generatorów.

## Szybki start

Potrzebujesz repo projektu na GitHubie (w prywatnym taśma zużywa minuty Actions), subskrypcji Claude Pro albo Max, raz komputera z Claude Code do wygenerowania tokenu, a na co dzień telefonu z aplikacją Claude i GitHub Mobile.

1. **Token.** Na komputerze `claude setup-token`, potem w repo projektu: Settings → Secrets and variables → Actions → sekret `CLAUDE_CODE_OAUTH_TOKEN`.
2. **Ustawienia repo.** Settings → Actions → General → Workflow permissions: zaznacz „Allow GitHub Actions to create and approve pull requests”. W repo publicznym dodaj też politykę w Settings → Actions → Policies dla `.github/workflows/factory.yml`: w „Restrict events” zezwól na `issues`, `issue_comment`, `pull_request_target`, `schedule` i `workflow_dispatch`, a „Restrict actors” zostaw wyłączone. Bez niej GitHub blokuje `pull_request_target`, więc dziennik, kolejka i przegląd architektury nie ruszają po zamknięciu PR.
3. **Kontrakt.** Skopiuj [`templates/factory.yml`](templates/factory.yml) do korzenia repo i ustaw presety, komendy CI, strefy i instalację pakietów ([pola](#kontrakt-projektu-factoryyml)). Sprawdź go w klonie fabryki (Node 22.18+): `npm ci && npm run validate -- ścieżka/do/factory.yml`.
4. **Konwencje.** Zapisz w `CLAUDE.md` projektu styl kodu, nazwy i wspólne elementy. Czytają je planer, implementer i recenzenci.
5. **Workflow.** Skopiuj [`templates/workflows/factory.yml`](templates/workflows/factory.yml) do `.github/workflows/factory.yml` i dopisz `.factory/` do `.gitignore` (pliki robocze taśmy).
6. **Sesje Claude Code.** Skopiuj [`templates/claude/hooks/factory.sh`](templates/claude/hooks/factory.sh) do `.claude/hooks/factory.sh` i [`templates/claude/settings.json`](templates/claude/settings.json) do `.claude/settings.json`, a w `CLAUDE.md` projektu napisz, że reguły fabryki dostaje sesja z hooka. Daj aplikacji Claude dostęp do repo (claude.ai → GitHub).

**Pierwsze zadanie:** w aplikacji Claude otwórz zakładkę Code, sesję na repo projektu i napisz „Mam pomysł: …”. Spec-writer dopyta o decyzje, założy issue i na Twoją zgodę doda `ready`. Po kilku minutach w issue jest plan, potem PR z raportem ryzyka i komentarzem „Gotowe do Twojej decyzji”. Postęp widać w Actions → factory.

**Aktualizacje.** Projekt przypina wersję fabryki w workflowie (`@main`, potem tag `v1`). Etapy, skille, presety i skrypty, a także skille i reguły dla sesji Claude Code przychodzą z tej wersji same.

## Na co dzień: etykiety i komendy

| Etykieta w issue | Znaczy |
| --- | --- |
| `idea` | notatka bez specu; z `refactor` albo `conventions` to propozycja refaktoru albo instrukcji z przeglądu architektury, a z `follow-up` uwagi z recenzji |
| `design-system` | element wyglądu do dodania w Design Systemie; czyta je sesja z Design Systemem, nie taśma |
| `ready` | spec gotowy; nadajesz ją Ty, uruchamia taśmę |
| `queued` | czeka w kolejce; ruszy samo |
| `planned` | plan jest; implementacja trwa albo PR jest otwarty |
| `needs-approval` | plan dodaje pakiety; czeka na Twoje `/approve` |
| `blocked` | potrzebna Twoja decyzja; z `question` to pytanie z opcjami, na które odpowiadasz `/plan` |
| `split` | planer podzielił zadanie na mniejsze issue |
| `factory:paused`, `factory:stopped` | taśma stoi; etap czeka na `/start` |
| `factory:retry` | etap przerwany przez GitHub został raz ponowiony automatycznie |

W PR: `risk:low`, `risk:medium` albo `risk:high` oraz numery rund (`factory:round-N`, `factory:change-N`, `factory:conflict-N`).

| Komenda | Gdzie | Co robi |
| --- | --- | --- |
| `/approve` | issue z `needs-approval` | zgoda na nowe pakiety z planu |
| `/plan <uwaga>` | issue, którego plan czeka | odpowiedź na pytanie albo uwaga do planu; planer robi nowy plan. Odpowiedź na pytania taśmy: `/plan B` przy jednym pytaniu, a przy kilku numer pytania przed literą (`/plan 2B`, kilka naraz: `/plan 1A, 2B`) albo przed własną odpowiedzią (`/plan 2: <tekst>`) |
| `/change <opis>` | PR | runda poprawek według Twojego opisu |
| `/reject` | issue albo PR | odrzuca zadanie i zwalnia kolejkę |
| `/split` | issue | planer dzieli zadanie na mniejsze |
| `/stop <powód>`, `/start` | issue albo PR | zatrzymuje i wznawia taśmę |
| `/release [minor\|major]` | issue albo PR | uruchamia workflow wydania projektu |

Komendy działają tylko od właściciela repo i zaufanych kont, bez względu na wielkość liter. Limit subskrypcji Claude zatrzymuje taśmę sam, a etapy ruszają po resecie. Problemy z narzędziami agenci zgłaszają, a dziennik je zbiera.

## Jak działa

Niebieskie kroki wykonuje człowiek, fioletowe agent (Claude, tylko odczyt), a zielone skrypt w GitHub Actions.

```mermaid
flowchart TD
  H1(["Pomysł w sesji Claude Code: notatka, spec albo paczka speców"]):::human
  H0(["Zgoda na start: etykieta ready"]):::human
  Q["Kolejka: zależności scalone, limit zadań naraz, wspólne pliki"]:::script
  A2("Planer: plan z decyzjami"):::agent
  H2(["Twoja odpowiedź w issue: /plan, /approve albo ready dla podzielonych zadań"]):::human
  A3("Implementer: kod, testy i dowody"):::agent
  S3["PR z gałęzi factory/*"]:::script
  S4["CI, zrzuty ekranu i skład panelu"]:::script
  A4("Recenzenci, każdy w świeżym kontekście"):::agent
  L{"Pętla poprawek: czerwone CI albo uwagi, limit rund nie minął?"}:::script
  A5("Oceniacz ryzyka: zachowanie i odwracalność"):::agent
  S6["Reguły ryzyka: Low, Medium albo High i raport w PR"]:::script
  H3(["Przeglądasz PR z uwagą według poziomu i decydujesz"]):::human
  S8["Po merge'u: dziennik, notatki z uwag, przegląd architektury"]:::script

  H1 --> H0 --> Q --> A2
  A2 -->|"pytanie, nowe pakiety albo podział"| H2
  H2 --> Q
  A2 -->|"plan gotowy"| A3
  A3 -->|"blokada albo pytanie"| H2
  A3 --> S3 --> S4 --> A4 --> L
  L -->|"tak"| A3
  L -->|"nie"| A5 --> S6
  S6 --> H3
  H3 -->|"/change"| A3
  H3 -->|"merge"| S8
  S8 -->|"następne zadanie"| Q

  classDef human fill:#dbeafe,stroke:#1d4ed8,color:#0b1f33
  classDef agent fill:#ede9fe,stroke:#7c3aed,color:#1d1036
  classDef script fill:#dcfce7,stroke:#15803d,color:#0f2e16
```

Zadanie przechodzi przez stany widoczne w etykietach issue i PR:

```mermaid
stateDiagram-v2
  direction LR
  state "Notatka (idea)" as Idea
  state "Spec" as Spec
  state "W kolejce (queued)" as Queued
  state "Plan (planned)" as Planned
  state "Czeka na Ciebie" as Waiting
  state "PR w recenzji" as Review
  state "Ocena (risk:low, risk:medium, risk:high)" as Verdict
  state "Scalone" as Done
  state "Odrzucone" as Rejected

  [*] --> Idea
  [*] --> Spec
  Idea --> Spec: spec z notatki
  Spec --> Queued: ready
  Queued --> Planned: zależności i miejsce
  Planned --> Waiting: pytanie, nowe pakiety, blokada
  Waiting --> Queued: /plan, /approve
  Planned --> Review: PR
  Review --> Review: runda poprawek
  Review --> Verdict
  Verdict --> Review: /change
  Verdict --> Done: merge
  Verdict --> Rejected: /reject
  Done --> [*]
  Rejected --> [*]
```

Fabryka niczego nie scala sama. Poziom porządkuje Twoją uwagę: Low to szybki przegląd, Medium uważne przejrzenie, a High dokładne sprawdzenie, np. zmiany w bezpieczeństwie, danych albo konfiguracji taśmy.

### Rozmowa o planie

- Plan wymienia decyzje, których spec nie przesądza: wybór, powód i odrzucone opcje.
- Gdy wybór należy do Ciebie, planer albo implementer pyta w issue: opcje ze skutkiem i rekomendacja. Inne zadania idą w tym czasie dalej.
- Póki plan czeka, odpowiadasz albo zmieniasz kierunek komendą `/plan`. Planer czyta całą rozmowę z issue i odpowiada na każdą uwagę, a recenzenci dostają ją jako Twoją decyzję.
- Dłuższa rozmowa toczy się w sesji Claude Code, a jej wynik trafia do GitHuba: do specu albo jako `/plan`. Taśma widzi tylko GitHub.

### Pętla poprawek i blokady

- Czerwone CI, prośba recenzenta albo uwaga `medium` odsyła PR do implementera z listą uwag. Po poprawce cały panel ocenia PR od nowa. Recenzent, który po 3 rundach dalej prosi o zmiany, daje High; pozostała uwaga `medium` daje Medium.
- Uwagi, które zostały po pętli, raport pokazuje, a po merge'u trafiają do backlogu: poważniejsze jako osobna notatka, drobiazgi do jednej zbiorczej.
- Konflikty z gałęzią główną taśma rozwiązuje sama w osobnej rundzie.
- Gdy implementer nie może dokończyć zadania, nie ma PR: issue dostaje `blocked` z powodem albo pytaniem.

### Kolejka i limity

- Zadanie dostaje plan dopiero wtedy, gdy zadania, od których zależy, są scalone, a limit zadań naraz (`wip_limit`) ma miejsce. Dzięki temu plan powstaje na aktualnym kodzie.
- Zadania na tych samych plikach idą po kolei, reszta równolegle. Dziennik liczy, ile czasu zadania czekały na wspólne pliki i na które. Dzienny limit przebiegów (`daily_runs`) pilnuje kosztu.
- Etap, który GitHub anulował, zwykle z braku runnera, taśma ponawia raz sama. Drugie przerwanie zgłasza w issue i PR.

### Zrzuty ekranu i makiety

Projekt z interfejsem podaje komendę zrzutów w `factory.yml`:

```yaml
evidence:
  screenshots: npx playwright test -c playwright.screenshots.config.ts
```

- Komenda zapisuje w `$FACTORY_SCREENSHOTS` pary `<nazwa>@<szerokość>.png` (wykonanie) i `.ref.png` (wzorzec z makiety).
- Taśma porównuje zrzuty z punktem rozgałęzienia, a recenzent wyglądu `ux-visual` ocenia sekcje zmienione przez PR względem wzorca. Galeria w PR to linki do par wzorzec–wykonanie.
- Styl (kolory, typografia, komponenty) definiujesz w Design Systemie w Claude Design. Makiety widoków powstają w sesji Claude Code jako HTML w `design/`, złożony z tego systemu; akceptujesz je na zrzutach.

### Jakość całego projektu

- W każdym PR skrypt szuka w całym repo powtórzeń kodu i zestawów klas, a recenzent utrzymywalności dostaje te, które wprowadza PR.
- Co 5 scalonych PR agent przeglądu architektury proponuje najwyżej 3 refaktory jako notatki w backlogu. Nie blokują PR.
- Przegląd dostaje też gorące pliki kolejki: pliki, przez które zadania szły po kolei, z czasem oczekiwań i rozmiarem. Proponuje ich podział, żeby kolejne zadania mogły iść równolegle.
- Ten sam przegląd proponuje najwyżej 2 instrukcje (notatki `idea` + `conventions`): nową wytyczną albo wydzielenie części `CLAUDE.md` do pliku z wpisem `guidelines`. Sygnałami są braki wytycznych zgłoszone przez agentów (`convention_gap`), Twoje `/change` i uwagi rund poprawek z ostatnich PR.
- Ścieżki, które powtarzają się z założenia, projekt wyłącza w `quality.ignore`, zawsze z powodem.

### Dziennik

Po każdej ocenie ryzyka taśma dodaje w PR komentarz „Gotowe do Twojej decyzji” z poziomem i najważniejszym powodem, a za duża zmiana wraca do podziału. Dziennik w przypiętym issue „Dziennik taśmy” pokazuje rozkład poziomów, rundy poprawek, czas od `ready` do merge'u, koszt na PR, etap i recenzenta, oczekiwania w kolejce na wspólne pliki oraz problemy taśmy. Statystyki wszystkich zadań, także bez PR, leżą na gałęzi `factory-journal`.

## Szczegóły

### Reguły ryzyka

Poziom zmiany to najwyższy wynik z pięciu reguł, a ten sam diff daje zawsze ten sam wynik. Poziom nie decyduje o merge'u: mówi Ci, ile uwagi wymaga PR.

| Reguła | Medium | High |
| --- | --- | --- |
| 1. Strefy | plik w strefie `shared` albo spoza mapy stref | plik w strefie `data`, `security`, `release`, `dependencies` albo `factory` |
| 2. Zachowanie i odwracalność | oceniacz ryzyka (LLM) dał Medium | oceniacz dał High albo spec ma wysokie ryzyko produktowe |
| 3. Brak testów | zmieniony kod leży w strefie bez testów | — |
| 4. Rozmiar | ponad 100 linii albo 5 plików kodu produkcyjnego | ponad 400 linii albo 15 plików: zmiana wraca do podziału |
| 5. Dowody | nierozstrzygnięta uwaga `medium`, brak dowodu kryterium, niska pewność recenzenta, zmyślony cytat, przeniesione testy | czerwone CI, nierozstrzygnięta uwaga `high` albo `critical`, usunięte testy albo wyłączenia, niskie pokrycie |

`factory.yml` jest czytany z punktu rozgałęzienia, więc PR nie poluzuje własnej oceny. Bramki jakości (długość pliku i funkcji, złożoność, zagnieżdżenie) nie są ryzykiem: blokują merge, a fabryka poprawia je sama.

### Kontrakt projektu (`factory.yml`)

Warstwy składają się w kolejności `base` → presety z `extends` → `factory.yml`. Listy się sumują, więc projekt nie usunie ochrony z `base`; pojedyncze wartości nadpisuje późniejsza warstwa. Presety: `base`, `typescript`, `web`, `nuxt`, `rust` i `tauri`.

| Pole | Kto ustawia | Co znaczy |
| --- | --- | --- |
| `project`, `extends` | projekt | nazwa projektu i presety |
| `commands` | projekt | komendy CI; wymagane `test` i `build`; `format` uruchamia tylko implementer |
| `dependencies` | projekt | instalacja zatwierdzonych pakietów, także kolejnych menedżerów (np. `cargo`) |
| `zones`, `zone_tests` | wszystkie warstwy | ścieżki stref ryzyka i testy, które je sprawdzają |
| `files`, `disable_markers`, `assertion_markers`, `protected_files` | wszystkie warstwy | klasy plików, znaczniki wyłączeń i asercji, pliki, których agenci nie zapisują |
| `risk`, `gates` | tylko `base` | progi reguł ryzyka i bramek jakości |
| `quality`, `exceptions` | `base`, projekt | progi powtórzeń, przeglądu architektury i instrukcji; wyjątki zawsze z powodem |
| `reviewers`, `models`, `effort`, `advisor` | `base`, projekt | perspektywy recenzji, modele, wysiłek i doradca na etapach |
| `read_dirs` | presety, projekt | katalogi spoza repo, które czyta implementer (np. źródła zależności) |
| `guidelines` | presety, projekt | pliki z wytycznymi i ścieżki, których dotyczą; dostają je planer, implementer i recenzenci zmian na tych ścieżkach. Wytyczne typu projektu z presetu leżą w `presets/guidelines/` fabryki (np. makiety dla `web`), a sesje Claude Code dostają je z hooka startu |
| `wip_limit`, `daily_runs` | `base`, projekt | zadania naraz i dzienny limit przebiegów z Claude |
| `evidence.screenshots` | projekt | komenda zrzutów ekranu |

Strefa pliku to najwyższa z pasujących, z jednym wyjątkiem: wpis w `zones` projektu wygrywa ze strefą z presetu także wtedy, gdy jest niższy, np. `code: ["src/lib/**"]` obniża `src/lib/**` z `shared` presetu `web`. Działa to tylko, gdy wzorzec projektu jest co najmniej tak konkretny jak wzorzec presetu (liczba segmentów ścieżki bez `*` i `?`: `src/**` nie obniży `src/lib/**`). Stref `factory` i `security` projekt nie obniża, może je tylko podnieść. Raport ryzyka pokazuje każde zastąpienie przy pliku.

Błąd walidacji wskazuje plik i pole.

### Agenci

| Agent | Kiedy | Wyjście |
| --- | --- | --- |
| `spec-writer` | rozmowa o pomyśle | notatka albo issue ze specem |
| `planner` | zadanie rusza z kolejki | plan albo pytanie, blokada, podział |
| `implementer` | plan, `/change`, runda poprawek albo konflikt | zmiany w plikach i dowód dla każdego kryterium albo blokada |
| `review-<perspektywa>` | po CI, równolegle | werdykt z uwagami |
| `risk-assessor` | po recenzji | reguła 2: Low, Medium albo High z uzasadnieniem |
| `architect` | co 5 scalonych PR | propozycje refaktoru |

Agenci zwracają JSON, a etykiety, komentarze i commity robią workflowy po sprawdzeniu schematu (`scripts/agents/output.ts`). Implementer nie zmieni plików chronionych ani `.github/`.

### Spec z telefonu

Spec-writer najpierw pyta „notatka czy spec?”. Spec powstaje w rundach, najwyżej 5 pytań w wiadomości, i ma sekcje: Cel, Scenariusz, Kryteria akceptacji, Poza zakresem, Założenia, Ryzyko produktowe, Projekt i opcjonalnie „Zależy od” (szablon w [`skills/spec-writer/SKILL.md`](skills/spec-writer/SKILL.md)). Issue powstaje bez `ready`; dodajesz ją Ty. W sesji backlogu spec-writer przechodzi wiele notatek naraz, ustala z Tobą wspólny model danych paczki, a paczkę uruchamia jedna zgoda.

Skill i reguły dostaje sesja Claude Code w repo projektu z hooka startu: pobiera je z fabryki w wersji z workflowu projektu, bez kopii w repo. Opcjonalnie `npm run skill:zip` tworzy skill do zwykłego czatu w claude.ai.

### Perspektywy i modele

Pięć perspektyw z `base` ocenia każdy PR: `correctness`, `tests`, `security`, `maintainability` i `spec`. Kolejne projekt włącza w `reviewers.extra`, a każda ocenia tylko zmiany, których dotyczy:

| Perspektywa | Ocenia |
| --- | --- |
| `ux-visual` | zrzuty zmienionych sekcji względem wzorca |
| `accessibility-web` | semantykę, etykiety, kontrast i klawiaturę |
| `web-performance` | obrazy, rozmiar paczki i ładowanie |
| `devils-advocate` | szuka wejścia, które wywróci zmianę w strefach wysokiego ryzyka |

Własną perspektywę dodajesz plikiem `.factory/perspectives/<nazwa>.md` z kryteriami i jedną linią w `reviewers.extra`. Najpierw warto użyć tanich strażników w CI (rozmiar paczki, Lighthouse, axe), a recenzenta LLM dopiero wtedy, gdy ich nie wystarcza. Modele startowe są w `base`; projekt nadpisuje tylko to, co chce zmienić.

### Workflowy i bezpieczeństwo

Projekt wywołuje tylko dyrygenta `pipeline.yml`, a ten etapy z tego repo w tej samej wersji: plan, implementację, recenzję, ocenę ryzyka, dziennik, kolejkę, komendy i przegląd architektury. Uprawnienia przyznane przez projekt są sufitem; każdy job bierze z nich tylko swoje minimum.

Wejścia szablonu: `factory_ref` (wersja skryptów), `runs_on` (runner implementera i CI; aplikacja Tauri na macOS i Androida też buduje się na `ubuntu-latest`, bo runner macOS GitHub często nie przydziela w 15 minut, a `.dmg` robi workflow wydania), `agents_runs_on` (runner agentów, którzy kodu nie budują), `trusted` (zaufane konta) i `max_parallel` (recenzenci naraz).

- Joby z Claude mają tylko prawo odczytu i repo bez poświadczeń git. Zapisy robią osobne joby bez Claude, na sprawdzonym wyjściu.
- Na taśmę wchodzą tylko zdarzenia od właściciela, zaufanych kont i workflowów fabryki.
- Galeria zrzutów, dziennik i kolejka nie pobierają kodu PR ani nie uruchamiają Claude.
- Testy w `scripts/workflow/workflows.test.ts` pilnują tych zasad na samych plikach YAML.

### Formaty dla narzędzi

Narzędzia spoza taśmy, np. aplikacja do prowadzenia projektów, czytają stan fabryki z GitHuba. Te formaty są kontraktem: zmiana któregoś to zmiana niezgodna (nowa wersja fabryki).

- **Zadanie:** issue z etykietami z tabeli wyżej; PR fabryki ma gałąź `factory/<numer issue>-<nazwa>`. Zależności to sekcja `## Zależy od: #N, #M`; `queued` bez `planned` znaczy, że zadanie czeka na plan.
- **Projekt fabryki:** workflow z `uses: gibkigonzo/factory/.github/workflows/pipeline.yml@<wersja>`.
- **Gotowe do decyzji:** komentarz w PR z `<!-- factory:ready -->` i blokiem `<!-- factory:ready-data {…} -->` po każdej ocenie (`pr`, `round`, `level`: `Low`, `Medium` albo `High`, `action`: `review`, `split` albo `fix-gates`, `top`, `reviews`, opcjonalnie `usage`). Aktualny jest najnowszy od `github-actions[bot]`. Komentarze sprzed 6 grudnia 2026 mają znacznik `<!-- factory:shadow -->` i blok `factory:shadow-data` z dawnymi akcjami `merge`, `escalate` i `veto-window`; wszystkie znaczą `review`.
- **Koszt etapu:** blok `<!-- factory:usage [{…}] -->` w komentarzu planu, opisie PR, komentarzu rundy albo komentarzu oceny (`stage`, `count`, `cost` w USD, `turns`, `ms`, tokeny, opcjonalnie `name` recenzenta).
- **Problem taśmy:** blok `<!-- factory:line-problem {"stage", "problem", "at"} -->`.
- **Plan:** komentarz w issue z `<!-- factory:plan -->` (aktualny jest ostatni od `github-actions[bot]`) i blokiem `<!-- factory:plan-data {"decision", "dependencies", "summary", "size", "expected_level", "decisions"} -->`: `decision` to `planned`, `blocked` albo `split`, `dependencies` to nowe zależności do zatwierdzenia (`name`, `version`, opcjonalnie `ecosystem`), `summary` to podsumowanie planu, `size` szacunek `{lines, files}`, `expected_level` prognoza poziomu (`Low`, `Medium` albo `High`), a `decisions` decyzje planera (`choice`, `reason`, `rejected`). Plany sprzed 6 grudnia 2026 mają tylko `decision` i `dependencies`. Plan czekający na `/approve` ma etykietę `needs-approval`.
- **Oczekiwanie w kolejce:** plan, który czeka na zadania ze wspólnymi plikami, ma blok `<!-- factory:queue-wait {"blocked_by", "files", "at"} -->`: `blocked_by` to numery issue zadań, na które czeka, a `files` wspólne pliki. Oczekiwanie kończy następny plan zadania albo jego PR.
- **Pytanie do właściciela:** blok `<!-- factory:question {"stage", "command", "questions", "at"} -->` w komentarzu planu (`stage`: `plan`) albo w komentarzu blokady implementera (`implement`). `questions` to lista `{question, options, recommended}` (`recommended` liczy od 1), a `command` to komenda odpowiedzi: `/plan` w issue albo `/change` w PR. Pytanie czeka na odpowiedź, dopóki issue ma etykietę `question`; aktualne jest najnowsze. Odpowiedź to komentarz z komendą z `command`: litera opcji (`B`), a przy kilku pytaniach numer pytania przed literą (`2B`) albo przed własną odpowiedzią (`2: <tekst>`).
- **Powód blokady:** każdy komentarz, z którym taśma dodaje etykietę `blocked`, ma blok `<!-- factory:blocked-reason {"stage", "reason", "at"} -->` (`stage`: `queue`, `plan` albo `implement`). Aktualny powód to najnowszy blok w issue.
- **Brak wytycznej:** blok `<!-- factory:convention-gap {"stage", "gap", "at"} -->` w komentarzu planu, opisie PR albo raporcie (`stage`: `plan`, `implement` albo `review:<perspektywa>`). Notatka z propozycją instrukcji ma znacznik `<!-- factory:conventions -->`.
- **Ocena ryzyka:** raport `<!-- factory:report -->` w PR z blokiem `<!-- factory:risk-data {"level", "split", "gates", "rules", "top"} -->`: `level` to `Low`, `Medium` albo `High`, `rules` to pięć reguł w stałej kolejności (`rule`, `name`, `level`, `reasons`), `gates` to `pass`, `warn` albo `block`, a `top` to najważniejszy powód. Wybiera go skrypt: blokada bramek, inaczej pierwszy powód pierwszej reguły z poziomem całej oceny, a przy samych Low „Wszystkie reguły dały Low”. Aktualny jest najnowszy raport od `github-actions[bot]`.
- **Uwagi po pętli:** raport `<!-- factory:report -->` z blokiem `<!-- factory:follow-up [{…}] -->` (`perspective`, `severity`, `issue`, opcjonalnie `file`, `line`, `evidence` i `kind`: `design-system` dla elementu do Design Systemu). Notatka po merge'u ma znacznik `<!-- factory:follow-up-note <numer PR> -->`, notatka `design-system` znacznik `<!-- factory:design-system-note <numer PR> -->`, a zbiorcza notatka z drobiazgami `<!-- factory:follow-up-minor -->`.
- **Dziennik:** `journal.json` na gałęzi `factory-journal` (`updated`, `stopped`, `tasks`, `cost`, `rows`, `lineProblems`, `queueWaits`). Wiersz zadania ma `issue`, `pr`, `title`, `state`, `level` i `top` z ostatniej oceny, `rounds`, `readyAt`, `mergedAt`, `cost`, `output`, `stages`, `reviewers` i `usage`. Oczekiwanie w `queueWaits` ma `issue`, `blockedBy`, `files`, `at`, `until` (brak, gdy zadanie nadal czeka) i `hours`.
- **Zatrzymanie taśmy:** otwarte issue z etykietą `factory:stopped`.

### Plugin w Claude Code

To repo jest też marketplace'em pluginu ze skillami fabryki do pracy lokalnej: `/plugin marketplace add gibkigonzo/factory`, potem `/plugin install factory@factory`. Taśma pluginu nie potrzebuje.

## Struktura repo

```
.claude-plugin/       plugin.json i marketplace.json (plugin = całe repo)
skills/               skille: factory-init, spec-writer, planner, implementer, review (protokół i perspektywy),
                      risk-assessor, architect
agents/               recenzenci review-<perspektywa>, generowani z skills/review
scripts/              deterministyczne skrypty: kontrakt, reguły ryzyka, panel, wyjście agentów, kolejka,
                      pętla poprawek, zrzuty, powtórzenia i dziennik
presets/              warstwy reguł: base, typescript, web, nuxt, rust, tauri
templates/            szablony dla projektów: workflow taśmy, hook i reguły sesji, factory.yml
.github/workflows/    wspólne workflowy typu workflow_call
```
