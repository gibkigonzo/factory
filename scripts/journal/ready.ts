// Komentarz „Gotowe do Twojej decyzji” po ocenie ryzyka. Fabryka niczego nie scala: każdy PR scala właściciel,
// a poziom mówi, ile uwagi zmiana od niego wymaga. Każda ocena (także po poprawkach) dostaje nowy komentarz, bo
// powiadomienie mówi właścicielowi, że PR czeka, a blok danych niesie zużycie tej rundy dla dziennika.
// Decyduje skrypt, nie model.

import type { Level } from '../config/spec.ts';
import { LEVELS } from '../config/spec.ts';
import type { Assessment, Evidence } from '../risk/types.ts';
import { ATTENTION, topReason } from '../workflow/report.ts';
import { parseUsageList } from '../workflow/usage.ts';
import type { Usage } from '../workflow/usage.ts';

export const READY_MARKER = '<!-- factory:ready -->';
const READY_DATA = /<!-- factory:ready-data (\{.*?\}) -->/s;
/** Dawny werdykt trybu cienia (do 6 grudnia 2026): dziennik czyta z niego poziom i zużycie rundy. */
const LEGACY_MARKER = '<!-- factory:shadow -->';
const LEGACY_DATA = /<!-- factory:shadow-data (\{.*?\}) -->/s;

/** `review`: PR czeka na właściciela; `split`: wraca do planera; `fix-gates`: bramki jakości blokują merge. */
export const ACTIONS = ['review', 'split', 'fix-gates'] as const;
export type Action = (typeof ACTIONS)[number];

export function decide(assessment: Assessment): Action {
  if (assessment.split) return 'split';
  if (assessment.gates.status === 'block') return 'fix-gates';
  return 'review';
}

export interface ReadyRecord {
  pr: number;
  round: number;
  level: Level;
  action: Action;
  /** Najważniejszy powód poziomu (ten sam co w raporcie oceny). */
  top: string;
  reviews: { perspective: string; verdict: string; confidence: number }[];
  /** Zużycie tej rundy oceny: recenzenci i oceniacz ryzyka. */
  usage?: Usage[];
}

export function readyRecord(pr: number, assessment: Assessment, evidence: Evidence, usage: readonly Usage[] = []): ReadyRecord {
  const reviews = (evidence.reviews ?? []).map((r) => ({ perspective: r.perspective, verdict: r.verdict, confidence: r.confidence }));
  const record: ReadyRecord = {
    pr,
    round: evidence.review_rounds ?? 0,
    level: assessment.level,
    action: decide(assessment),
    top: topReason(assessment),
    reviews,
  };
  if (usage.length) record.usage = [...usage];
  return record;
}

const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
const inline = (text: string) => text.replace(/\s+/g, ' ').replace(/<!--/g, '<!- -').replace(/-->/g, '- ->').trim();

function headline(record: ReadyRecord): string {
  switch (record.action) {
    case 'review':
      return `PR czeka na Twoją decyzję. Poziom **${record.level}**: ${ATTENTION[record.level]}.`;
    case 'split':
      return `Zmiana jest za duża: wraca do planera do podziału na mniejsze issue (poziom **${record.level}**).`;
    case 'fix-gates':
      return `Bramki jakości blokują merge: najpierw poprawki kodu (poziom **${record.level}**).`;
  }
}

export function readyComment(record: ReadyRecord): string {
  return [
    READY_MARKER,
    `## Gotowe do Twojej decyzji${record.round > 0 ? ` · runda ${record.round}` : ''}`,
    '',
    headline(record),
    '',
    `**Najważniejszy powód:** ${inline(record.top)}. Reszta jest w raporcie oceny.`,
    '',
    `<!-- factory:ready-data ${safeJson(record)} -->`,
  ].join('\n');
}

/** Dawne akcje trybu cienia: „scaliłaby” i „do Ciebie” to dziś po prostu PR do przeglądu. */
const LEGACY_ACTIONS: Record<string, Action> = { merge: 'review', escalate: 'review', 'veto-window': 'review', split: 'split', 'fix-gates': 'fix-gates' };

/** Rekord z komentarza „Gotowe do Twojej decyzji” albo z dawnego werdyktu trybu cienia. */
export function parseReady(body: string): ReadyRecord | undefined {
  const legacy = !body.includes(READY_MARKER);
  if (legacy && !body.includes(LEGACY_MARKER)) return undefined;
  const match = (legacy ? LEGACY_DATA : READY_DATA).exec(body);
  if (!match) return undefined;
  try {
    const raw = JSON.parse(match[1]!) as Partial<ReadyRecord> & { action?: string };
    const action = legacy ? LEGACY_ACTIONS[raw.action ?? ''] : (raw.action as Action | undefined);
    const valid =
      Number.isInteger(raw.pr) &&
      Number.isInteger(raw.round) &&
      (LEVELS as readonly string[]).includes(raw.level ?? '') &&
      action !== undefined &&
      (ACTIONS as readonly string[]).includes(action) &&
      Array.isArray(raw.reviews);
    if (!valid) return undefined;
    const record: ReadyRecord = {
      pr: raw.pr!,
      round: raw.round!,
      level: raw.level!,
      action,
      top: typeof raw.top === 'string' ? raw.top : '',
      reviews: raw.reviews!,
    };
    if (raw.usage !== undefined) record.usage = parseUsageList(raw.usage);
    return record;
  } catch {
    return undefined;
  }
}
