// Teksty, które workflow publikuje: komentarz z planem w issue i opis PR implementera.
// Oba kończą się blokiem JSON, z którego korzystają kolejne etapy.

import { extractJson } from '../agents/output.ts';
import type { Question } from '../agents/output.ts';
import type { Implementation } from './evidence.ts';
import { inert } from './loop.ts';
import { normalizeCriterion } from './spec.ts';
import { usageBlock } from './usage.ts';
import type { Usage } from './usage.ts';

export const PLAN_MARKER = '<!-- factory:plan -->';
export const PR_MARKER = '<!-- factory:implementation -->';

/**
 * Problem taśmy: kłopot z narzędziami albo komendami projektu, a nie z samym zadaniem (np. komenda wypisuje
 * błąd, którego zadanie nie usunie). Agent go zgłasza, taśma się nie zatrzymuje, a dziennik zbiera zgłoszenia.
 */
export interface LineProblem {
  stage: string;
  problem: string;
  /** Kiedy zgłoszono (ISO); razem z treścią odróżnia zgłoszenia, gdy opis PR przenosi je między rundami. */
  at: string;
}

const LINE_BLOCK = /<!-- factory:line-problem (\{.*?\}) -->/gs;

/** JSON bez znaków < i >, więc treść nie zamknie komentarza HTML. */
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');

export function lineProblemBlock(problem: LineProblem): string {
  return [`**⚠️ Problem taśmy:** ${problem.problem.trim()}`, '', `<!-- factory:line-problem ${safeJson(problem)} -->`].join('\n');
}

export function parseLineProblems(text: string): LineProblem[] {
  return [...text.matchAll(LINE_BLOCK)].flatMap((m) => {
    try {
      const value = JSON.parse(m[1]!) as Partial<LineProblem>;
      return typeof value.stage === 'string' && typeof value.problem === 'string' && typeof value.at === 'string'
        ? [{ stage: value.stage, problem: value.problem, at: value.at }]
        : [];
    } catch {
      return [];
    }
  });
}

/**
 * Powód blokady zadania: każdy komentarz, z którym taśma dodaje etykietę `blocked`, ma ten blok, żeby narzędzia
 * (np. aplikacja do prowadzenia projektów) pokazały powód bez zgadywania z treści. `stage`: `queue`, `plan` albo `implement`.
 * Workflowy bez skryptów fabryki składają go w `jq` tak samo jak `blockedReasonBlock`.
 */
export interface BlockedReason {
  stage: string;
  reason: string;
  at: string;
}

const BLOCKED_BLOCK = /<!-- factory:blocked-reason (\{.*?\}) -->/gs;

export function blockedReasonBlock(blocked: BlockedReason): string {
  return `<!-- factory:blocked-reason ${safeJson({ ...blocked, reason: blocked.reason.replace(/\s+/g, ' ').trim() })} -->`;
}

/**
 * Oczekiwanie w kolejce na wspólne pliki: zadanie z planem czeka na zadania `blocked_by`, bo dzielą pliki `files`.
 * Dziennik liczy z tych bloków, które pliki najdłużej zatrzymują kolejkę.
 */
export interface QueueWait {
  blocked_by: number[];
  files: string[];
  at: string;
}

const QUEUE_WAIT_BLOCK = /<!-- factory:queue-wait (\{.*?\}) -->/gs;

export function queueWaitBlock(wait: QueueWait): string {
  return `<!-- factory:queue-wait ${safeJson(wait)} -->`;
}

export function parseQueueWaits(text: string): QueueWait[] {
  return [...text.matchAll(QUEUE_WAIT_BLOCK)].flatMap((m) => {
    try {
      const value = JSON.parse(m[1]!) as Partial<QueueWait>;
      const numbers = Array.isArray(value.blocked_by) && value.blocked_by.every((n) => Number.isInteger(n) && n > 0);
      const paths = Array.isArray(value.files) && value.files.every((f) => typeof f === 'string' && f.length > 0);
      return numbers && paths && value.files!.length > 0 && typeof value.at === 'string' && !Number.isNaN(Date.parse(value.at))
        ? [{ blocked_by: value.blocked_by!, files: value.files!, at: value.at }]
        : [];
    } catch {
      return [];
    }
  });
}

export function parseBlockedReasons(text: string): BlockedReason[] {
  return [...text.matchAll(BLOCKED_BLOCK)].flatMap((m) => {
    try {
      const value = JSON.parse(m[1]!) as Partial<BlockedReason>;
      return typeof value.stage === 'string' && typeof value.reason === 'string' && typeof value.at === 'string'
        ? [{ stage: value.stage, reason: value.reason, at: value.at }]
        : [];
    } catch {
      return [];
    }
  });
}

/**
 * Dane planu dla narzędzi: decyzja, nowe zależności do zatwierdzenia (`/approve`), podsumowanie, szacunek z prognozą
 * poziomu i decyzje planera. Pełny plan jest w bloku JSON komentarza, ale jego kształt to wyjście agenta, a ten blok
 * jest kontraktem z README: narzędzie czyta tylko pola wymienione tutaj.
 */
export function planDataBlock(plan: Plan): string {
  const dependencies = (plan.dependencies ?? []).map((d) => ({ name: d.name, version: d.version, ...(d.ecosystem ? { ecosystem: d.ecosystem } : {}) }));
  const decisions = (plan.decisions ?? []).map((d) => ({ choice: d.choice, reason: d.reason, rejected: d.rejected ?? [] }));
  return `<!-- factory:plan-data ${safeJson({
    decision: plan.decision,
    dependencies,
    summary: plan.summary,
    size: { lines: plan.size.lines, files: plan.size.files },
    expected_level: plan.expected_level,
    decisions,
  })} -->`;
}

/**
 * Brak wytycznej: agent musiał zgadnąć konwencję projektu, której nie ma w `CLAUDE.md` ani w wytycznych. Taśma
 * zapisuje zgłoszenie w komentarzu, a przegląd instrukcji zbiera je z ostatnich PR i proponuje nową wytyczną.
 */
export interface ConventionGap {
  stage: string;
  gap: string;
  at: string;
}

const GAP_BLOCK = /<!-- factory:convention-gap (\{.*?\}) -->/gs;

export function conventionGapBlock(gap: ConventionGap): string {
  return [`**📐 Brak wytycznej:** ${inert(gap.gap.replace(/\s+/g, ' ').trim())}`, '', `<!-- factory:convention-gap ${safeJson(gap)} -->`].join('\n');
}

export function parseConventionGaps(text: string): ConventionGap[] {
  return [...text.matchAll(GAP_BLOCK)].flatMap((m) => {
    try {
      const value = JSON.parse(m[1]!) as Partial<ConventionGap>;
      return typeof value.stage === 'string' && typeof value.gap === 'string' && typeof value.at === 'string'
        ? [{ stage: value.stage, gap: value.gap, at: value.at }]
        : [];
    } catch {
      return [];
    }
  });
}

const DECISIONS: Record<string, string> = {
  planned: 'plan gotowy, implementer rusza',
  blocked: 'potrzebna Twoja decyzja',
  split: 'zadanie za duże, propozycja podziału',
};

interface Plan {
  decision: string;
  summary: string;
  line_problem?: string;
  convention_gap?: string;
  details?: string;
  expected_level: string;
  size: { lines: number; files: number };
  decisions?: { choice: string; reason: string; rejected?: string[] }[];
  acceptance?: { criterion: string; cases?: string[] }[];
  replies?: { remark: string; reply: string }[];
  questions?: Question[];
  sub_issues?: { title: string }[];
  dependencies?: { name: string; version: string; ecosystem?: string }[];
}

const LETTERS = 'ABCDEFGHIJ';
const oneLine = (text: string) => inert(text.replace(/\s+/g, ' ').trim());

/**
 * Pytania do właściciela z opcjami i rekomendacją, jak w zgłoszeniu u człowieka: właściciel odpowiada jednym
 * komentarzem (`command`, np. `/plan 1B`), a reszta taśmy w tym czasie pracuje dalej.
 */
/**
 * Pytanie taśmy do właściciela jako blok dla narzędzi: w komentarzu planu (`stage: plan`) i w komentarzu blokady
 * implementera (`stage: implement`). `command` to komenda odpowiedzi (`/plan` albo `/change`), `recommended` liczy od 1.
 */
export interface QuestionData {
  stage: string;
  command: string;
  questions: Question[];
  at: string;
}

const QUESTION_BLOCK = /<!-- factory:question (\{.*?\}) -->/gs;

export function questionBlock(data: QuestionData): string {
  const questions = data.questions.map((q) => ({ question: q.question, options: q.options, recommended: q.recommended }));
  return `<!-- factory:question ${safeJson({ ...data, questions })} -->`;
}

export function parseQuestions(text: string): QuestionData[] {
  return [...text.matchAll(QUESTION_BLOCK)].flatMap((m) => {
    try {
      const value = JSON.parse(m[1]!) as Partial<QuestionData>;
      const valid =
        typeof value.stage === 'string' &&
        typeof value.command === 'string' &&
        typeof value.at === 'string' &&
        Array.isArray(value.questions) &&
        value.questions.every((q) => typeof q?.question === 'string' && Array.isArray(q.options) && typeof q.recommended === 'number');
      return valid ? [value as QuestionData] : [];
    } catch {
      return [];
    }
  });
}

export function questionLines(questions: readonly Question[], command: string): string[] {
  if (questions.length === 0) return [];
  const many = questions.length > 1;
  const lines = [many ? '**Pytania do Ciebie:**' : `**Pytanie do Ciebie:** ${oneLine(questions[0]!.question)}`];
  questions.forEach((q, i) => {
    if (many) lines.push('', `**${i + 1}. ${oneLine(q.question)}**`);
    else lines.push('');
    q.options.forEach((option, j) => {
      lines.push(`- **${LETTERS[j] ?? j + 1}.** ${oneLine(option)}${j + 1 === q.recommended ? ' _(rekomendacja)_' : ''}`);
    });
  });
  const example = questions.map((q, i) => `${many ? i + 1 : ''}${LETTERS[q.recommended - 1] ?? q.recommended}`).join(', ');
  lines.push('', `Odpowiedz komentarzem \`${command} <odpowiedź>\`, np. \`${command} ${example}\`, albo własnymi słowami.`);
  return lines;
}

function decisionLines(plan: Plan): string[] {
  if (!plan.decisions?.length) return [];
  return [
    '**Decyzje i alternatywy:**',
    ...plan.decisions.map((d) => {
      const rejected = d.rejected?.length ? ` Odrzucone: ${d.rejected.map(oneLine).join('; ')}.` : '';
      return `- **${oneLine(d.choice)}**: ${oneLine(d.reason)}${rejected}`;
    }),
  ];
}

/** Przypadki testowe kryteriów, zwinięte: właściciel widzi je przed kodem, a na telefonie nie zajmują ekranu. */
function caseLines(plan: Plan): string[] {
  const withCases = (plan.acceptance ?? []).filter((a) => a.cases?.length);
  if (withCases.length === 0) return [];
  const count = withCases.reduce((sum, a) => sum + a.cases!.length, 0);
  const lines = [`<details><summary>Przypadki testowe (${count})</summary>`, ''];
  for (const a of withCases) lines.push(`- ${oneLine(a.criterion)}`, ...a.cases!.map((c) => `  - ${oneLine(c)}`));
  lines.push('', '</details>');
  return lines;
}

function replyLines(plan: Plan): string[] {
  if (!plan.replies?.length) return [];
  return ['**Odpowiedzi na Twoje uwagi:**', ...plan.replies.map((r) => `- _„${oneLine(r.remark)}”_ → ${oneLine(r.reply)}`)];
}

const STEER = 'Chcesz zapytać o decyzję albo zmienić kierunek? Napisz w tym issue `/plan <pytanie albo uwaga>`, a planer odpowie nowym planem.';

function jsonBlock(value: unknown): string {
  return ['<details><summary>JSON</summary>', '', '```json', JSON.stringify(value, null, 2), '```', '', '</details>'].join('\n');
}

const WAITING = {
  queue: 'plan gotowy, zadanie czeka w kolejce',
  approval: 'plan gotowy, czeka na Twoją zgodę na nowe zależności',
} as const;

/** waiting: zaplanowane zadanie nie trafia od razu do implementera; note mówi, na co czeka. */
export function planComment(
  plan: Plan,
  note?: string,
  usage: readonly Usage[] = [],
  waiting?: keyof typeof WAITING,
  at = new Date().toISOString(),
  clash?: { issues: number[]; files: string[] },
): string {
  const decision = plan.decision === 'planned' && waiting ? WAITING[waiting] : (DECISIONS[plan.decision] ?? plan.decision);
  const lines = [PLAN_MARKER, `## Plan fabryki: ${decision}`, '', plan.summary, ''];
  lines.push(`Szacunek: ${plan.size.lines} linii, plików: ${plan.size.files}. Prognoza poziomu: ${plan.expected_level}.`);
  const replies = replyLines(plan);
  if (replies.length) lines.push('', ...replies);
  const decisions = decisionLines(plan);
  if (decisions.length) lines.push('', ...decisions);
  if (plan.questions?.length) {
    lines.push('', ...questionLines(plan.questions, '/plan'), '', questionBlock({ stage: 'plan', command: '/plan', questions: plan.questions, at }));
  }
  if (plan.sub_issues?.length) lines.push('', '**Proponowany podział:**', ...plan.sub_issues.map((s) => `- ${s.title}`));
  const cases = caseLines(plan);
  if (cases.length) lines.push('', ...cases);
  if (plan.details) lines.push('', plan.details.trim());
  if (note) lines.push('', `_${note}_`);
  // Okno na dyskusję o planie jest wtedy, gdy plan czeka; plan, który od razu idzie do implementera, poprawia /change w PR.
  if (plan.decision === 'planned' && waiting) lines.push('', `_${STEER}_`);
  if (plan.decision === 'planned' && waiting === 'queue' && clash?.issues.length && clash.files.length) {
    lines.push('', queueWaitBlock({ blocked_by: clash.issues, files: clash.files, at }));
  }
  if (plan.line_problem?.trim()) lines.push('', lineProblemBlock({ stage: 'plan', problem: plan.line_problem, at }));
  if (plan.convention_gap?.trim()) lines.push('', conventionGapBlock({ stage: 'plan', gap: plan.convention_gap, at }));
  if (plan.decision === 'blocked') {
    const reason = plan.questions?.map((q) => q.question).join(' ') || plan.summary;
    lines.push('', blockedReasonBlock({ stage: 'plan', reason, at }));
  }
  lines.push('', planDataBlock(plan));
  lines.push('', jsonBlock(plan));
  if (usage.length) lines.push('', usageBlock(usage));
  return lines.join('\n');
}

/**
 * usage: zużycie wszystkich rund implementacji, także poprzednich (z dotychczasowego opisu PR).
 * previousProblems: problemy taśmy zgłoszone w poprzednich rundach; zostają w opisie, żeby dziennik ich nie zgubił.
 */
export function prBody(
  implementation: Implementation & { summary?: string; line_problem?: string; convention_gap?: string },
  usage: readonly Usage[] = [],
  previousProblems: readonly LineProblem[] = [],
  at = new Date().toISOString(),
  previousGaps: readonly ConventionGap[] = [],
): string {
  const lines = [PR_MARKER, `Closes #${implementation.issue}`, ''];
  if (implementation.summary) lines.push(implementation.summary.trim(), '');
  lines.push('**Kryteria i dowody:**', ...implementation.acceptance.map((a) => `- ${a.criterion} → ${a.evidence}`));
  if (implementation.assumptions.length) lines.push('', '**Założenia:**', ...implementation.assumptions.map((a) => `- ${a}`));
  const problems = [...previousProblems];
  if (implementation.line_problem?.trim()) problems.push({ stage: 'implement', problem: implementation.line_problem, at });
  for (const problem of problems) lines.push('', lineProblemBlock(problem));
  const gaps = [...previousGaps];
  if (implementation.convention_gap?.trim()) gaps.push({ stage: 'implement', gap: implementation.convention_gap, at });
  for (const gap of gaps) lines.push('', conventionGapBlock(gap));
  lines.push('', 'Zmianę przygotował implementer fabryki. Ocena ryzyka pojawi się po recenzji.', '', jsonBlock(implementation));
  if (usage.length) lines.push('', usageBlock(usage));
  return lines.join('\n');
}

/**
 * Dowody kryteriów po rundzie poprawek: runda odpowiada na uwagi i zwykle nie przepisuje wszystkich kryteriów, więc
 * dowody z poprzedniego opisu PR zostają, a runda nadpisuje tylko te, które podała. Bez tego ocena ryzyka uznawała
 * kryteria za niedowiedzione po każdej rundzie (lekcja z aplikacji: runda poprawiająca lint oddała pustą listę).
 */
export function carryAcceptance(
  current: Implementation['acceptance'],
  previous: Implementation['acceptance'] = [],
): Implementation['acceptance'] {
  const fresh = new Map(current.map((a) => [normalizeCriterion(a.criterion), a]));
  const kept = previous.map((a) => fresh.get(normalizeCriterion(a.criterion)) ?? a);
  const known = new Set(previous.map((a) => normalizeCriterion(a.criterion)));
  return [...kept, ...current.filter((a) => !known.has(normalizeCriterion(a.criterion)))];
}

/** Blok JSON implementacji z opisu PR (poprzednia runda), jeśli jest. */
export function previousImplementation(body: string): Partial<Implementation> | undefined {
  return latestMarked([{ body, user: { login: 'github-actions[bot]' } }], PR_MARKER) as Partial<Implementation> | undefined;
}

/** Najnowszy komentarz z markerem od konta workflowów; zwraca jego blok JSON. */
export function latestMarked(comments: readonly { body?: string; user?: { login?: string } }[], marker: string): unknown {
  const marked = comments.filter((c) => c.user?.login === 'github-actions[bot]' && c.body?.includes(marker));
  const last = marked[marked.length - 1];
  if (!last?.body) return undefined;
  const extracted = extractJson(last.body);
  return extracted.ok ? extracted.value : undefined;
}
