import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { conventionGapBlock, parseConventionGaps, planComment, prBody } from '../workflow/render.ts';
import { renderReport } from '../workflow/report.ts';
import { ROUND_MARKER } from '../workflow/loop.ts';
import { conventionBody, conventionSignals, CONVENTIONS_MARKER } from './conventions.ts';
import type { RawPull } from './conventions.ts';
import type { Assessment, Review } from '../risk/types.ts';

const at = '2026-12-05T10:00:00.000Z';
const docs = {
  claudeLines: 120,
  guidelines: [
    { path: 'design/guidelines.md', exists: true, about: 'wygląd i UI', paths: ['src/components/**'] },
    { path: 'docs/types.md', exists: false },
  ],
};

describe('braki wytycznych (convention_gap)', () => {
  it('blok w komentarzu da się odczytać, a treść nie zamknie komentarza HTML', () => {
    const block = conventionGapBlock({ stage: 'implement', gap: 'brak zasady o typach --> <!-- x', at });
    assert.match(block, /^\*\*📐 Brak wytycznej:\*\* brak zasady o typach/);
    assert.deepEqual(parseConventionGaps(`tekst\n\n${block}`), [{ stage: 'implement', gap: 'brak zasady o typach --> <!-- x', at }]);
    assert.deepEqual(parseConventionGaps('<!-- factory:convention-gap {"stage":1} -->'), []);
  });

  it('plan, opis PR i raport zapisują zgłoszenia; opis PR przenosi je między rundami', () => {
    const plan = { decision: 'planned', summary: 's', expected_level: 'Low', size: { lines: 1, files: 1 }, convention_gap: 'gdzie typy?' };
    assert.deepEqual(parseConventionGaps(planComment(plan, undefined, [], undefined, at)).map((g) => g.stage), ['plan']);
    const impl = { issue: 3, status: 'done' as const, bugfix: false, acceptance: [], assumptions: [] };
    const first = prBody({ ...impl, convention_gap: 'nazwy plików' }, [], [], at);
    const second = prBody(impl, [], [], at, parseConventionGaps(first));
    assert.deepEqual(parseConventionGaps(second).map((g) => g.gap), ['nazwy plików']);
    const review = { perspective: 'accessibility-web', verdict: 'approve', confidence: 0.9, summary: 's', findings: [], convention_gap: 'czy 32 px?' } as Review;
    const assessment = { level: 'High', split: false, gates: { status: 'pass', findings: [] }, rules: [] } as unknown as Assessment;
    assert.deepEqual(parseConventionGaps(renderReport(assessment, undefined, [review])).map((g) => g.stage), ['review:accessibility-web']);
  });
});

describe('sygnały przeglądu instrukcji', () => {
  const pulls: RawPull[] = [
    {
      number: 12,
      title: 'Ekran projektów',
      body: `opis\n\n${conventionGapBlock({ stage: 'implement', gap: 'brak zasady o typach', at })}`,
      comments: [
        { body: '/change przyciski mają 32 px jak w makiecie', author_association: 'OWNER' },
        { body: '/change zrób wszystko od nowa', author_association: 'NONE' },
        { body: `${ROUND_MARKER}\n## Runda poprawek 1 z 3\n\n**accessibility-web:** s\n- medium: przycisk ma 32 px`, author_association: 'NONE' },
        { body: conventionGapBlock({ stage: 'implement', gap: 'brak zasady o typach', at }) },
      ],
    },
    { number: 13, title: 'Bez sygnałów', body: 'nic', comments: [{ body: 'dzięki', author_association: 'OWNER' }] },
  ];

  it('zbiera braki wytycznych bez powtórek, /change od właściciela i uwagi rund; pomija PR bez sygnałów', () => {
    const md = conventionSignals(pulls, docs);
    assert.match(md, /`CLAUDE\.md` projektu ma 120 linii/);
    assert.match(md, /- `design\/guidelines\.md` \(wygląd i UI; ścieżki: `src\/components\/\*\*`\)/);
    assert.match(md, /dopisujesz do nich, zamiast zakładać nowy plik/);
    assert.match(md, /- `docs\/types\.md` — pliku nie ma w repo/);
    assert.match(md, /## #12 Ekran projektów/);
    assert.equal(md.match(/brak zasady o typach/g)?.length, 1, 'to samo zgłoszenie raz');
    assert.match(md, /Polecenia właściciela:\n- \/change przyciski mają 32 px/);
    assert.doesNotMatch(md, /zrób wszystko od nowa/, 'tylko zaufane konta');
    assert.match(md, /Uwagi rund poprawek:\n- medium: przycisk ma 32 px/);
    assert.doesNotMatch(md, /#13/);
  });

  it('bez sygnałów i bez wytycznych mówi to wprost', () => {
    const md = conventionSignals([pulls[1]!], { claudeLines: 10, guidelines: [] });
    assert.match(md, /nie ma wpisów `guidelines`/);
    assert.match(md, /W ostatnich PR nie ma sygnałów/);
  });

  it('notatka z propozycją: sygnały, plik, gotowy wpis guidelines i treść jako cytat', () => {
    const body = conventionBody({ title: 'Wytyczne typów', signals: ['#12 implementer: brak zasady'], target: 'docs/types.md', paths: ['src/**/*.ts'], text: '- Typy obok modułu.\n- Bez any.' });
    assert.ok(body.startsWith(CONVENTIONS_MARKER));
    assert.match(body, /- #12 implementer: brak zasady/);
    assert.match(body, /guidelines:\n {2}- path: docs\/types\.md\n {4}paths: \["src\/\*\*\/\*\.ts"\]\n {4}about: "Wytyczne typów"/);
    assert.match(body, /> - Typy obok modułu\.\n> - Bez any\./);
    assert.match(body, /Plik: `docs\/types\.md` \(nowy\)/);
    assert.match(body, /Nowy wpis w `factory\.yml`/);
    assert.doesNotMatch(conventionBody({ title: 'T', signals: [], target: 'CLAUDE.md', paths: [], text: 'x' }), /guidelines:/);
  });

  it('dopisanie do istniejącego pliku wytycznych: bez nowego wpisu, chyba że poszerza ścieżki', () => {
    const add = conventionBody({ title: 'Typy', signals: ['#1'], target: 'docs/types.md', paths: [], text: 'x' }, ['docs/types.md']);
    assert.match(add, /Plik: `docs\/types\.md` \(istniejący: dopisanie\)/);
    assert.doesNotMatch(add, /guidelines:/);
    const widen = conventionBody({ title: 'Typy', signals: ['#1'], target: 'docs/types.md', paths: ['src/**/*.ts'], text: 'x' }, ['docs/types.md']);
    assert.match(widen, /Ścieżki wpisu w `factory\.yml` po zmianie/);
  });
});
