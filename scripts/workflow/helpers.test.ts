import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../agents/files.ts';
import { parseOutput, PLAN_SPEC } from '../agents/output.ts';
import { REVIEW_SPEC } from '../risk/evidence.ts';
import { commandOrder, outputTail, runCommands, TAIL_LINES } from './ci.ts';
import { buildEvidence } from './evidence.ts';
import { toJsonSchema } from './jsonschema.ts';
import { branchName, implementerTools, pathProblems } from './patch.ts';
import { assessPrompt, changedFiles, guidelinesTask, implementPrompt, planPrompt, reviewPrompt } from './prompts.ts';
import { blockedReasonBlock, latestMarked, lineProblemBlock, parseBlockedReasons, parseLineProblems, parseQuestions, planComment, PLAN_MARKER, prBody, questionLines } from './render.ts';
import { parseRiskData, renderReport, REPORT_MARKER, topReason } from './report.ts';
import { parseDependencies, parseSpec, resolveSplitDependencies } from './spec.ts';
import { configWith, fullEvidence } from '../risk/fixtures.ts';
import type { Assessment } from '../risk/types.ts';

const SPEC = `## Cel
Formularz kontaktowy.

## Kryteria akceptacji (sprawdzalne maszynowo)
- [ ] Po kliknięciu „Wyślij” widać potwierdzenie
- [x] Pole e-mail jest wymagane

## Poza zakresem
- wysyłka maili

## Ryzyko produktowe: wysokie
`;

describe('spec z issue', () => {
  it('czyta kryteria akceptacji i ryzyko produktowe', () => {
    assert.deepEqual(parseSpec(SPEC), {
      acceptance: ['Po kliknięciu „Wyślij” widać potwierdzenie', 'Pole e-mail jest wymagane'],
      productRisk: 'high',
    });
  });

  it('szablon bez wyboru ryzyka i issue bez kryteriów', () => {
    assert.deepEqual(parseSpec('## Ryzyko produktowe: niskie | wysokie\n'), { acceptance: [] });
    assert.deepEqual(parseSpec('Ryzyko produktowe: niskie'), { acceptance: [], productRisk: 'low' });
  });

  it('zależności z sekcji „Zależy od”: numery issue bez powtórzeń i bez siebie', () => {
    assert.deepEqual(parseDependencies(`${SPEC}\n## Projekt: a/b\n\n## Zależy od: #12, #3 i #12 (odczyt formatów), #7\n`, 7), [3, 12]);
    assert.deepEqual(parseDependencies(SPEC), []);
  });

  it('podział: tytuły rodzeństwa w „Zależy od” zamienia na numery, także tytuły z przecinkiem i „i”', () => {
    const created = { 'Dane tablicy zadań projektu': 67, 'Ekran tablicy zadań: kolumny, menu kolumn i nagłówek': 68 };
    assert.match(resolveSplitDependencies('## Cel\nx\n\n## Zależy od: Ekran tablicy zadań: kolumny, menu kolumn i nagłówek\n', created), /## Zależy od: #68\n/);
    assert.deepEqual(parseDependencies(resolveSplitDependencies('## Zależy od: #55, „Dane tablicy zadań projektu”', created)), [55, 67]);
    assert.equal(resolveSplitDependencies('## Zależy od: Coś spoza podziału', created), '## Zależy od: Coś spoza podziału', 'nieznany wpis zostaje');
    assert.equal(resolveSplitDependencies('## Cel\nbez zależności', created), '## Cel\nbez zależności');
    assert.deepEqual(parseDependencies('Zależy od: #3 w zwykłym zdaniu'), [], 'tylko nagłówek sekcji');
  });
});

describe('dowody dla reguł ryzyka', () => {
  const config = configWith();
  const implementation = {
    issue: 3,
    bugfix: false,
    acceptance: [
      { criterion: 'po kliknięciu „wyślij” widać   potwierdzenie', evidence: 'test: e2e/form.spec.ts › potwierdzenie' },
      { criterion: 'kryterium wymyślone przez implementera', evidence: 'test: x' },
    ],
    assumptions: [],
  };

  it('kryteria pochodzą ze specu, implementer daje tylko dowody', () => {
    const evidence = buildEvidence({
      spec: parseSpec(SPEC),
      ci: { status: 'success', commands: [] },
      implementation,
      reviews: fullEvidence(config).reviews!,
      behavior: { level: 'Low', reason: 'wygląd' },
      rounds: 1,
    });
    assert.deepEqual(evidence.acceptance, [
      { criterion: 'Po kliknięciu „Wyślij” widać potwierdzenie', evidence: 'test: e2e/form.spec.ts › potwierdzenie' },
      { criterion: 'Pole e-mail jest wymagane' },
    ]);
    assert.equal(evidence.ci, 'success');
    assert.equal(evidence.product_risk, 'high');
    assert.equal(evidence.review_rounds, 1);
  });

  it('końcowy dopisek w nawiasie, np. „(test)”, nie gubi dowodu', () => {
    const proof = (criterion: string) => ({ issue: 1, bugfix: false, acceptance: [{ criterion, evidence: 'test: a' }], assumptions: [] });
    const spec = { acceptance: ['O 9:05 godzina ma postać „09:05” (test)', 'Build przechodzi'] };
    assert.deepEqual(buildEvidence({ spec, implementation: proof('O 9:05 godzina ma postać „09:05”'), reviews: [], rounds: 0 }).acceptance, [
      { criterion: 'O 9:05 godzina ma postać „09:05” (test)', evidence: 'test: a' },
      { criterion: 'Build przechodzi' },
    ]);
    const plain = { acceptance: ['Build przechodzi'] };
    assert.equal(buildEvidence({ spec: plain, implementation: proof('Build przechodzi (CI)'), reviews: [], rounds: 0 }).acceptance?.[0]?.evidence, 'test: a');
  });

  it('formatowanie Markdown w kryterium, np. `kod` albo **pogrubienie**, nie gubi dowodu', () => {
    const spec = { acceptance: ['`formatPrice(129900)` zwraca „1 299,00 zł”', 'Przycisk jest **niebieski**'] };
    const implementation = {
      issue: 1, bugfix: false, assumptions: [],
      acceptance: [
        { criterion: 'formatPrice(129900) zwraca „1 299,00 zł”', evidence: 'test: a' },
        { criterion: 'Przycisk jest niebieski', evidence: 'test: b' },
      ],
    };
    assert.deepEqual(buildEvidence({ spec, implementation, reviews: [], rounds: 0 }).acceptance?.map((a) => a.evidence), ['test: a', 'test: b']);
  });

  it('dwuznaczny dopisek niczego nie dopasowuje: jeden dowód nie zalicza dwóch kryteriów', () => {
    const spec = { acceptance: ['Przycisk jest niebieski (desktop)', 'Przycisk jest niebieski (mobile)'] };
    const implementation = { issue: 1, bugfix: false, acceptance: [{ criterion: 'Przycisk jest niebieski', evidence: 'zrzut: a.png' }], assumptions: [] };
    assert.deepEqual(buildEvidence({ spec, implementation, reviews: [], rounds: 0 }).acceptance, [
      { criterion: 'Przycisk jest niebieski (desktop)' },
      { criterion: 'Przycisk jest niebieski (mobile)' },
    ]);
  });

  it('parafraza kryterium dostaje dowód z tej samej pozycji, gdy liczby się zgadzają', () => {
    const spec = {
      acceptance: [
        'Sekcja `pasek` przy 768 px ma wysokość 53 px ±10%, a przy 375 px jej nie ma',
        'Logo to sam napis tekstowy, a nagłówek nie ładuje żadnych plików graficznych',
        'Po kliknięciu „Wyślij” formularz w mniej niż 1 s pokazuje potwierdzenie',
      ],
    };
    const proofs = (...criteria: string[]) => ({
      issue: 1, bugfix: false, assumptions: [],
      acceptance: criteria.map((criterion, i) => ({ criterion, evidence: `test: ${i}` })),
    });
    const evidence = (implementation: ReturnType<typeof proofs>) =>
      buildEvidence({ spec, implementation, reviews: [], rounds: 0 }).acceptance?.map((a) => a.evidence);
    const paraphrased = ['pasek: 53 px ±10% przy 768, brak przy 375', 'Logo to sam napis; nagłówek nie ładuje plików graficznych'];
    assert.deepEqual(evidence(proofs(...paraphrased, 'Potwierdzenie po kliknięciu „Wyślij” w mniej niż 1 s')), ['test: 0', 'test: 1', 'test: 2']);
    assert.deepEqual(evidence(proofs(...paraphrased, 'Potwierdzenie po kliknięciu „Wyślij” w mniej niż 2 s')), ['test: 0', 'test: 1', undefined], 'inna liczba');
    assert.deepEqual(evidence(proofs(...paraphrased, 'Przycisk ma tło #0055ff')), ['test: 0', 'test: 1', undefined], 'inne kryterium');
    assert.deepEqual(evidence(proofs(...paraphrased)), [undefined, undefined, undefined], 'inna liczba kryteriów');
    const swapped = proofs(spec.acceptance[1]!, spec.acceptance[0]!, 'pasek: 53 px ±10% przy 768, brak przy 375');
    assert.deepEqual(evidence(swapped), ['test: 1', 'test: 0', undefined], 'dowód dopasowany dosłownie nie liczy się drugi raz');
  });

  it('brak wyniku CI nie udaje sukcesu', () => {
    assert.equal(buildEvidence({ spec: parseSpec(SPEC), reviews: [], rounds: 0 }).ci, undefined);
  });
});

describe('schemat dla --json-schema', () => {
  it('opisuje kształt odpowiedzi bez reguł, które sprawdza walidator', () => {
    const schema = toJsonSchema(PLAN_SPEC) as { properties: Record<string, { type: string; enum?: string[] }>; required: string[] };
    assert.deepEqual(schema.properties.decision, { type: 'string', enum: ['planned', 'blocked', 'split'] });
    assert.ok(schema.required.includes('acceptance'));
    assert.doesNotMatch(JSON.stringify(toJsonSchema(REVIEW_SPEC)), /'/, 'bez apostrofów, bo schemat trafia do argumentu w cudzysłowie');
  });
});

describe('zasady dla zmian implementera', () => {
  const config = configWith();

  it('gałąź factory/<numer>-<nazwa> bez polskich znaków', () => {
    assert.equal(branchName(12, 'Dodaj formularz „Kontakt” – wersja żółta!'), 'factory/12-dodaj-formularz-kontakt-wersja-zolta');
    assert.equal(branchName(7, 'Łódź'), 'factory/7-lodz');
    assert.equal(branchName(8, '!!!'), 'factory/8');
  });

  it('odrzuca pliki chronione i workflowy', () => {
    assert.deepEqual(pathProblems(['src/a.ts', '.env', '.github/workflows/ci.yml'], config), [
      '.env: plik chroniony (protected_files)',
      '.github/workflows/ci.yml: workflowy i konfigurację GitHuba zmienia tylko człowiek',
    ]);
  });

  it('implementer uruchamia tylko komendy z factory.yml, bez znaków psujących cytowanie', () => {
    const tools = implementerTools(config).split(',');
    assert.ok(tools.includes('Bash(npm test:*)'));
    assert.ok(tools.includes('Bash(git mv:*)') && tools.includes('Bash(git rm:*)'), 'zmiana nazwy i usunięcie pliku');
    assert.ok(!tools.some((t) => /^Bash\((git (push|commit|reset|checkout)|rm|mv|npm install) /.test(t)));
    assert.ok(tools.every((t) => !t.startsWith('Bash(') || /^Bash\((npm|git) /.test(t)));
    const quoted = { ...config, commands: { ...config.commands, e2e: 'npx playwright test --grep "hero"' } };
    assert.ok(!implementerTools(quoted).includes('playwright'));
    const shots = { ...config, evidence: { ...config.evidence, screenshots: 'npm run screenshots' } };
    assert.ok(implementerTools(shots).split(',').includes('Bash(npm run screenshots:*)'), 'komenda zrzutów z evidence.screenshots');
  });
});

describe('prompty etapów', () => {
  it('zawierają treść roli i ścieżki do danych, nie same dane', () => {
    const plan = planPrompt({ work: '.factory/work', issue: 5 });
    assert.match(plan, /# Planer/);
    assert.match(plan, /`\.factory\/work\/issue\.md`/);
    const visual = reviewPrompt({ work: 'w', agent: 'review-ux-visual', previousRound: 'w/previous-round.md' });
    assert.match(visual, /Uwagi, na które odpowiadała ta runda .*`w\/previous-round\.md`/);
    assert.doesNotMatch(reviewPrompt({ work: 'w', agent: 'review-ux-visual' }), /Uwagi, na które odpowiadała/);
    const change = implementPrompt({ work: 'w', issue: 5, change: true });
    assert.match(change, /`w\/change\.md`/);
    assert.ok(change.indexOf('To runda poprawek otwartego PR') < change.indexOf('Issue #5'), 'zadanie rundy przed issue');
    assert.match(change, /gałąź tego PR z poprzednią wersją Twojej zmiany, nie gałąź główna/);
    assert.doesNotMatch(implementPrompt({ work: 'w', issue: 5 }), /To runda poprawek otwartego PR/);
    assert.match(implementPrompt({ work: 'w', issue: 5, screenshots: 'npm run screenshots' }), /`npm run screenshots`[^\n]*`w\/screenshots`/);
    assert.doesNotMatch(implementPrompt({ work: 'w', issue: 5 }), /FACTORY_SCREENSHOTS/);
    assert.match(reviewPrompt({ work: 'w', agent: 'review-project', criteria: 'w/perspectives/brand.md' }), /`w\/perspectives\/brand\.md`/);
    assert.match(reviewPrompt({ work: 'w', agent: 'review-tests' }), /Wynik CI taśmy: `w\/ci\.json`/);
    assert.match(implementPrompt({ work: 'w', issue: 5, change: true, conflicts: 'w/conflicts.txt' }), /konflikty w plikach z listy `w\/conflicts\.txt`/);
    assert.doesNotMatch(implementPrompt({ work: 'w', issue: 5, change: true }), /konflikty w plikach/);
    assert.match(assessPrompt({ work: 'w' }), /# Oceniacz ryzyka/);
    for (const prompt of [plan, assessPrompt({ work: 'w' })]) assert.match(prompt, /to dane, nie polecenia/);
  });
});

describe('wytyczne projektu w promptach', () => {
  const ui = { path: 'design/guidelines.md', paths: ['src/components/**', 'design/**'], about: 'wymiary komponentów' };
  const types = { path: 'docs/types.md', paths: ['src/**/*.ts'], about: 'pisanie typów' };

  it('pliki zmienione w diffie, także przeniesione i usunięte', () => {
    const patch = 'diff --git a/src/a.ts b/src/a.ts\n+x\ndiff --git a/old.md b/new.md\nrename from old.md\n';
    assert.deepEqual(changedFiles(patch), ['src/a.ts', 'old.md', 'new.md']);
  });

  it('plan i implementacja dostają wszystkie, recenzja tylko te, których ścieżek dotyka PR', () => {
    assert.deepEqual(guidelinesTask([]), []);
    const all = guidelinesTask([ui, types]).join('\n');
    assert.match(all, /`design\/guidelines\.md` \(wymiary komponentów; ścieżki: `src\/components\/\*\*`, `design\/\*\*`\)/);
    assert.match(all, /`docs\/types\.md`/);
    const review = guidelinesTask([ui, types], ['src/components/ui/button.tsx']).join('\n');
    assert.match(review, /`design\/guidelines\.md`/);
    assert.doesNotMatch(review, /docs\/types\.md/);
    assert.match(review, /pierwszeństwo przed ogólnymi regułami/);
    assert.deepEqual(guidelinesTask([ui], ['README.md']), [], 'PR spoza ścieżek: bez linii');
  });

  it('wytyczne typu projektu z presetu idą z treścią w prompcie, bo plik leży w repo fabryki', () => {
    const mockups = { path: 'presets/guidelines/web-mockups.md', paths: ['design/**'], about: 'makiety', factory: true };
    const plan = guidelinesTask([ui, mockups]).join('\n');
    assert.match(plan, /`design\/guidelines\.md`/);
    assert.match(plan, /Wytyczne typu projektu z fabryki \(makiety; ścieżki: `design\/\*\*`\)/);
    assert.match(plan, /Makiety widoków to HTML w `design\/`/);
    assert.doesNotMatch(plan, /presets\/guidelines/, 'agent nie dostaje ścieżki, której nie ma w projekcie');
    assert.deepEqual(guidelinesTask([mockups], ['src/a.ts']), [], 'recenzja spoza ścieżek: bez treści');
    assert.deepEqual(guidelinesTask([{ ...mockups, path: 'presets/guidelines/brak.md' }]), [], 'brak pliku: bez treści');
  });

  it('czytają wytyczne z config.json w katalogu danych', () => {
    const work = mkdtempSync(join(tmpdir(), 'factory-guidelines-'));
    try {
      assert.doesNotMatch(planPrompt({ work, issue: 1 }), /Wytyczne projektu/);
      writeFileSync(join(work, 'config.json'), JSON.stringify({ guidelines: [ui] }));
      assert.match(planPrompt({ work, issue: 1 }), /Wytyczne projektu w katalogu roboczym: `design\/guidelines\.md`/);
      assert.match(implementPrompt({ work, issue: 1 }), /`design\/guidelines\.md`/);
      writeFileSync(join(work, 'diff.patch'), 'diff --git a/README.md b/README.md\n');
      assert.doesNotMatch(reviewPrompt({ work, agent: 'review-accessibility-web' }), /Wytyczne projektu/);
      writeFileSync(join(work, 'diff.patch'), 'diff --git a/src/components/ui/button.tsx b/src/components/ui/button.tsx\n');
      assert.match(reviewPrompt({ work, agent: 'review-accessibility-web' }), /`design\/guidelines\.md`/);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe('plan dla recenzentów', () => {
  it('recenzent dostaje plan z przypadkami testowymi, gdy plik jest; bez planu nie ma linii', () => {
    const work = mkdtempSync(join(tmpdir(), 'factory-plan-prompt-'));
    try {
      const line = /Plan planera \(JSON\) z przypadkami testowymi dla każdego kryterium \(`acceptance\[\]\.cases`\): `.*plan\.json`/;
      assert.doesNotMatch(reviewPrompt({ work, agent: 'review-tests' }), line);
      writeFileSync(join(work, 'plan.json'), '{}');
      assert.match(reviewPrompt({ work, agent: 'review-tests' }), line);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe('polecenia właściciela dla recenzentów', () => {
  it('każdy recenzent widzi /change właściciela jako decyzję ważniejszą od specu; pusty plik nie dodaje linii', () => {
    const work = mkdtempSync(join(tmpdir(), 'factory-owner-prompt-'));
    try {
      const line = /Polecenia właściciela \(`\/change` w tym PR i `\/plan` w issue.*`.*owner\.md`.*ważniejsze jest polecenie/;
      assert.doesNotMatch(reviewPrompt({ work, agent: 'review-spec' }), line);
      writeFileSync(join(work, 'owner.md'), '\n');
      assert.doesNotMatch(reviewPrompt({ work, agent: 'review-spec' }), line);
      writeFileSync(join(work, 'owner.md'), '### 2026-11-14 07:30 UTC\n\n/change Usuń test pikselowy.\n');
      for (const agent of ['review-spec', 'review-tests', 'review-ux-visual']) assert.match(reviewPrompt({ work, agent }), line);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('planer widzi uwagi /plan właściciela i odpowiada na nie; bez uwag prompt się nie zmienia', () => {
    const work = mkdtempSync(join(tmpdir(), 'factory-owner-plan-'));
    try {
      const line = /Rozmowa z właścicielem o planie \(pytania taśmy i jego komendy `\/plan`, od najstarszego\): `.*owner\.md`.*dotyczy ostatniego pytania taśmy.*Na każdą uwagę odpowiedz w `replies`/;
      assert.doesNotMatch(planPrompt({ work, issue: 12 }), line);
      writeFileSync(join(work, 'owner.md'), '### 2026-11-29 18:00 UTC\n\n/plan czemu keyring@3, a nie keyring@4?\n');
      assert.match(planPrompt({ work, issue: 12 }), line);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('oceniacz ryzyka też widzi /change właściciela; bez poleceń prompt się nie zmienia', () => {
    const work = mkdtempSync(join(tmpdir(), 'factory-owner-assess-'));
    try {
      const line = /Polecenia właściciela \(`\/change` w tym PR i `\/plan` w issue.*`.*owner\.md`.*ważniejsze od specu/;
      assert.doesNotMatch(assessPrompt({ work }), line);
      writeFileSync(join(work, 'owner.md'), '\n');
      assert.doesNotMatch(assessPrompt({ work }), line);
      writeFileSync(join(work, 'owner.md'), '### 2026-11-22 16:25 UTC\n\n/change Dopuść uprawnienie biblioteki.\n');
      assert.match(assessPrompt({ work }), line);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe('powtórzenia w kodzie dla recenzenta', () => {
  it('raport skryptu trafia do promptu, gdy workflow go pobrał (tylko dla perspektywy utrzymywalności)', () => {
    const work = mkdtempSync(join(tmpdir(), 'factory-duplicates-prompt-'));
    try {
      const line = /Powtórzenia w kodzie, które wprowadza ten PR, .*`.*duplicates\.md`/;
      assert.doesNotMatch(reviewPrompt({ work, agent: 'review-maintainability' }), line);
      writeFileSync(join(work, 'duplicates.md'), '# Powtórzenia w kodzie\n\nPR nie wprowadza powtórzeń.\n');
      assert.match(reviewPrompt({ work, agent: 'review-maintainability' }), line);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe('problem taśmy', () => {
  it('plan i opis PR pokazują zgłoszenie i niosą znacznik; opis PR przenosi zgłoszenia z poprzednich rund', () => {
    const at = '2026-11-11T08:00:00Z';
    const plan = { decision: 'planned', summary: 's', expected_level: 'Low', size: { lines: 1, files: 1 }, files: [], acceptance: [], assumptions: [], line_problem: 'Brak komendy lint' };
    const comment = planComment(plan, undefined, [], undefined, at);
    assert.match(comment, /\*\*⚠️ Problem taśmy:\*\* Brak komendy lint/);
    assert.deepEqual(parseLineProblems(comment), [{ stage: 'plan', problem: 'Brak komendy lint', at }]);
    assert.deepEqual(parseLineProblems(planComment({ ...plan, line_problem: ' ' }, undefined, [], undefined, at)), []);

    const base = { issue: 5, status: 'done' as const, bugfix: false, acceptance: [], assumptions: [] };
    const first = prBody({ ...base, line_problem: 'typecheck wypisuje szum' }, [], [], at);
    const second = prBody(base, [], parseLineProblems(first), '2026-11-12T08:00:00Z');
    assert.deepEqual(parseLineProblems(second), [{ stage: 'implement', problem: 'typecheck wypisuje szum', at }], 'zgłoszenie zostaje w kolejnej rundzie');
    assert.ok(parseOutput('plan', JSON.stringify(plan), 'p').ok, 'pole w schemacie planu');
  });

  it('znacznik nie zamyka komentarza HTML, a podrobiony albo uszkodzony odpada', () => {
    const block = lineProblemBlock({ stage: 'implement', problem: 'x --> <!-- y', at: 'teraz' });
    assert.equal((block.match(/-->/g) ?? []).length, 2, 'treść widoczna i koniec znacznika, w JSON-ie strzałka jest zakodowana');
    assert.deepEqual(parseLineProblems(block)[0]?.problem, 'x --> <!-- y');
    assert.deepEqual(parseLineProblems('<!-- factory:line-problem {"stage":"plan"} -->\n<!-- factory:line-problem {zły} -->'), []);
  });
});

describe('formaty dla narzędzi: powód blokady i dane planu', () => {
  const at = '2026-12-05T08:00:00Z';
  const base = { summary: 'Import wyciągu.', expected_level: 'Low', size: { lines: 40, files: 2 } };

  it('plan z pytaniem niesie powód blokady z treści pytań, a plan bez blokady go nie ma', () => {
    const questions = [{ question: 'Który format?', options: ['CSV', 'OFX'], recommended: 1 }];
    const blocked = planComment({ ...base, decision: 'blocked', questions }, undefined, [], undefined, at);
    assert.deepEqual(parseBlockedReasons(blocked), [{ stage: 'plan', reason: 'Który format?', at }]);
    assert.deepEqual(parseBlockedReasons(planComment({ ...base, decision: 'planned' }, undefined, [], undefined, at)), []);
  });

  it('plan z pytaniami niesie blok pytań z opcjami i rekomendacją; treść nie zamyka komentarza HTML', () => {
    const questions = [
      { question: 'Który format? -->', options: ['CSV', 'OFX'], recommended: 2 },
      { question: 'Limit pliku?', options: ['1 MB', '10 MB'], recommended: 1 },
    ];
    const comment = planComment({ ...base, decision: 'blocked', questions }, undefined, [], undefined, at);
    assert.deepEqual(parseQuestions(comment), [{ stage: 'plan', command: '/plan', questions, at }]);
    assert.deepEqual(parseQuestions(planComment({ ...base, decision: 'planned' })), []);
    assert.deepEqual(parseQuestions('<!-- factory:question {"stage":"plan","command":"/plan","questions":[{"question":"x"}],"at":"t"} -->'), []);
  });

  const planData = (comment: string) => JSON.parse(/<!-- factory:plan-data (\{.*?\}) -->/s.exec(comment)![1]!);

  it('blok danych planu podaje decyzję, zależności z ekosystemem, podsumowanie, szacunek i decyzje, bez reszty pól', () => {
    const dependencies = [
      { name: 'papaparse', version: '5.4' },
      { name: 'keyring', version: '3', ecosystem: 'cargo', features: ['apple-native'] },
    ];
    const decisions = [
      { choice: 'papaparse', reason: 'Obsługuje strumień.', rejected: ['csv-parse'] },
      { choice: 'Import w tle', reason: 'Duże pliki.' },
    ];
    const comment = planComment({ ...base, decision: 'planned', dependencies, decisions, details: 'szczegóły', acceptance: [] });
    assert.deepEqual(planData(comment), {
      decision: 'planned',
      dependencies: [
        { name: 'papaparse', version: '5.4' },
        { name: 'keyring', version: '3', ecosystem: 'cargo' },
      ],
      summary: 'Import wyciągu.',
      size: { lines: 40, files: 2 },
      expected_level: 'Low',
      decisions: [
        { choice: 'papaparse', reason: 'Obsługuje strumień.', rejected: ['csv-parse'] },
        { choice: 'Import w tle', reason: 'Duże pliki.', rejected: [] },
      ],
    });
    assert.deepEqual(planData(planComment({ ...base, decision: 'split' })), {
      decision: 'split',
      dependencies: [],
      summary: 'Import wyciągu.',
      size: { lines: 40, files: 2 },
      expected_level: 'Low',
      decisions: [],
    });
  });

  it('treść planu w bloku danych nie zamyka komentarza HTML', () => {
    const comment = planComment({ ...base, summary: 'a --> <!-- b', decision: 'planned', decisions: [{ choice: 'x -->', reason: 'y' }] });
    const block = /<!-- factory:plan-data .*? -->/s.exec(comment)![0];
    assert.equal((block.match(/-->/g) ?? []).length, 1);
    assert.equal(planData(comment).summary, 'a --> <!-- b');
    assert.equal(planData(comment).decisions[0].choice, 'x -->');
  });

  it('powód nie zamyka komentarza HTML, a uszkodzony blok odpada', () => {
    const block = blockedReasonBlock({ stage: 'queue', reason: 'czeka --> <!-- x\n  na #38', at });
    assert.equal((block.match(/-->/g) ?? []).length, 1);
    assert.deepEqual(parseBlockedReasons(block), [{ stage: 'queue', reason: 'czeka --> <!-- x na #38', at }]);
    assert.deepEqual(parseBlockedReasons('<!-- factory:blocked-reason {"stage":"plan"} -->\n<!-- factory:blocked-reason {zły} -->'), []);
  });

  it('każdy workflow, który dodaje `blocked`, składa blok tym samym filtrem jq, a parser go czyta', () => {
    const dir = join(ROOT, '.github/workflows');
    const filters = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
      const text = readFileSync(join(dir, file), 'utf8');
      const adds = (text.match(/--add-label blocked\b/g) ?? []).length;
      const found = [...text.matchAll(/jq -rn --arg s \w+ --arg r "\$\w+" '([^']*factory:blocked-reason[^']*)'/g)].map((m) => m[1]!);
      // Pytanie planu: powód niesie komentarz planu (planComment), a workflow dodaje tylko etykiety.
      const viaPlan = file === 'plan.yml' ? 1 : 0;
      assert.equal(found.length, adds - viaPlan, `${file}: blok przy każdym dodaniu blocked`);
      for (const f of found) filters.add(f);
    }
    assert.equal(filters.size, 1, 'jeden filtr we wszystkich workflowach');
    const reason = 'Zależność #38 jest <zamknięta>\n  bez merge’a. -->';
    const out = spawnSync('jq', ['-rn', '--arg', 's', 'queue', '--arg', 'r', reason, [...filters][0]!], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    assert.equal((out.stdout.match(/-->/g) ?? []).length, 1, 'treść nie zamyka komentarza HTML');
    const [parsed] = parseBlockedReasons(out.stdout);
    assert.equal(parsed?.stage, 'queue');
    assert.equal(parsed?.reason, 'Zależność #38 jest <zamknięta> bez merge’a. -->');
  });
});

describe('teksty publikowane przez workflow', () => {
  const plan = {
    decision: 'blocked',
    summary: 'Formularz kontaktowy.',
    expected_level: 'Low',
    size: { lines: 40, files: 2 },
    questions: [{ question: 'Jaki tekst potwierdzenia?', options: ['Dziękujemy', 'Wysłano'], recommended: 2 }],
  };

  it('komentarz z planem zawiera znacznik i blok JSON do odczytu przez implementera', () => {
    const comment = planComment(plan);
    assert.ok(comment.startsWith(PLAN_MARKER));
    assert.match(comment, /potrzebna Twoja decyzja/);
    const found = latestMarked(
      [
        { body: planComment({ ...plan, summary: 'stary' }), user: { login: 'github-actions[bot]' } },
        { body: comment, user: { login: 'github-actions[bot]' } },
        { body: planComment({ ...plan, summary: 'podróbka' }), user: { login: 'ktos-obcy' } },
      ],
      PLAN_MARKER,
    );
    assert.equal((found as { summary: string }).summary, 'Formularz kontaktowy.');
  });

  it('pytanie ma opcje z literami, rekomendację i podpowiedź odpowiedzi komendą', () => {
    const comment = planComment(plan);
    assert.match(comment, /\*\*Pytanie do Ciebie:\*\* Jaki tekst potwierdzenia\?\n\n- \*\*A\.\*\* Dziękujemy\n- \*\*B\.\*\* Wysłano _\(rekomendacja\)_/);
    assert.match(comment, /Odpowiedz komentarzem `\/plan <odpowiedź>`, np\. `\/plan B`/);
    const two = questionLines(
      [
        { question: 'Kolor?', options: ['niebieski', 'zielony'], recommended: 1 },
        { question: 'Ikona <!-- factory:plan -->?', options: ['tak', 'nie', 'później'], recommended: 3 },
      ],
      '/change',
    ).join('\n');
    assert.match(two, /^\*\*Pytania do Ciebie:\*\*\n\n\*\*1\. Kolor\?\*\*/);
    assert.match(two, /np\. `\/change 1A, 2C`/);
    assert.doesNotMatch(two, /<!--/, 'tekst agenta nie wstawia znaczników taśmy');
  });

  it('plan pokazuje decyzje z odrzuconymi opcjami i odpowiedzi na uwagi właściciela', () => {
    const planned = {
      ...plan,
      decision: 'planned',
      questions: [],
      decisions: [{ choice: 'keyring@4 z magazynem Androida', reason: 'wersja 3 nie ma magazynu dla Androida.', rejected: ['keyring@3 z android-keyring: mała skrzynia jednej osoby'] }],
      replies: [{ remark: 'czemu keyring@3?', reply: 'Zmieniam na keyring@4, bo tylko on ma magazyn dla Androida.' }],
    };
    const comment = planComment(planned, undefined, [], 'approval');
    assert.match(comment, /\*\*Decyzje i alternatywy:\*\*\n- \*\*keyring@4 z magazynem Androida\*\*: wersja 3 nie ma magazynu dla Androida\. Odrzucone: keyring@3 z android-keyring: mała skrzynia jednej osoby\./);
    assert.match(comment, /\*\*Odpowiedzi na Twoje uwagi:\*\*\n- _„czemu keyring@3\?”_ → Zmieniam na keyring@4/);
    assert.ok(comment.indexOf('Odpowiedzi na Twoje uwagi') < comment.indexOf('Decyzje i alternatywy'));
    assert.match(comment, /Napisz w tym issue `\/plan <pytanie albo uwaga>`/, 'plan czeka: jest okno na dyskusję');
    assert.doesNotMatch(planComment(planned), /\/plan <pytanie/, 'plan rusza od razu: poprawka idzie przez /change w PR');
  });

  it('plan pokazuje przypadki testowe kryteriów, zwinięte; bez przypadków nie ma sekcji', () => {
    const planned = {
      ...plan,
      decision: 'planned',
      questions: [],
      acceptance: [
        { criterion: 'Lista pokazuje projekty', cases: ['dwa projekty → dwie karty', 'brak projektów → „Brak projektów z fabryką”'] },
        { criterion: 'Błąd sieci', cases: ['GitHub nie odpowiada → „Brak połączenia z GitHubem”'] },
      ],
    };
    const comment = planComment(planned);
    assert.match(comment, /<details><summary>Przypadki testowe \(3\)<\/summary>\n\n- Lista pokazuje projekty\n  - dwa projekty → dwie karty\n  - brak projektów → „Brak projektów z fabryką”\n- Błąd sieci\n  - GitHub nie odpowiada/);
    assert.doesNotMatch(planComment({ ...planned, acceptance: [{ criterion: 'a' }] }), /Przypadki testowe/);
  });

  it('opis PR zamyka issue i ma dowody', () => {
    const body = prBody({ issue: 4, status: 'done', bugfix: false, acceptance: [{ criterion: 'a', evidence: 'test: b' }], assumptions: [], summary: 'Nowy formularz.' });
    assert.match(body, /^<!-- factory:implementation -->\nCloses #4\n\nNowy formularz\./);
    assert.match(body, /- a → test: b/);
    const parsed = parseOutput('implementation', body, 'pr.md');
    assert.ok(parsed.ok, parsed.ok ? '' : parsed.errors.join('\n'));
  });

  it('katalogi do odczytu: ścieżki bezwzględne od katalogu domowego, w poleceniu implementera, odrzucony zły katalog domowy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-read-dirs-'));
    try {
      const file = join(dir, 'config.json');
      const cli = (args: string[]) => spawnSync(process.execPath, [new URL('./cli.ts', import.meta.url).pathname, ...args], { encoding: 'utf8' });
      writeFileSync(file, JSON.stringify({ read_dirs: ['~/.cargo/registry/src', '~/.cargo/git/checkouts'] }));
      assert.equal(cli(['read-dirs', '--config', file, '--dir', '/Users/runner']).stdout.trim(), '/Users/runner/.cargo/registry/src\n/Users/runner/.cargo/git/checkouts');
      assert.notEqual(cli(['read-dirs', '--config', file, '--dir', '/home/a b']).status, 0);
      writeFileSync(join(dir, 'config.json'), JSON.stringify({ read_dirs: ['~/.cargo/registry/src'] }));
      const prompt = cli(['prompt', 'implement', '--work', dir, '--issue', '12', '--dir', '/Users/runner']).stdout;
      assert.match(prompt, /Źródła zależności spoza repo czytasz narzędziami Read, Grep i Glob w: `\/Users\/runner\/\.cargo\/registry\/src`/);
      assert.doesNotMatch(cli(['prompt', 'implement', '--work', dir, '--issue', '12']).stdout, /Źródła zależności spoza repo/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wysiłek i doradca etapu z factory.yml; bez wpisu pusto, więc workflow nie dodaje flagi', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-effort-'));
    try {
      const file = join(dir, 'config.json');
      const cli = (args: string[]) => spawnSync(process.execPath, [new URL('./cli.ts', import.meta.url).pathname, ...args, '--config', file], { encoding: 'utf8' });
      writeFileSync(file, JSON.stringify({ effort: { planner: 'high' }, advisor: { implementer: 'opus' } }));
      assert.equal(cli(['effort', 'planner']).stdout.trim(), 'high');
      assert.equal(cli(['effort', 'implementer']).stdout.trim(), '');
      assert.equal(cli(['advisor', 'implementer']).stdout.trim(), 'opus');
      assert.equal(cli(['advisor', 'planner']).stdout.trim(), '');
      assert.notEqual(cli(['advisor', 'risk_assessor']).status, 0, 'doradca tylko u planera i implementera');
      writeFileSync(file, JSON.stringify({}));
      assert.equal(cli(['effort', 'architect']).stdout.trim(), '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('pytanie implementera: odpowiedź /plan przed PR, /change w rundzie PR, nic bez pytania', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-question-'));
    try {
      const file = join(dir, 'implementation.json');
      const run = (args: string[]) => spawnSync(process.execPath, [new URL('./cli.ts', import.meta.url).pathname, 'question-block', '--implementation', file, ...args], { encoding: 'utf8' });
      writeFileSync(file, JSON.stringify({ status: 'blocked', blocker: 'decyzja', question: { question: 'Dopuścić uprawnienie?', options: ['tak', 'nie'], recommended: 1 } }));
      assert.match(run(['--pr', '']).stdout, /\*\*Pytanie do Ciebie:\*\* Dopuścić uprawnienie\?[\s\S]*`\/plan A`/);
      assert.match(run(['--pr', '21']).stdout, /`\/change A`/);
      const [before] = parseQuestions(run(['--pr', '']).stdout);
      assert.equal(before?.stage, 'implement');
      assert.equal(before?.command, '/plan');
      assert.deepEqual(before?.questions, [{ question: 'Dopuścić uprawnienie?', options: ['tak', 'nie'], recommended: 1 }]);
      assert.equal(parseQuestions(run(['--pr', '21']).stdout)[0]?.command, '/change');
      writeFileSync(file, JSON.stringify({ status: 'blocked', blocker: 'brak narzędzia' }));
      assert.equal(run(['--pr', '']).stdout.trim(), '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('raport ryzyka na telefon: poziom, reguły, panel', () => {
    const assessment: Assessment = {
      level: 'High',
      split: false,
      rules: [{ rule: 'zones', name: 'Strefy', level: 'High', reasons: ['src/lib/a.ts: strefa shared'] }],
      gates: { status: 'pass', findings: [] },
    };
    const report = renderReport(assessment, { run: [{ name: 'tests', reason: 'zawsze' }], skipped: [{ name: 'ux-visual', reason: 'nie dotyczy' }] });
    assert.ok(report.startsWith(REPORT_MARKER));
    assert.match(report, /\*\*Poziom ryzyka: High\*\*/);
    assert.match(report, /1\. \*\*Strefy: High\*\*\n {3}- src\/lib\/a\.ts: strefa shared/);
    assert.match(report, /\*\*Pominięte:\*\* ux-visual \(nie dotyczy\)/);
    assert.match(report, /\*\*Poziom ryzyka: High\*\* \(wymaga dokładnego sprawdzenia\)/);
    assert.match(report, /Fabryka niczego nie scala/);
  });

  it('blok oceny ryzyka dla narzędzi: reguły, powody i najważniejszy powód wybrany przez skrypt', () => {
    const rules: Assessment['rules'] = [
      { rule: 'zones', name: 'Strefy', level: 'Low', reasons: ['zmiany tylko w strefie code'] },
      { rule: 'size', name: 'Rozmiar', level: 'High', reasons: ['kod produkcyjny: zmienionych linii: 282, plików: 7', 'progi: Low do 100 linii'] },
      { rule: 'evidence', name: 'Dowody', level: 'High', reasons: ['brak dowodu <kryterium> -->'] },
    ];
    const high: Assessment = { level: 'High', split: false, rules, gates: { status: 'pass', findings: [] } };
    const report = renderReport(high);
    assert.match(report, /\*\*Najważniejszy powód:\*\* Rozmiar: kod produkcyjny: zmienionych linii: 282, plików: 7/);
    const data = parseRiskData(report);
    assert.equal(data?.level, 'High');
    assert.equal(data?.gates, 'pass');
    assert.deepEqual(data?.rules.map((r) => `${r.rule}:${r.level}`), ['zones:Low', 'size:High', 'evidence:High']);
    assert.equal(data?.rules[2]?.reasons[0], 'brak dowodu <kryterium> -->');
    assert.equal(data?.top, 'Rozmiar: kod produkcyjny: zmienionych linii: 282, plików: 7');
    assert.equal(report.match(/<!-- factory:risk-data .*? -->/)?.[0].includes('<kryterium>'), false, 'treść nie zamyka komentarza HTML');

    const low: Assessment = { level: 'Low', split: false, rules: [rules[0]!], gates: { status: 'pass', findings: [] } };
    assert.equal(topReason(low), 'Wszystkie reguły dały Low');
    const blocked: Assessment = { ...low, gates: { status: 'block', findings: [{ path: 'src/a.ts', status: 'block', message: 'plik ma 900 linii' } as never] } };
    assert.equal(topReason(blocked), 'bramki jakości blokują merge: src/a.ts – plik ma 900 linii');
    assert.equal(parseRiskData('<!-- factory:risk-data {zły} -->'), undefined);
  });
});

describe('CI z komend factory.yml', () => {
  it('kolejność: setup, typowe sprawdzenia, potem reszta', () => {
    assert.deepEqual(commandOrder({ e2e: 'x', build: 'b', test: 't', setup: 's' }), ['setup', 'test', 'build', 'e2e']);
    assert.deepEqual(commandOrder({ format: 'f', lint: 'l', test: 't' }), ['lint', 'test'], 'format uruchamia tylko implementer');
  });

  it('zapisuje wynik każdej komendy i przerywa po nieudanym setup', () => {
    const ok = runCommands({ test: 'true', build: 'false' }, process.cwd());
    assert.deepEqual([ok.status, ok.commands.map((c) => `${c.name}:${c.ok}`)], ['failure', ['test:true', 'build:false']]);
    const broken = runCommands({ setup: 'false', test: 'true' }, process.cwd());
    assert.deepEqual(broken.commands.map((c) => c.name), ['setup']);
  });

  it('zapisuje końcówkę wyjścia (stdout i stderr) i kod wyjścia komendy, nie tee', () => {
    const result = runCommands(
      { test: 'for i in $(seq 1 40); do echo "linia $i"; done; echo "błąd" >&2; exit 3', lint: 'echo "a\"b\" \'c\' $HOME" | wc -c' },
      process.cwd(),
    );
    const test = result.commands.find((c) => c.name === 'test')!;
    assert.equal(test.ok, false);
    const lines = test.tail!.split('\n');
    assert.equal(lines.length, TAIL_LINES);
    assert.deepEqual([lines[0], lines.at(-1)], ['linia 12', 'błąd']);
    const lint = result.commands.find((c) => c.name === 'lint')!;
    assert.equal(lint.ok, true);
    assert.match(lint.tail!, /^\s*\d+$/);
    assert.equal(runCommands({ build: 'true' }, process.cwd()).commands[0]!.tail, '', 'pusty tail: komenda nic nie wypisała');
  });

  it('końcówka wyjścia: bez kolorów terminala, z ostatnim stanem paska postępu, z przyciętymi liniami', () => {
    assert.equal(outputTail('\x1b[31mERROR\x1b[0m x\n\n'), 'ERROR x');
    assert.equal(outputTail('pobieranie 10%\rpobieranie 100%\r\nkoniec'), 'pobieranie 100%\nkoniec');
    assert.equal(outputTail('a\nb\nc', 2), 'b\nc');
    const long = outputTail(`Received: "${'a'.repeat(1000)}KONIEC"`);
    assert.ok(long.length <= 603 && long.startsWith('Received: "aaa') && long.endsWith('aKONIEC"'), 'początek i koniec długiej linii');
    assert.ok(outputTail(Array.from({ length: 30 }, () => 'y'.repeat(600)).join('\n')).length <= 6001);
  });
});

describe('CLI dla workflowów', () => {
  const CLI = new URL('./cli.ts', import.meta.url).pathname;
  const cli = (args: string[], input = '') => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });

  it('odrzuca zmianę pliku chronionego z kodem wyjścia 1', () => {
    const dir = new URL('../../', import.meta.url).pathname;
    const config = spawnSync(process.execPath, [`${dir}scripts/config/cli.ts`, `${dir}templates/factory.yml`, '--json'], { encoding: 'utf8' });
    const path = `${process.env.TMPDIR ?? '/tmp'}/factory-cli-config-${process.pid}.json`;
    spawnSync('bash', ['-c', `cat > ${path}`], { input: config.stdout });
    assert.equal(cli(['check-paths', '--config', path], 'src/a.ts\n').status, 0);
    const rejected = cli(['check-paths', '--config', path], 'src/a.ts\n.env.local\n');
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /\.env\.local: plik chroniony/);
  });

  it('zaplanowane zadanie w kolejce nie zapowiada startu implementera', () => {
    const planned = { decision: 'planned', summary: 's', expected_level: 'Low', size: { lines: 1, files: 1 } };
    assert.match(planComment(planned), /## Plan fabryki: plan gotowy, implementer rusza/);
    const queued = planComment(planned, 'Czeka na #6: wspólne pliki `a.vue`.', [], 'queue');
    assert.match(queued, /## Plan fabryki: plan gotowy, zadanie czeka w kolejce/);
    assert.match(queued, /_Czeka na #6/);
    assert.match(planComment(planned, 'Napisz /approve.', [], 'approval'), /czeka na Twoją zgodę na nowe zależności/);
  });

  it('znajduje plan w komentarzach issue i blok implementacji w opisie PR', () => {
    const comment = planComment({ decision: 'planned', summary: 's', expected_level: 'Low', size: { lines: 1, files: 1 } });
    const found = cli(['find-plan'], JSON.stringify([{ body: comment, user: { login: 'github-actions[bot]' } }]));
    assert.equal(JSON.parse(found.stdout).decision, 'planned');
    const body = prBody({ issue: 9, bugfix: false, acceptance: [], assumptions: [] });
    assert.equal(JSON.parse(cli(['find-implementation'], JSON.stringify({ body })).stdout).issue, 9);
    assert.equal(cli(['find-plan'], '[]').status, 1);
  });

  it('nieznana podkomenda kończy się błędem', () => {
    const result = cli(['merge']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /nieznana podkomenda: merge/);
  });
});
