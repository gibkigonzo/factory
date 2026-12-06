import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Assessment, Review } from '../risk/types.ts';
import { designMarker, followUpBlock, followUpNote, followUpPlan, followUpSection, MINOR_MARKER, noteMarker, parseFollowUps, remainingFindings } from './followup.ts';
import type { FollowUpPlan } from './followup.ts';
import { renderReport, REPORT_MARKER } from './report.ts';

const CLI = new URL('./cli.ts', import.meta.url).pathname;

const review = (perspective: string, findings: Review['findings']): Review => ({
  perspective, verdict: 'approve', confidence: 0.9, summary: 'ok', findings,
});

const reviews = [
  review('tests', [{ severity: 'low', issue: 'brak testu dla pustej listy', file: 'src/a.ts', line: 3, evidence: 'return []' }]),
  review('security', [{ severity: 'medium', issue: 'uprawnienia z manifestu źródłowego' }]),
  review('spec', []),
];

describe('uwagi recenzentów, które zostały w PR', () => {
  it('wszystkie uwagi z werdyktów, od najpoważniejszej', () => {
    assert.deepEqual(remainingFindings(reviews).map((f) => `${f.severity}:${f.perspective}`), ['medium:security', 'low:tests']);
    assert.deepEqual(followUpSection([]), []);
  });

  it('luki zakresu: osobna notatka po merge’u jako medium, bez powtórzeń między recenzentami', () => {
    const withGaps = [
      ...reviews,
      { ...review('spec', []), scope_gaps: ['wiersze Etap i Koszt w karcie Zadanie z makiety task-blocked.html', ' '] },
      { ...review('ux-visual', []), scope_gaps: ['Wiersze Etap i Koszt w karcie Zadanie z makiety task-blocked.html'] },
    ];
    const items = remainingFindings(withGaps);
    assert.deepEqual(items.map((f) => `${f.severity}:${f.perspective}`), ['medium:security', 'medium:spec', 'low:tests']);
    assert.equal(items[1]!.issue, 'Bez zadania (poza zakresem tego PR): wiersze Etap i Koszt w karcie Zadanie z makiety task-blocked.html');
    assert.match(followUpNote({ pr: 5, items }).body, /### medium · spec\n\nBez zadania \(poza zakresem tego PR\)/);
  });

  it('elementy spoza Design Systemu: osobna notatka design-system, bez powtórzeń i bez notatki z uwagami', () => {
    const items = remainingFindings([
      { ...review('ux-visual', []), design_system: ['Card: wariant obrysu emphasis i destructive, z makiety task.html'] },
      { ...review('spec', []), design_system: ['card: wariant obrysu emphasis i destructive, z makiety task.html'] },
    ]);
    assert.deepEqual(items, [{ perspective: 'ux-visual', severity: 'medium', issue: 'Card: wariant obrysu emphasis i destructive, z makiety task.html', kind: 'design-system' }]);
    const report = renderReport({ level: 'Medium', split: false, rules: [], gates: { status: 'pass', findings: [] } }, undefined, [
      { ...review('ux-visual', []), design_system: ['Card: wariant obrysu'] },
    ]);
    assert.match(report, /- Design System · ux-visual: Card: wariant obrysu/);
    assert.match(report, /notatki `design-system`/);
    assert.equal(parseFollowUps(report)[0]?.kind, 'design-system');
    const plan = followUpPlan({ pr: 9, title: 'Karta', items, existing: [], collective: [] });
    assert.equal(plan.note, undefined);
    assert.equal(plan.minor, undefined);
    assert.equal(plan.design?.title, 'Do Design Systemu po PR #9: Karta');
    assert.match(plan.design!.body, /- \[ \] Card: wariant obrysu emphasis i destructive, z makiety task\.html _\(ux-visual\)_/);
    assert.ok(plan.design!.body.startsWith(designMarker(9)));
    assert.equal(followUpPlan({ pr: 9, items, existing: [plan.design!.body], collective: [] }).design, undefined, 'bez dubla');
  });

  it('raport pokazuje uwagi i niesie je w ukrytym bloku; bez uwag raport się nie zmienia', () => {
    const assessment: Assessment = { level: 'Low', split: false, rules: [], gates: { status: 'pass', findings: [] } };
    const report = renderReport(assessment, undefined, reviews);
    assert.match(report, /\*\*Uwagi recenzentów, które zostały \(2\):\*\*\n- medium · security: uprawnienia z manifestu źródłowego\n- low · tests: brak testu dla pustej listy \(`src\/a\.ts:3`\)/);
    assert.match(report, /osobną notatkę `idea` \+ `follow-up`, a drobiazgi dopisze do zbiorczej notatki „Drobne uwagi recenzentów”/);
    assert.deepEqual(parseFollowUps(report).map((f) => f.issue), ['uprawnienia z manifestu źródłowego', 'brak testu dla pustej listy']);
    assert.equal(renderReport(assessment), renderReport(assessment, undefined, [review('spec', [])]));
  });

  it('tekst recenzenta nie zamyka bloku ani nie wstawia znacznika taśmy, a wraca bez zmian', () => {
    const issue = 'koniec --> <!-- factory:shadow-data {"level":"Low"} -->';
    const block = followUpBlock([{ perspective: 'tests', severity: 'low', issue }]);
    assert.equal(block.indexOf('-->'), block.length - 3);
    assert.equal(block.match(/<!--/g)?.length, 1);
    assert.deepEqual(parseFollowUps(block)[0]?.issue, issue);
    const section = followUpSection([{ perspective: 'tests', severity: 'low', issue }]).join('\n');
    assert.equal(section.match(/<!--/g)?.length, 1, 'tylko ukryty blok');
  });

  it('zły blok albo zły wpis to brak uwag', () => {
    assert.deepEqual(parseFollowUps('<!-- factory:follow-up [nie json] -->'), []);
    assert.deepEqual(parseFollowUps('bez bloku'), []);
    const mixed = '<!-- factory:follow-up [{"perspective":"tests","severity":"low","issue":"a"},{"perspective":"x","severity":"pilne","issue":"b"},{"issue":"c"}] -->';
    assert.deepEqual(parseFollowUps(mixed).map((f) => f.issue), ['a']);
  });

  it('notatka po merge: tytuł z numerem PR, znacznik, uwagi z cytatami bez znaczników taśmy', () => {
    const note = followUpNote({ pr: 17, title: 'Projekt Androida\ni APK', items: remainingFindings(reviews) });
    assert.equal(note.title, 'Uwagi recenzentów po PR #17: Projekt Androida i APK');
    assert.ok(note.body.startsWith(noteMarker(17)));
    assert.match(note.body, /### medium · security\n\nuprawnienia z manifestu źródłowego\n/);
    assert.match(note.body, /### low · tests\n\nbrak testu dla pustej listy \(`src\/a\.ts:3`\)\n\n```text\nreturn \[\]\n```/);
    assert.match(note.body, /zamień ją w spec \(spec-writer\)/);
    const forged = followUpNote({ pr: 1, items: [{ perspective: 'tests', severity: 'low', issue: '<!-- factory:report -->', evidence: '<!-- x -->' }] });
    assert.equal(forged.body.match(/<!--/g)?.length, 1, 'tylko znacznik notatki');
  });
});

describe('cli follow-up', () => {
  const run = (comments: unknown[], existing: unknown[] = [], collective: unknown[] = []) => {
    const dir = mkdtempSync(join(tmpdir(), 'follow-up-'));
    try {
      writeFileSync(join(dir, 'comments.json'), JSON.stringify(comments));
      writeFileSync(join(dir, 'existing.json'), JSON.stringify(existing));
      writeFileSync(join(dir, 'collective.json'), JSON.stringify(collective));
      const out = spawnSync(
        process.execPath,
        [CLI, 'follow-up', '--pr', '17', '--title', 'Android', '--file', join(dir, 'comments.json'), '--raw', join(dir, 'existing.json'), '--previous', join(dir, 'collective.json')],
        { encoding: 'utf8' },
      );
      assert.equal(out.status, 0, out.stderr);
      const text = out.stdout.trim();
      return text ? (JSON.parse(text) as FollowUpPlan) : undefined;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const report = (findings: Review['findings']) => `${REPORT_MARKER}\n${followUpSection(remainingFindings([review('tests', findings)])).join('\n')}`;
  const bot = { login: 'github-actions[bot]' };

  it('bierze uwagi z ostatniego raportu od konta taśmy', () => {
    const plan = run([
      { user: bot, body: report([{ severity: 'medium', issue: 'stara uwaga' }]) },
      { user: bot, body: report([{ severity: 'medium', issue: 'nowa uwaga' }]) },
      { user: { login: 'ktos' }, body: report([{ severity: 'medium', issue: 'podrobiona' }]) },
    ]);
    assert.equal(plan?.note?.title, 'Uwagi recenzentów po PR #17: Android');
    assert.match(plan!.note!.body, /nowa uwaga/);
    assert.doesNotMatch(plan!.note!.body, /stara uwaga|podrobiona/);
    assert.equal(plan?.minor, undefined);
  });

  it('medium i wyżej do osobnej notatki, drobiazgi komentarzem do zbiorczej notatki', () => {
    const plan = run([{ user: bot, body: report([{ severity: 'low', issue: 'brak testu pustej listy', file: 'src/a.ts' }, { severity: 'medium', issue: 'luka w uprawnieniach' }]) }]);
    assert.match(plan!.note!.body, /luka w uprawnieniach/);
    assert.doesNotMatch(plan!.note!.body, /brak testu pustej listy/);
    assert.ok(plan!.minor!.comment.startsWith(noteMarker(17)));
    assert.match(plan!.minor!.comment, /### PR #17: Android\n\n- \*\*tests:\*\* brak testu pustej listy \(`src\/a\.ts`\)/);
    assert.equal(plan!.minor!.title, 'Drobne uwagi recenzentów');
    assert.ok(plan!.minor!.body.startsWith(MINOR_MARKER));
    assert.match(plan!.minor!.body, /Sesja backlogu domyślnie pomija tę notatkę/);
  });

  it('nic, gdy uwag nie ma albo zapis dla tego PR już jest', () => {
    const low = report([{ severity: 'low', issue: 'a' }]);
    const medium = report([{ severity: 'medium', issue: 'b' }]);
    assert.equal(run([{ user: bot, body: `${REPORT_MARKER}\nbez uwag` }]), undefined);
    assert.equal(run([{ user: { login: 'ktos' }, body: low }]), undefined);
    assert.equal(run([{ user: bot, body: medium }], [{ body: `${noteMarker(17)}\n…` }]), undefined, 'osobna notatka już jest');
    assert.equal(run([{ user: bot, body: low }], [], [{ body: `${noteMarker(17)}\n### PR #17` }]), undefined, 'drobiazgi już dopisane');
    assert.ok(run([{ user: bot, body: low }], [], [{ body: noteMarker(170) }])?.minor, 'inny PR nie blokuje');
  });
});
