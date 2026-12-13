// Zbiera dane do dziennika taśmy z plików pobranych przez workflow (gh):
//   prs.json                 gh pr list --state all --json number,title,body,state,createdAt,mergedAt,closedAt,headRefName,isCrossRepository,labels,closingIssuesReferences
//   comments/<pr>.json       komentarze PR „Gotowe do Twojej decyzji” (i dawne werdykty trybu cienia)
//   events/<issue>.json      zdarzenia issue (kiedy dostało etykietę ready)
//   issues/<issue>.json      data założenia issue: { created_at }
//   issue-list.json          gh issue list --state all --json number,title,state,labels,createdAt,closedAt
//   stopped.json             gh issue list --label factory:stopped --state open --json number,body,createdAt (/stop)
//   plans/<issue>.json       komentarze bota z planem albo blokadą: [{ body, created_at }] (zużycie planera i zablokowanej
//                            implementacji, oczekiwania w kolejce na wspólne pliki)
//   rounds/<pr>.json         komentarze bota z rundą poprawek: [{ body }] (zużycie recenzji rund odesłanych do implementera)

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROUND_MARKER } from '../workflow/loop.ts';
import { parseLineProblems, parseQueueWaits, PLAN_MARKER } from '../workflow/render.ts';
import type { LineProblem } from '../workflow/render.ts';
import { parseUsageBlocks, sumUsage } from '../workflow/usage.ts';
import type { Usage } from '../workflow/usage.ts';
import { parseReady } from './ready.ts';
import type { ReadyRecord } from './ready.ts';

export interface PrRecord {
  number: number;
  /** Issue zadania, z nazwy gałęzi factory/<numer>-…. */
  issue?: number;
  title: string;
  state: 'open' | 'merged' | 'closed';
  createdAt: string;
  mergedAt?: string;
  closedAt?: string;
  readyAt?: string;
  rounds: number;
  /** Ostatnia ocena: poziom, najważniejszy powód i recenzenci. */
  ready?: { record: ReadyRecord; at: string };
  /** Zużycie wszystkich etapów i rund dla tego PR, zsumowane na etap. */
  usage?: Usage[];
}

interface RawPr {
  number: number;
  title: string;
  body?: string;
  state: string;
  createdAt: string;
  mergedAt?: string | null;
  closedAt?: string | null;
  headRefName: string;
  isCrossRepository?: boolean;
  labels?: { name: string }[];
  closingIssuesReferences?: { number: number }[];
}

interface RawComment {
  id: number;
  body?: string;
  user?: { login?: string };
  created_at: string;
}

const read = <T>(path: string, fallback: T): T => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback);

/** Ostatni komentarz „Gotowe do Twojej decyzji” od konta taśmy. */
function latestReady(dir: string, pr: number): PrRecord['ready'] {
  const found = read<RawComment[]>(join(dir, 'comments', `${pr}.json`), [])
    .filter((c) => c.user?.login === 'github-actions[bot]')
    .flatMap((c) => {
      const record = parseReady(c.body ?? '');
      return record ? [{ record, at: c.created_at }] : [];
    });
  return found[found.length - 1];
}

/**
 * Issue, które zrealizował PR fabryki. Numer jest w nazwie gałęzi `factory/<numer>-<nazwa>`, którą nadaje fabryka.
 * Powiązania PR z issue to tylko zapas: GitHub nie zawsze je zwraca po scaleniu.
 */
export function issueOf(pr: Pick<RawPr, 'headRefName' | 'closingIssuesReferences'>): number | undefined {
  const fromBranch = /^factory\/(\d+)-/.exec(pr.headRefName)?.[1];
  return fromBranch ? Number(fromBranch) : pr.closingIssuesReferences?.[0]?.number;
}

/** Kiedy issue dostało etykietę ready. Bez takiego zdarzenia: data założenia, bo issue założone od razu z etykietą jej nie ma. */
function readyAt(dir: string, issue: number | undefined): string | undefined {
  if (!issue) return undefined;
  const events = read<{ event: string; label?: { name: string }; created_at: string }[]>(join(dir, 'events', `${issue}.json`), []);
  const labeled = events.filter((e) => e.event === 'labeled' && e.label?.name === 'ready').map((e) => e.created_at).sort()[0];
  return labeled ?? read<{ created_at?: string }>(join(dir, 'issues', `${issue}.json`), {}).created_at;
}

function rounds(labels: readonly { name: string }[] = []): number {
  const numbers = labels.map((l) => /^factory:round-(\d+)$/.exec(l.name)?.[1]).filter(Boolean).map(Number);
  return numbers.length > 0 ? Math.max(...numbers) : 0;
}

/** Zużycie z komentarzy bota w issue: plan i implementacje zakończone blokadą (te nie trafiają do opisu PR). */
function issueUsage(dir: string, issue: number | undefined): Usage[] {
  const comments = issue ? read<{ body?: string }[]>(join(dir, 'plans', `${issue}.json`), []) : [];
  return comments.flatMap((c) => parseUsageBlocks(c.body ?? '').filter((u) => u.stage === 'plan' || u.stage === 'implement' || u.stage === 'architecture'));
}

/**
 * Zużycie: plan i blokady (komentarze w issue), implementacja (opis PR), recenzja i ocena (wszystkie werdykty),
 * a recenzja rund odesłanych do implementera z komentarzy rund (te rundy nie mają werdyktu).
 */
function usageOf(dir: string, pr: RawPr, issue: number | undefined): Usage[] {
  const verdicts = read<RawComment[]>(join(dir, 'comments', `${pr.number}.json`), [])
    .filter((c) => c.user?.login === 'github-actions[bot]')
    .flatMap((c) => parseReady(c.body ?? '')?.usage ?? []);
  const rounds = read<{ body?: string }[]>(join(dir, 'rounds', `${pr.number}.json`), [])
    .filter((c) => (c.body ?? '').startsWith(ROUND_MARKER))
    .flatMap((c) => parseUsageBlocks(c.body ?? ''));
  const records = [
    ...issueUsage(dir, issue),
    ...parseUsageBlocks(pr.body ?? '').filter((u) => u.stage === 'implement'),
    ...verdicts.filter((u) => u.stage === 'review' || u.stage === 'assess'),
    ...rounds.filter((u) => u.stage === 'review'),
  ];
  return sumUsage(records);
}

interface RawIssue {
  number: number;
  title: string;
  state: string;
  labels?: { name: string }[];
  createdAt: string;
  closedAt?: string | null;
}

/** Etykiety, które nadaje taśma: issue z którąś z nich jest zadaniem fabryki, także gdy nie powstał PR. */
export const TASK_LABELS = ['ready', 'planned', 'queued', 'needs-approval', 'blocked', 'split', 'rejected', 'factory:architecture'] as const;

function taskIssues(dir: string): RawIssue[] {
  const labels: readonly string[] = TASK_LABELS;
  return read<RawIssue[]>(join(dir, 'issue-list.json'), []).filter((i) => i.labels?.some((l) => labels.includes(l.name)));
}

/** Zadanie fabryki, które nie dało PR: plan zablokowany, podzielony albo odrzucony, czekające albo z blokadą implementacji. */
export interface IssueRecord {
  issue: number;
  title: string;
  state: 'open' | 'closed';
  labels: string[];
  createdAt: string;
  closedAt?: string;
  readyAt?: string;
  usage?: Usage[];
}

/** PR-y fabryki z tego repo: gałęzie factory/*, bez forków. */
function factoryPrs(dir: string): RawPr[] {
  return read<RawPr[]>(join(dir, 'prs.json'), []).filter((pr) => pr.headRefName.startsWith('factory/') && !pr.isCrossRepository);
}

/** Numery issue, dla których workflow ma pobrać zdarzenia, datę założenia i komentarze z planem lub blokadą. */
export function factoryIssues(dir: string): number[] {
  const fromPrs = factoryPrs(dir).map(issueOf).filter((n): n is number => n !== undefined);
  return [...new Set([...fromPrs, ...taskIssues(dir).map((i) => i.number)])].sort((a, b) => a - b);
}

/** Zgłoszony problem taśmy z zadaniem, w którym go zgłoszono. */
export interface LineProblemRecord extends LineProblem {
  issue?: number;
  pr?: number;
}

/**
 * Problemy taśmy z komentarzy planu i blokady w issue oraz z opisów PR fabryki, od najnowszego.
 * Opis PR przenosi zgłoszenia z poprzednich rund, więc to samo zgłoszenie liczy się raz.
 */
export function collectLineProblems(dir: string): LineProblemRecord[] {
  const found = new Map<string, LineProblemRecord>();
  const add = (problem: LineProblem, issue?: number, pr?: number) => {
    const key = `${issue ?? ''}|${problem.stage}|${problem.at}|${problem.problem}`;
    const record: LineProblemRecord = { ...problem };
    if (issue) record.issue = issue;
    if (pr) record.pr = pr;
    if (!found.has(key) || pr) found.set(key, record);
  };
  for (const issue of factoryIssues(dir)) {
    for (const comment of read<{ body?: string }[]>(join(dir, 'plans', `${issue}.json`), [])) {
      for (const problem of parseLineProblems(comment.body ?? '')) add(problem, issue);
    }
  }
  for (const pr of factoryPrs(dir)) {
    for (const problem of parseLineProblems(pr.body ?? '')) add(problem, issueOf(pr), pr.number);
  }
  return [...found.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** Zatrzymana taśma: otwarte issue z etykietą factory:stopped (komenda /stop). */
export interface StopState {
  issue: number;
  since: string;
  reason?: string;
}

const STOP_BLOCK = /<!-- factory:stop (\{.*?\}) -->/s;

export function stopState(dir: string): StopState | undefined {
  const open = read<{ number: number; body?: string; createdAt: string }[]>(join(dir, 'stopped.json'), [])[0];
  if (!open) return undefined;
  const state: StopState = { issue: open.number, since: open.createdAt };
  try {
    const reason = (JSON.parse(STOP_BLOCK.exec(open.body ?? '')?.[1] ?? '{}') as { reason?: unknown }).reason;
    if (typeof reason === 'string' && reason.trim()) state.reason = reason.trim();
  } catch {
    // Bez czytelnego powodu dziennik pokazuje samo zatrzymanie.
  }
  return state;
}

export function collectIssueTasks(dir: string): IssueRecord[] {
  const withPr = new Set(factoryPrs(dir).map(issueOf));
  return taskIssues(dir)
    .filter((i) => !withPr.has(i.number))
    .sort((a, b) => b.number - a.number)
    .map((i) => {
      const record: IssueRecord = {
        issue: i.number,
        title: i.title,
        state: i.state === 'CLOSED' ? 'closed' : 'open',
        labels: (i.labels ?? []).map((l) => l.name),
        createdAt: i.createdAt,
      };
      if (i.closedAt) record.closedAt = i.closedAt;
      const ready = readyAt(dir, i.number);
      if (ready) record.readyAt = ready;
      const usage = sumUsage(issueUsage(dir, i.number));
      if (usage.length) record.usage = usage;
      return record;
    });
}

export function collectRecords(dir: string): PrRecord[] {
  return factoryPrs(dir)
    .sort((a, b) => b.number - a.number)
    .map((pr) => {
      const state = pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : 'open';
      const record: PrRecord = { number: pr.number, title: pr.title, state, createdAt: pr.createdAt, rounds: rounds(pr.labels) };
      const issue = issueOf(pr);
      if (issue) record.issue = issue;
      if (pr.mergedAt) record.mergedAt = pr.mergedAt;
      if (pr.closedAt) record.closedAt = pr.closedAt;
      const ready = readyAt(dir, issue);
      if (ready) record.readyAt = ready;
      const usage = usageOf(dir, pr, issue);
      if (usage.length) record.usage = usage;
      const latest = latestReady(dir, pr.number);
      if (latest) record.ready = latest;
      return record;
    });
}

/** Oczekiwanie zadania w kolejce na wspólne pliki, z blokiem `factory:queue-wait` z komentarza planu. */
export interface QueueWaitRecord {
  issue: number;
  blockedBy: number[];
  files: string[];
  at: string;
  /** Koniec oczekiwania: następny plan zadania albo jego PR; brak, gdy zadanie nadal czeka. */
  until?: string;
  hours: number;
}

const hoursBetween = (from: string, to: string) => Math.max(0, (Date.parse(to) - Date.parse(from)) / 3_600_000);

/**
 * Oczekiwania jednego zadania z jego komentarzy planu. Oczekiwanie kończy następny komentarz planu (kolejka zwolniła
 * zadanie i dała mu świeży plan) albo PR zadania (`prStart`); zadanie, które wciąż czeka, liczy się do `now`.
 */
export function issueQueueWaits(
  issue: number,
  comments: readonly { body?: string; created_at?: string }[],
  prStart: string | undefined,
  now: string,
): QueueWaitRecord[] {
  const plans = comments
    .filter((c) => (c.body ?? '').includes(PLAN_MARKER) && typeof c.created_at === 'string')
    .sort((a, b) => a.created_at!.localeCompare(b.created_at!));
  return plans.flatMap((comment, index) =>
    parseQueueWaits(comment.body ?? '').map((wait) => {
      const until = [plans[index + 1]?.created_at, prStart].filter((t): t is string => !!t && t > wait.at).sort()[0];
      const record: QueueWaitRecord = { issue, blockedBy: wait.blocked_by, files: wait.files, at: wait.at, hours: 0 };
      if (until) record.until = until;
      record.hours = Math.round(hoursBetween(wait.at, until ?? now) * 100) / 100;
      return record;
    }),
  );
}

/** Oczekiwania w kolejce na wspólne pliki we wszystkich zadaniach fabryki, od najnowszego. */
export function collectQueueWaits(dir: string, now = new Date().toISOString()): QueueWaitRecord[] {
  const prStart = new Map<number, string>();
  for (const pr of factoryPrs(dir)) {
    const issue = issueOf(pr);
    if (issue && (!prStart.has(issue) || pr.createdAt < prStart.get(issue)!)) prStart.set(issue, pr.createdAt);
  }
  return factoryIssues(dir)
    .flatMap((issue) => issueQueueWaits(issue, read(join(dir, 'plans', `${issue}.json`), []), prStart.get(issue), now))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** Plik, na którym zadania czekały w kolejce: ile oczekiwań, ilu zadań i ile godzin łącznie. */
export interface QueueFileStat {
  file: string;
  waits: number;
  tasks: number;
  hours: number;
}

/** Pliki, które najdłużej zatrzymywały kolejkę, od najdłuższego czasu. */
export function queueFileStats(waits: readonly QueueWaitRecord[]): QueueFileStat[] {
  const stats = new Map<string, { waits: number; tasks: Set<number>; hours: number }>();
  for (const wait of waits) {
    for (const file of wait.files) {
      const stat = stats.get(file) ?? { waits: 0, tasks: new Set<number>(), hours: 0 };
      stat.waits += 1;
      stat.tasks.add(wait.issue);
      stat.hours += wait.hours;
      stats.set(file, stat);
    }
  }
  return [...stats.entries()]
    .map(([file, s]) => ({ file, waits: s.waits, tasks: s.tasks.size, hours: Math.round(s.hours * 100) / 100 }))
    .sort((a, b) => b.hours - a.hours || b.waits - a.waits || a.file.localeCompare(b.file));
}
