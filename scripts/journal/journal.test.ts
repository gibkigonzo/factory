import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import type { Assessment } from '../risk/types.ts';
import { collectIssueTasks, collectLineProblems, collectQueueWaits, collectRecords, factoryIssues, issueOf, queueFileStats, stopState } from './collect.ts';
import { journalCsv, journalJson, problemsCsv, taskRows } from './export.ts';
import { lineProblemBlock, queueWaitBlock } from '../workflow/render.ts';
import type { PrRecord } from './collect.ts';
import { decide, parseReady, readyComment, readyRecord, READY_MARKER } from './ready.ts';
import type { ReadyRecord } from './ready.ts';
import { renderJournal } from './journal.ts';
import { computeMetrics } from './metrics.ts';
import { roundComment } from '../workflow/loop.ts';
import { usageBlock } from '../workflow/usage.ts';
import type { Usage } from '../workflow/usage.ts';

const spend = (stage: Usage['stage'], cost: number, output = 1000): Usage => ({
  stage, count: 1, cost, turns: 3, ms: 1000, input: 10, output, cacheRead: 0, cacheWrite: 0,
});

/** Dawny werdykt trybu cienia z dowolnymi danymi. */
function legacyBody(record: object): string {
  return `<!-- factory:shadow -->\n<!-- factory:shadow-data ${JSON.stringify(record)} -->`;
}

function assessment(overrides: Partial<Assessment> = {}): Assessment {
  return { level: 'Low', split: false, rules: [], gates: { status: 'pass', findings: [] }, ...overrides };
}

const ready = (level: ReadyRecord['level'], at = '2026-11-01T10:00:00Z'): NonNullable<PrRecord['ready']> => ({
  record: { pr: 1, round: 0, level, action: 'review', top: 'strefa security', reviews: [] },
  at,
});

let next = 1;
function pr(overrides: Partial<PrRecord> = {}): PrRecord {
  return { number: next++, title: 'zmiana', state: 'merged', createdAt: '2026-11-01T09:00:00Z', rounds: 0, ...overrides };
}

describe('akcja po ocenie', () => {
  it('każdy poziom czeka na właściciela; fabryka niczego nie scala', () => {
    for (const level of ['Low', 'Medium', 'High'] as const) assert.equal(decide(assessment({ level })), 'review');
  });

  it('podział i blokada bramek jakości mają pierwszeństwo', () => {
    assert.equal(decide(assessment({ split: true, gates: { status: 'block', findings: [] } })), 'split');
    assert.equal(decide(assessment({ gates: { status: 'block', findings: [] } })), 'fix-gates');
    assert.equal(decide(assessment({ gates: { status: 'warn', findings: [] } })), 'review');
  });
});

describe('komentarz „Gotowe do Twojej decyzji”', () => {
  const record = readyRecord(
    7,
    assessment({ level: 'Medium' }),
    { review_rounds: 2, reviews: [{ perspective: 'tests', verdict: 'approve', confidence: 0.7, summary: 's', findings: [] }] },
    [spend('review', 0.4)],
  );

  it('zapisuje rundę, poziom, akcję, najważniejszy powód, recenzentów i zużycie', () => {
    assert.deepEqual({ ...record, top: undefined }, {
      pr: 7,
      round: 2,
      level: 'Medium',
      action: 'review',
      top: undefined,
      reviews: [{ perspective: 'tests', verdict: 'approve', confidence: 0.7 }],
      usage: [spend('review', 0.4)],
    });
    assert.equal(typeof record.top, 'string');
  });

  it('mówi właścicielowi, że PR czeka, i ile uwagi wymaga', () => {
    const body = readyComment({ ...record, top: 'zmiana w `src/lib/**` (strefa shared)' });
    assert.ok(body.startsWith(READY_MARKER));
    assert.match(body, /## Gotowe do Twojej decyzji · runda 2/);
    assert.match(body, /PR czeka na Twoją decyzję\. Poziom \*\*Medium\*\*: warto przejrzeć uważnie\./);
    assert.match(body, /\*\*Najważniejszy powód:\*\* zmiana w `src\/lib\/\*\*` \(strefa shared\)\./);
    assert.doesNotMatch(body, /👍|scaliłaby|tryb cienia/i);
    assert.match(readyComment({ ...record, action: 'split' }), /wraca do planera/);
  });

  it('dane wracają bez zmian, a podrobione albo uszkodzone są odrzucane', () => {
    assert.deepEqual(parseReady(readyComment(record)), record);
    assert.equal(parseReady(`<!-- factory:ready-data ${JSON.stringify(record)} -->`), undefined, 'bez znacznika');
    assert.equal(parseReady(`${READY_MARKER}\n<!-- factory:ready-data {"pr": 7, -->`), undefined);
    assert.equal(parseReady(`${READY_MARKER}\n<!-- factory:ready-data ${JSON.stringify({ ...record, action: 'merge' })} -->`), undefined);
    assert.equal(parseReady(`${READY_MARKER}\n<!-- factory:ready-data ${JSON.stringify({ ...record, level: 'Critical' })} -->`), undefined);
  });

  it('dawny werdykt trybu cienia czyta jako PR do przeglądu z poziomem i zużyciem', () => {
    const old = { pr: 7, round: 1, level: 'Medium', action: 'veto-window', reviews: [], usage: [spend('assess', 0.1)] };
    assert.deepEqual(parseReady(legacyBody(old)), { pr: 7, round: 1, level: 'Medium', action: 'review', top: '', reviews: [], usage: [spend('assess', 0.1)] });
    assert.equal(parseReady(legacyBody({ ...old, level: 'High', action: 'escalate' }))?.action, 'review');
    assert.equal(parseReady(legacyBody({ ...old, action: 'split' }))?.action, 'split');
  });
});

describe('dane z GitHuba', () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-journal-data-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (path: string, value: unknown) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), typeof value === 'string' ? value : JSON.stringify(value));
  };
  const comment = (id: number, record: ReadyRecord, login = 'github-actions[bot]') => ({
    id,
    body: readyComment(record),
    user: { login },
    created_at: `2026-11-0${id % 9}T10:00:00Z`,
  });
  const low: ReadyRecord = { pr: 10, round: 0, level: 'Low', action: 'review', top: 'mała zmiana', reviews: [] };
  const high: ReadyRecord = { pr: 11, round: 1, level: 'High', action: 'review', top: 'strefa security', reviews: [] };
  const typecheck = { stage: 'implement', problem: 'typecheck wypisuje szum vue-tsc', at: '2026-11-06T08:00:00Z' };

  write('prs.json', [
    {
      number: 10, title: 'Low scalony', state: 'MERGED', createdAt: '2026-11-01T09:00:00Z',
      mergedAt: '2026-11-02T12:00:00Z', closedAt: '2026-11-02T12:00:00Z', headRefName: 'factory/1-a',
      labels: [{ name: 'factory:round-1' }, { name: 'factory:round-2' }, { name: 'risk:low' }],
      closingIssuesReferences: [{ number: 1 }],
      body: `Closes #1\n${usageBlock([spend('implement', 0.6), spend('implement', 0.2)])}`,
    },
    {
      number: 11, title: 'High zamknięty', state: 'CLOSED', createdAt: '2026-11-01T09:00:00Z',
      closedAt: '2026-11-03T09:00:00Z', headRefName: 'factory/2-b', closingIssuesReferences: [],
    },
    { number: 12, title: 'nie z fabryki', state: 'OPEN', createdAt: '2026-11-01T09:00:00Z', headRefName: 'feature/x' },
    { number: 13, title: 'z forka', state: 'OPEN', createdAt: '2026-11-01T09:00:00Z', headRefName: 'factory/9-x', isCrossRepository: true },
    {
      number: 14, title: 'bez powiązań po merge', state: 'MERGED', createdAt: '2026-11-04T09:00:00Z',
      mergedAt: '2026-11-04T12:00:00Z', headRefName: 'factory/7-bez-powiazan', closingIssuesReferences: [],
      body: `${lineProblemBlock(typecheck)}\n${lineProblemBlock(typecheck)}`,
    },
  ]);
  write('issues/7.json', { created_at: '2026-11-04T08:00:00Z' });
  write('comments/10.json', [
    { ...comment(1, low), body: legacyBody({ ...low, level: 'Medium', action: 'veto-window', usage: [spend('review', 0.5), spend('assess', 0.1)] }) },
    comment(2, { ...low, usage: [spend('review', 0.4)] }),
    comment(3, { ...high, usage: [spend('review', 99)] }, 'mallory'),
  ]);
  write('plans/1.json', [{ body: `plan\n${usageBlock([spend('plan', 0.3)])}` }]);
  write('comments/11.json', [comment(4, high)]);
  write('events/1.json', [
    { event: 'labeled', label: { name: 'ready' }, created_at: '2026-11-01T08:00:00Z' },
    { event: 'labeled', label: { name: 'ready' }, created_at: '2026-10-31T08:00:00Z' },
  ]);
  write('issue-list.json', [
    { number: 1, title: 'Low scalony', state: 'CLOSED', labels: [{ name: 'planned' }], createdAt: '2026-10-31T07:00:00Z' },
    { number: 20, title: 'Zablokowane', state: 'OPEN', labels: [{ name: 'planned' }, { name: 'blocked' }], createdAt: '2026-11-05T07:00:00Z' },
    { number: 21, title: 'Odrzucone', state: 'CLOSED', labels: [{ name: 'rejected' }], createdAt: '2026-11-05T07:00:00Z', closedAt: '2026-11-06T07:00:00Z' },
    { number: 22, title: 'Zwykłe issue', state: 'OPEN', labels: [{ name: 'bug' }], createdAt: '2026-11-05T07:00:00Z' },
  ]);
  write('plans/20.json', [
    { body: `plan\n${usageBlock([spend('plan', 0.4)])}\n${lineProblemBlock({ stage: 'plan', problem: 'Brak komendy lint', at: '2026-11-05T08:00:00Z' })}` },
    { body: `<!-- factory:blocked -->\nblokada\n${usageBlock([spend('implement', 0.3)])}` },
  ]);
  write('stopped.json', [{ number: 40, createdAt: '2026-11-07T09:00:00Z', body: 'Taśma\n<!-- factory:stop {"reason":"szum typecheck \\u003cvue-tsc\\u003e","from":"30"} -->' }]);

  it('bierze tylko PR-y fabryki z tego repo i ostatnią ocenę od konta taśmy', () => {
    const [ten, eleven, fourteen, ...rest] = collectRecords(dir).sort((a, b) => a.number - b.number);
    assert.equal(rest.length, 0);
    assert.equal(fourteen!.number, 14);
    assert.deepEqual(ten, {
      number: 10, issue: 1, title: 'Low scalony', state: 'merged', createdAt: '2026-11-01T09:00:00Z',
      mergedAt: '2026-11-02T12:00:00Z', closedAt: '2026-11-02T12:00:00Z', readyAt: '2026-10-31T08:00:00Z',
      rounds: 2, ready: { record: { ...low, usage: [spend('review', 0.4)] }, at: '2026-11-02T10:00:00Z' },
      usage: ten!.usage,
    });
    assert.equal(eleven!.state, 'closed');
    assert.equal(eleven!.ready?.record.level, 'High');
  });

  it('issue bierze z nazwy gałęzi; bez zdarzenia ready liczy od założenia issue', () => {
    assert.equal(issueOf({ headRefName: 'factory/12-menu', closingIssuesReferences: [{ number: 3 }] }), 12);
    assert.equal(issueOf({ headRefName: 'factory/menu', closingIssuesReferences: [{ number: 3 }] }), 3);
    assert.equal(issueOf({ headRefName: 'factory/menu' }), undefined);
    assert.deepEqual(factoryIssues(dir), [1, 2, 7, 20, 21], 'także issue z etykietami taśmy bez PR');
    const records = collectRecords(dir);
    assert.equal(records.find((r) => r.number === 14)?.readyAt, '2026-11-04T08:00:00Z');
    // #10: od ready 31.10 8:00 do merge'u 2.11 12:00 to 52 h; #14: od założenia 8:00 do 12:00 to 4 h.
    assert.equal(computeMetrics(records).medianHoursToMerge, (52 + 4) / 2);
  });

  it('koszt recenzji rundy odesłanej do implementera bierze z komentarza rundy, bez podróbek', () => {
    const own = mkdtempSync(join(tmpdir(), 'factory-rounds-'));
    try {
      const named = (name: string, cost: number) => ({ ...spend('review', cost), name });
      writeFileSync(join(own, 'prs.json'), JSON.stringify([
        { number: 40, title: 'Pętla', state: 'OPEN', createdAt: '2026-11-01T09:00:00Z', headRefName: 'factory/39-petla', body: '' },
      ]));
      mkdirSync(join(own, 'comments'));
      writeFileSync(join(own, 'comments', '40.json'), JSON.stringify([
        { id: 1, body: readyComment({ pr: 40, round: 1, level: 'Low', action: 'review', top: 'x', reviews: [], usage: [named('spec', 0.2)] }), user: { login: 'github-actions[bot]' }, created_at: '2026-11-02T10:00:00Z' },
      ]));
      mkdirSync(join(own, 'rounds'));
      writeFileSync(join(own, 'rounds', '40.json'), JSON.stringify([
        { body: roundComment({ reviews: [], round: 0, maxRounds: 3 }, [named('spec', 0.3), named('tests', 0.1)]) },
        { body: `nie runda\n${usageBlock([named('spec', 50)])}` },
      ]));
      const usage = collectRecords(own)[0]!.usage!;
      assert.deepEqual(usage.map((u) => [u.name, u.count, u.cost]), [['spec', 2, 0.5], ['tests', 1, 0.1]]);
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  });

  it('zużycie zbiera z planu, opisu PR i wszystkich ocen bota (także dawnych werdyktów), zsumowane na etap', () => {
    const ten = collectRecords(dir).find((r) => r.number === 10);
    assert.deepEqual(ten?.usage?.map((u) => [u.stage, u.count, u.cost]), [
      ['plan', 1, 0.3],
      ['implement', 2, 0.8],
      ['review', 2, 0.9],
      ['assess', 1, 0.1],
    ]);
    const m = computeMetrics(collectRecords(dir)).cost;
    assert.equal(m?.prs, 1, 'tylko PR z pomiarem');
    assert.equal(m?.perPr.toFixed(2), '2.10');
    assert.deepEqual(m?.stages.map((s) => [s.stage, s.perPr.toFixed(2)]), [['plan', '0.30'], ['implement', '0.80'], ['review', '0.90'], ['assess', '0.10']]);
  });

  it('koszt recenzentów osobno i podział wyjścia w dzienniku', () => {
    const record = (number: number, usage: Usage[]) => ({ number, title: `PR ${number}`, usage }) as never;
    const named = (name: string, cost: number) => ({ ...spend('review', cost), name, chars: { thinking: 6, text: 2, tools: 2 } });
    const m = computeMetrics([record(1, [named('security', 0.4), named('tests', 0.1)]), record(2, [named('security', 0.2), spend('plan', 0.3)])]).cost!;
    assert.deepEqual(m.reviewers.map((r) => [r.name, r.perPr.toFixed(2)]), [['security', '0.30'], ['tests', '0.10']]);
    assert.deepEqual(m.output, { thinking: 0.6, text: 0.2, tools: 0.2 });
    const body = renderJournal([record(1, [named('security', 0.4), named('tests', 0.1)])], 'teraz');
    assert.match(body, /- Recenzenci, średnio na PR: security 0,40 USD · tests 0,10 USD/);
    assert.match(body, /- Wyjście \(znaki\): rozumowanie 60% · tekst 20% · narzędzia, w tym kod 20%/);
  });

  it('zadania bez PR: po etykietach taśmy, z kosztem planu i zablokowanej implementacji', () => {
    const tasks = collectIssueTasks(dir);
    assert.deepEqual(tasks.map((t) => [t.issue, t.state, t.labels.join('+')]), [[21, 'closed', 'rejected'], [20, 'open', 'planned+blocked']]);
    assert.deepEqual(tasks.find((t) => t.issue === 20)?.usage?.map((u) => [u.stage, u.cost]), [['plan', 0.4], ['implement', 0.3]]);
    assert.equal(tasks.find((t) => t.issue === 21)?.usage, undefined);
  });

  it('statystyki w plikach: wiersz na zadanie, poziom i powód, koszt na etap i recenzenta, bezpieczne komórki CSV', () => {
    const named = (name: string, cost: number) => ({ ...spend('review', cost), name });
    const prs = collectRecords(dir).map((r) => (r.number === 10 ? { ...r, usage: [...(r.usage ?? []), named('security', 0.25)] } : r));
    const rows = taskRows([...prs, { number: 30, title: '=HYPERLINK("x")', state: 'open', createdAt: 'x', rounds: 0 }], collectIssueTasks(dir));
    assert.deepEqual(rows.map((r) => [r.issue, r.pr]), [[undefined, 30], [21, undefined], [20, undefined], [7, 14], [2, 11], [1, 10]], 'od najnowszego numeru');
    const csv = journalCsv(rows).split('\n');
    const line = (start: string) => csv.find((l) => l.startsWith(start))!;
    assert.equal(csv[0], 'zadanie,pr,tytul,stan,poziom,powod,rundy,gotowe,scalone,koszt_usd,plan_usd,implementacja_usd,recenzja_usd,ocena_ryzyka_usd,przeglad_architektury_usd,tokeny_wyjscia,recenzent_security_usd');
    assert.equal(line('20,'), '20,,Zablokowane,bez PR (blocked),,,0,,,0.7,0.4,0.3,,,,2000,');
    assert.equal(line('21,'), '21,,Odrzucone,"bez PR (rejected), zamknięte",,,0,,,0,,,,,,0,');
    assert.ok(line('1,10,').startsWith('1,10,Low scalony,scalony,Low,mała zmiana,2,2026-10-31T08:00:00Z,2026-11-02T12:00:00Z,2.35,0.3,0.8,1.15,0.1,'), line('1,10,'));
    assert.ok(line('1,10,').endsWith(',0.25'));
    assert.equal(line(',30,'), `,30,"'=HYPERLINK(""x"")",otwarty,,,0,,,0,,,,,,0,`, 'tytuł nie uruchomi formuły w arkuszu');
    const json = JSON.parse(journalJson(rows, '2026-11-11T08:00:00Z'));
    assert.equal(json.tasks, 6);
    assert.equal(json.cost, 3.05);
    assert.equal(json.rows[5].reviewers.security, 0.25);
    assert.equal(json.rows[5].level, 'Low');
    assert.equal(json.rows[5].top, 'mała zmiana');
    assert.equal(json.rows[4].level, 'High');
  });

  it('problemy taśmy: z planu, blokady i opisu PR, bez powtórzeń, od najnowszego; stan zatrzymanej taśmy', () => {
    assert.deepEqual(collectLineProblems(dir), [
      { ...typecheck, issue: 7, pr: 14 },
      { stage: 'plan', problem: 'Brak komendy lint', at: '2026-11-05T08:00:00Z', issue: 20 },
    ]);
    assert.deepEqual(stopState(dir), { issue: 40, since: '2026-11-07T09:00:00Z', reason: 'szum typecheck <vue-tsc>' });
    const csv = problemsCsv(collectLineProblems(dir)).split('\n');
    assert.equal(csv[0], 'zgloszono,etap,zadanie,pr,problem');
    assert.equal(csv[1], '2026-11-06T08:00:00Z,implement,7,14,typecheck wypisuje szum vue-tsc');
    const json = JSON.parse(journalJson([], 'teraz', { problems: collectLineProblems(dir), stopped: stopState(dir) }));
    assert.equal(json.lineProblems.length, 2);
    assert.equal(json.stopped.issue, 40);
  });
});

describe('metryki', () => {
  it('liczy poziomy z ostatniej oceny, rundy poprawek i medianę czasu od ready do merge’u', () => {
    const records = [
      pr({ rounds: 2, readyAt: '2026-11-01T00:00:00Z', mergedAt: '2026-11-01T10:00:00Z', ready: ready('Low') }),
      pr({ rounds: 0, readyAt: '2026-11-01T00:00:00Z', mergedAt: '2026-11-01T02:00:00Z', ready: ready('High') }),
      pr({ state: 'closed', rounds: 1, ready: ready('Medium') }),
      pr({ state: 'open', rounds: 5, ready: ready('Medium') }),
      pr({ state: 'open' }),
    ];
    const m = computeMetrics(records);
    assert.equal(m.assessed, 4);
    assert.deepEqual(m.levels, { Low: 1, Medium: 2, High: 1 });
    assert.equal(m.avgRounds, 1, 'tylko zakończone PR-y');
    assert.equal(m.medianHoursToMerge, 6);
  });

  it('bez danych metryki są puste', () => {
    const m = computeMetrics([]);
    assert.equal(m.assessed, 0);
    assert.equal(m.avgRounds, undefined);
    assert.equal(m.medianHoursToMerge, undefined);
    assert.equal(m.cost, undefined);
  });
});

describe('dziennik', () => {
  it('pokazuje rozkład poziomów i listę PR-ów z poziomem', () => {
    const records = [
      pr({ number: 42, title: 'Przycisk', state: 'closed', ready: ready('High') }),
      pr({ number: 43, title: 'Za duże', state: 'open', ready: { ...ready('High'), record: { ...ready('High').record, action: 'split' } } }),
      pr({ number: 41, title: 'Menu', state: 'open' }),
    ];
    const body = renderJournal(records, '2026-11-07 10:00 UTC');
    assert.match(body, /^## Metryki\n\n- PR z oceną: 2 · Low: 0 · Medium: 0 · High: 2/);
    assert.match(body, /- #42 Przycisk · High · zamknięty bez merge'u/);
    assert.match(body, /- #43 Za duże · High, do podziału · otwarty/);
    assert.match(body, /- #41 Menu · bez oceny · otwarty/);
    assert.match(body, /_Aktualizacja: 2026-11-07 10:00 UTC\./);
    assert.doesNotMatch(body, /Bramka|fałszywe Low|Zgodność/);
  });

  it('koszt: średnio na PR i na etap, a przy PR suma', () => {
    const records = [
      pr({ number: 50, title: 'A', usage: [spend('implement', 1), spend('review', 0.5, 3000)] }),
      pr({ number: 51, title: 'B', usage: [spend('implement', 0.5, 2000)] }),
      pr({ number: 52, title: 'C' }),
    ];
    const body = renderJournal(records, 'teraz');
    assert.match(body, /- PR z pomiarem: 2, średnio 1,00 USD i 3000 tokenów wyjścia na PR/);
    assert.match(body, /- Etapy, średnio na PR: implementacja 0,75 USD · recenzja 0,25 USD/);
    assert.match(body, /- #50 A · bez oceny · scalony · 1,50 USD/);
    assert.match(body, /- #52 C · bez oceny · scalony\n/);
    assert.match(body, /- Razem wszystkie zadania: 2,00 USD/);
    assert.doesNotMatch(body, /journal\.csv/);
    const task = { issue: 60, title: 'Blokada', state: 'open', labels: ['blocked'], createdAt: 'x', usage: [spend('plan', 0.5)] } as const;
    const full = renderJournal(records, 'teraz', { tasks: [task as never], filesUrl: 'https://example.test/blob/factory-journal' });
    assert.match(full, /- Zadania bez PR \(blokada, podział, odrzucenie, czekające\): 1, razem 0,50 USD\n- Razem wszystkie zadania: 2,50 USD/);
    assert.match(full, /\[journal\.csv\]\(https:\/\/example\.test\/blob\/factory-journal\/journal\.csv\) \(tabela\)/);
  });

  it('zatrzymana taśma na górze dziennika i zbiorcza lista problemów taśmy', () => {
    const problems = Array.from({ length: 12 }, (_, i) => ({ stage: 'implement', problem: `Problem ${i}\n z narzędziem`, at: `2026-11-${String(20 - i).padStart(2, '0')}T08:00:00Z`, issue: i + 1 }));
    const body = renderJournal([], 'teraz', { problems, stopped: { issue: 40, since: '2026-11-07T09:15:00Z', reason: 'szum typecheck' } });
    assert.match(body, /^\*\*⏸️ Taśma zatrzymana\*\* od 2026-11-07 09:15 UTC \(#40\): szum typecheck\. [^\n]*`\/start`\.\n\n## Metryki/);
    assert.match(body, /## Problemy taśmy\n\nZgłoszenia agentów [^\n]*: 12\./);
    assert.match(body, /- 2026-11-20 · implementacja \(#1\): Problem 0 z narzędziem/);
    assert.match(body, /- …i 2 starszych \(pełna lista w problemy\.csv\)/);
    assert.match(renderJournal([], 'teraz'), /## Problemy taśmy\n\n- Brak zgłoszeń\./);
    assert.doesNotMatch(renderJournal([], 'teraz'), /Taśma zatrzymana/);
  });

  it('pusty dziennik przed pierwszym PR', () => {
    const body = renderJournal([], 'teraz');
    assert.match(body, /- Jeszcze żadnego\./);
    assert.match(body, /- PR z oceną: 0\n/);
  });

  it('CLI składa dziennik z surowych danych', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-journal-'));
    try {
      writeFileSync(join(dir, 'prs.json'), JSON.stringify([{ number: 5, title: 'Stopka', state: 'OPEN', createdAt: '2026-11-01T09:00:00Z', headRefName: 'factory/5-stopka' }]));
      const cli = new URL('../workflow/cli.ts', import.meta.url).pathname;
      const result = spawnSync(process.execPath, [cli, 'journal', '--raw', dir], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /- #5 Stopka · bez oceny · otwarty/);
      const issues = spawnSync(process.execPath, [cli, 'journal-issues', '--raw', dir], { encoding: 'utf8' });
      assert.equal(issues.stdout.trim(), '5', issues.stderr);
      const out = join(dir, 'out');
      mkdirSync(out);
      const exported = spawnSync(process.execPath, [cli, 'journal-export', '--raw', dir, '--out', out], { encoding: 'utf8' });
      assert.equal(exported.status, 0, exported.stderr);
      assert.match(readFileSync(join(out, 'journal.csv'), 'utf8'), /^zadanie,pr,tytul,[^\n]*\n5,5,Stopka,otwarty,/);
      assert.equal(JSON.parse(readFileSync(join(out, 'journal.json'), 'utf8')).tasks, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('oczekiwania w kolejce na wspólne pliki', () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-queue-waits-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (path: string, value: unknown) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(value));
  };
  const plan = (at: string, wait?: { blocked_by: number[]; files: string[] }) => ({
    body: `<!-- factory:plan -->\nplan${wait ? `\n${queueWaitBlock({ ...wait, at })}` : ''}`,
    created_at: at,
  });
  write('prs.json', [
    { number: 30, title: 'a', state: 'MERGED', createdAt: '2026-12-10T12:00:00Z', headRefName: 'factory/21-a' },
    { number: 31, title: 'b', state: 'OPEN', createdAt: '2026-12-10T09:00:00Z', headRefName: 'factory/20-b' },
  ]);
  write('issue-list.json', [{ number: 22, title: 'c', state: 'OPEN', labels: [{ name: 'queued' }], createdAt: '2026-12-10T00:00:00Z' }]);
  // #21: czekało 2 h na #20 i dostało świeży plan; drugi plan czekał jeszcze 1 h, do PR.
  write('plans/21.json', [
    plan('2026-12-10T09:00:00Z', { blocked_by: [20], files: ['e2e/data.json', 'src/Card.tsx'] }),
    plan('2026-12-10T11:00:00Z', { blocked_by: [20], files: ['e2e/data.json'] }),
  ]);
  // #22 wciąż czeka: liczy się do teraz.
  write('plans/22.json', [plan('2026-12-10T10:00:00Z', { blocked_by: [21], files: ['e2e/data.json'] })]);
  // #20 nie czekało.
  write('plans/20.json', [plan('2026-12-10T08:00:00Z')]);
  const now = '2026-12-10T14:00:00Z';

  it('oczekiwanie kończy następny plan albo PR zadania, a czekające liczy się do teraz', () => {
    const waits = collectQueueWaits(dir, now);
    assert.deepEqual(
      waits.map((w) => [w.issue, w.at.slice(11, 16), w.until?.slice(11, 16), w.hours]),
      [
        [21, '11:00', '12:00', 1],
        [22, '10:00', undefined, 4],
        [21, '09:00', '11:00', 2],
      ],
    );
  });

  it('pliki, które najdłużej zatrzymywały kolejkę, z liczbą oczekiwań i zadań', () => {
    assert.deepEqual(queueFileStats(collectQueueWaits(dir, now)), [
      { file: 'e2e/data.json', waits: 3, tasks: 2, hours: 7 },
      { file: 'src/Card.tsx', waits: 1, tasks: 1, hours: 2 },
    ]);
  });

  it('dziennik i journal.json pokazują oczekiwania', () => {
    const waits = collectQueueWaits(dir, now);
    const text = renderJournal([], '2026-12-10 14:00 UTC', { queueWaits: waits });
    assert.match(text, /## Kolejka\n\n- Oczekiwania na wspólne pliki: 3 \(zadań: 2\), razem 7,0 h, teraz czeka: 1/);
    assert.match(text, /- `e2e\/data.json`: 7,0 h, oczekiwań 3, zadań 2/);
    assert.match(renderJournal([], 'teraz'), /## Kolejka\n\n- Brak oczekiwań na wspólne pliki\./);
    assert.equal((JSON.parse(journalJson([], now, { queueWaits: waits })) as { queueWaits: unknown[] }).queueWaits.length, 3);
  });
});
