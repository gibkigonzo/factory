// Dziennik taśmy: treść przypiętego issue z etykietą factory:journal. Lista zamiast tabel, bo czyta się go na telefonie.

import { LEVELS } from '../config/spec.ts';
import type { IssueRecord, LineProblemRecord, PrRecord, StopState } from './collect.ts';
import { computeMetrics, percent } from './metrics.ts';
import type { Action } from './ready.ts';

const decimal = (value: number) => value.toFixed(1).replace('.', ',');
const usd = (value: number) => `${value.toFixed(2).replace('.', ',')} USD`;
const tokens = (value: number) => Math.round(value).toLocaleString('pl-PL');
const STAGE_NAMES: Record<string, string> = {
  plan: 'plan',
  implement: 'implementacja',
  review: 'recenzja',
  assess: 'ocena ryzyka',
  architecture: 'przegląd architektury',
};
const STATE = { open: 'otwarty', merged: 'scalony', closed: "zamknięty bez merge'u" } as const;

const ACTION_SHORT: Record<Action, string> = { review: 'do Ciebie', split: 'do podziału', 'fix-gates': 'poprawki bramek' };

function prLine(record: PrRecord): string {
  const parts = [`#${record.number} ${record.title}`];
  if (record.ready) {
    const { level, action } = record.ready.record;
    parts.push(action === 'review' ? level : `${level}, ${ACTION_SHORT[action]}`);
  } else {
    parts.push('bez oceny');
  }
  parts.push(STATE[record.state]);
  if (record.usage?.length) parts.push(usd(record.usage.reduce((sum, u) => sum + u.cost, 0)));
  return `- ${parts.join(' · ')}`;
}

export interface JournalExtras {
  /** Zadania fabryki bez PR: ich koszt wchodzi do sumy. */
  tasks?: readonly IssueRecord[];
  /** Adres katalogu z journal.csv i journal.json (gałąź factory-journal). */
  filesUrl?: string;
  /** Problemy taśmy zgłoszone przez agentów, od najnowszego. */
  problems?: readonly LineProblemRecord[];
  /** Taśma zatrzymana komendą /stop. */
  stopped?: StopState;
}

const SHOWN_PROBLEMS = 10;
const STAGE_OF_PROBLEM: Record<string, string> = { plan: 'plan', implement: 'implementacja' };

function problemLine(p: LineProblemRecord): string {
  const where = [p.issue ? `#${p.issue}` : '', p.pr ? `PR #${p.pr}` : ''].filter(Boolean).join(', ');
  return `- ${p.at.slice(0, 10)} · ${STAGE_OF_PROBLEM[p.stage] ?? p.stage}${where ? ` (${where})` : ''}: ${p.problem.replace(/\s+/g, ' ').trim()}`;
}

const total = (usage: readonly { cost: number }[] = []) => usage.reduce((sum, u) => sum + u.cost, 0);

export function renderJournal(records: readonly PrRecord[], updated: string, extras: JournalExtras = {}): string {
  const m = computeMetrics(records);
  const tasks = (extras.tasks ?? []).filter((t) => t.usage?.length);
  const prsCost = records.reduce((sum, r) => sum + total(r.usage), 0);
  const tasksCost = tasks.reduce((sum, t) => sum + total(t.usage), 0);
  const stop = extras.stopped;
  const problems = extras.problems ?? [];
  const lines = [
    ...(stop
      ? [`**⏸️ Taśma zatrzymana** od ${stop.since.slice(0, 16).replace('T', ' ')} UTC (#${stop.issue})${stop.reason ? `: ${stop.reason}` : ''}. Plan, implementacja, recenzja i kolejka czekają; wznowienie: \`/start\`.`, '']
      : []),
    '## Metryki',
    '',
    `- PR z oceną: ${m.assessed}${m.assessed ? ` · ${LEVELS.map((level) => `${level}: ${m.levels[level]}`).join(' · ')}` : ''}`,
    `- Średnio rund poprawek: ${m.avgRounds === undefined ? 'brak danych' : decimal(m.avgRounds)}`,
    `- Mediana czasu od \`ready\` do merge'u: ${m.medianHoursToMerge === undefined ? 'brak danych' : `${decimal(m.medianHoursToMerge)} h`}`,
    '',
    '## Koszt',
    '',
    'Równowartość cen API. Przy subskrypcji pokazuje, ile taśma waży w limitach.',
    '',
    ...(m.cost
      ? [
          `- PR z pomiarem: ${m.cost.prs}, średnio ${usd(m.cost.perPr)} i ${tokens(m.cost.outputPerPr)} tokenów wyjścia na PR`,
          `- Etapy, średnio na PR: ${m.cost.stages.map((s) => `${STAGE_NAMES[s.stage]} ${usd(s.perPr)}`).join(' · ')}`,
          ...(m.cost.reviewers.length
            ? [`- Recenzenci, średnio na PR: ${m.cost.reviewers.map((r) => `${r.name} ${usd(r.perPr)}`).join(' · ')}`]
            : []),
          ...(m.cost.output
            ? [`- Wyjście (znaki): rozumowanie ${percent(m.cost.output.thinking)} · tekst ${percent(m.cost.output.text)} · narzędzia, w tym kod ${percent(m.cost.output.tools)}`]
            : []),
        ]
      : ['- Brak pomiarów: zużycie zapisują etapy uruchomione po włączeniu pomiaru.']),
    ...(tasks.length ? [`- Zadania bez PR (blokada, podział, odrzucenie, czekające): ${tasks.length}, razem ${usd(tasksCost)}`] : []),
    ...(prsCost + tasksCost > 0 ? [`- Razem wszystkie zadania: ${usd(prsCost + tasksCost)}`] : []),
    '',
    '## Problemy taśmy',
    '',
    ...(problems.length
      ? [
          `Zgłoszenia agentów o kłopotach z narzędziami i komendami projektu, a nie z samym zadaniem: ${problems.length}. Taśma się przez nie nie zatrzymuje; gdy problem wraca, zatrzymaj ją komendą \`/stop <powód>\` i zleć naprawę.`,
          '',
          ...problems.slice(0, SHOWN_PROBLEMS).map(problemLine),
          ...(problems.length > SHOWN_PROBLEMS ? [`- …i ${problems.length - SHOWN_PROBLEMS} starszych (pełna lista w problemy.csv)`] : []),
        ]
      : ['- Brak zgłoszeń.']),
    '',
    '## PR-y fabryki',
    '',
    ...(records.length ? records.map(prLine) : ['- Jeszcze żadnego.']),
    '',
    ...(extras.filesUrl
      ? [`Wszystkie zadania z poziomem i kosztem na etap i recenzenta: [journal.csv](${extras.filesUrl}/journal.csv) (tabela) i [journal.json](${extras.filesUrl}/journal.json); problemy taśmy: [problemy.csv](${extras.filesUrl}/problemy.csv).`, '']
      : []),
    `_Aktualizacja: ${updated}. Dziennik prowadzi workflow fabryki; nie edytuj go ręcznie._`,
  ];
  return lines.join('\n');
}
