// Metryki dziennika taśmy. Liczy je skrypt z danych z PR-ów, nie model.

import type { Level } from '../config/spec.ts';
import { LEVELS } from '../config/spec.ts';
import { STAGES } from '../workflow/usage.ts';
import type { Stage, Usage } from '../workflow/usage.ts';
import type { PrRecord } from './collect.ts';

export interface Metrics {
  /** PR-y z oceną ryzyka. */
  assessed: number;
  /** Ile PR-ów dostało dany poziom w ostatniej ocenie. */
  levels: Record<Level, number>;
  avgRounds?: number;
  medianHoursToMerge?: number;
  /** Średni koszt na PR (równowartość cen API) z PR-ów, które mają pomiar zużycia. */
  cost?: {
    prs: number;
    perPr: number;
    outputPerPr: number;
    stages: { stage: Stage; perPr: number }[];
    /** Średni koszt recenzenta danej perspektywy, liczony z PR-ów, w których oceniał. */
    reviewers: { name: string; perPr: number }[];
    /** Udział rodzajów wyjścia w znakach: rozumowanie, tekst i wywołania narzędzi. */
    output?: { thinking: number; text: number; tools: number };
  };
}

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : undefined);

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function cost(records: readonly PrRecord[]): Metrics['cost'] {
  const measured = records.filter((r) => r.usage?.length);
  if (measured.length === 0) return undefined;
  const all = measured.flatMap((r) => r.usage!);
  const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / measured.length;
  return {
    prs: measured.length,
    perPr: avg(all.map((u) => u.cost)),
    outputPerPr: avg(all.map((u) => u.output)),
    stages: STAGES.filter((s) => all.some((u) => u.stage === s)).map((stage) => ({
      stage,
      perPr: avg(all.filter((u) => u.stage === stage).map((u) => u.cost)),
    })),
    reviewers: reviewerCosts(measured),
    ...outputShares(all),
  };
}

function reviewerCosts(records: readonly PrRecord[]): { name: string; perPr: number }[] {
  const byName = new Map<string, number[]>();
  for (const record of records) {
    const perPr = new Map<string, number>();
    for (const u of record.usage!) if (u.stage === 'review' && u.name) perPr.set(u.name, (perPr.get(u.name) ?? 0) + u.cost);
    for (const [name, cost] of perPr) byName.set(name, [...(byName.get(name) ?? []), cost]);
  }
  return [...byName]
    .map(([name, costs]) => ({ name, perPr: costs.reduce((a, b) => a + b, 0) / costs.length }))
    .sort((a, b) => b.perPr - a.perPr);
}

function outputShares(all: readonly Usage[]): { output?: { thinking: number; text: number; tools: number } } {
  const sum = { thinking: 0, text: 0, tools: 0 };
  for (const u of all) if (u.chars) for (const k of ['thinking', 'text', 'tools'] as const) sum[k] += u.chars[k];
  const total = sum.thinking + sum.text + sum.tools;
  return total > 0 ? { output: { thinking: sum.thinking / total, text: sum.text / total, tools: sum.tools / total } } : {};
}

export function percent(value: number | undefined): string {
  return value === undefined ? 'brak danych' : `${Math.round(value * 100)}%`;
}

export function computeMetrics(records: readonly PrRecord[]): Metrics {
  const assessed = records.filter((r) => r.ready);
  const levels = Object.fromEntries(LEVELS.map((level) => [level, assessed.filter((r) => r.ready!.record.level === level).length])) as Record<Level, number>;
  const finished = records.filter((r) => r.state !== 'open');
  const hours = records
    .filter((r) => r.mergedAt && r.readyAt)
    .map((r) => (Date.parse(r.mergedAt!) - Date.parse(r.readyAt!)) / 3_600_000);
  const metrics: Metrics = { assessed: assessed.length, levels };
  const costs = cost(records);
  if (costs) metrics.cost = costs;
  const avgRounds = ratio(finished.reduce((sum, r) => sum + r.rounds, 0), finished.length);
  if (avgRounds !== undefined) metrics.avgRounds = avgRounds;
  const medianHours = median(hours);
  if (medianHours !== undefined) metrics.medianHoursToMerge = medianHours;
  return metrics;
}
