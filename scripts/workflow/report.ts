// Raport fabryki w PR i w checku factory/risk: poziom, reguły, bramki, skład panelu i uwagi recenzentów,
// które zostały po pętli poprawek. Lista zamiast tabeli, bo raport czyta się na telefonie.

import type { Assessment, Review } from '../risk/types.ts';
import { followUpSection, remainingFindings } from './followup.ts';
import { conventionGapBlock } from './render.ts';
import type { Level } from '../config/spec.ts';

/** Ile uwagi wymaga PR na danym poziomie. */
export const ATTENTION: Record<Level, string> = {
  Low: 'wystarczy szybki przegląd',
  Medium: 'warto przejrzeć uważnie',
  High: 'wymaga dokładnego sprawdzenia',
};

export const REPORT_MARKER = '<!-- factory:report -->';

export interface PanelSummary {
  run: { name: string; reason: string }[];
  skipped: { name: string; reason: string }[];
}

const GATES = { pass: 'przechodzą', warn: 'ostrzeżenia', block: 'blokują merge' } as const;

/** Ocena ryzyka dla narzędzi (README, „Formaty dla narzędzi”): poziom, reguły z powodami i najważniejszy powód. */
export interface RiskData {
  level: string;
  split: boolean;
  gates: string;
  rules: { rule: string; name: string; level: string; reasons: string[] }[];
  top: string;
}

const RISK_BLOCK = /<!-- factory:risk-data (\{.*?\}) -->/s;

/**
 * Najważniejszy powód wybiera skrypt, nie model: blokada bramek, a bez niej pierwszy powód pierwszej reguły
 * z poziomem całej oceny, w stałej kolejności reguł. Przy samych Low nie ma czego wskazać.
 */
export function topReason(assessment: Assessment): string {
  const gate = assessment.gates.findings.find((f) => f.status === 'block');
  if (gate) return `bramki jakości blokują merge: ${gate.path} – ${gate.message}`;
  if (assessment.level === 'Low') return 'Wszystkie reguły dały Low';
  const rule = assessment.rules.find((r) => r.level === assessment.level);
  return rule ? `${rule.name}: ${rule.reasons[0] ?? rule.level}` : assessment.level;
}

export function riskData(assessment: Assessment): RiskData {
  return {
    level: assessment.level,
    split: assessment.split,
    gates: assessment.gates.status,
    rules: assessment.rules.map((r) => ({ rule: r.rule, name: r.name, level: r.level, reasons: r.reasons })),
    top: topReason(assessment),
  };
}

export function riskDataBlock(assessment: Assessment): string {
  const json = JSON.stringify(riskData(assessment)).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return `<!-- factory:risk-data ${json} -->`;
}

export function parseRiskData(text: string): RiskData | undefined {
  const match = RISK_BLOCK.exec(text);
  if (!match) return undefined;
  try {
    const value = JSON.parse(match[1]!) as Partial<RiskData>;
    return typeof value.level === 'string' && Array.isArray(value.rules) && typeof value.top === 'string' ? (value as RiskData) : undefined;
  } catch {
    return undefined;
  }
}

export function renderReport(assessment: Assessment, panel?: PanelSummary, reviews: readonly Review[] = []): string {
  const lines = [
    REPORT_MARKER,
    '## Ocena fabryki',
    '',
    `**Poziom ryzyka: ${assessment.level}** (${ATTENTION[assessment.level]})${assessment.split ? ' · za duża zmiana: wraca do planera do podziału' : ''}`,
    `**Bramki jakości:** ${GATES[assessment.gates.status]}`,
    '',
  ];
  assessment.rules.forEach((rule, index) => {
    lines.push(`${index + 1}. **${rule.name}: ${rule.level}**`);
    lines.push(...rule.reasons.map((reason) => `   - ${reason}`));
  });
  lines.push('', `**Najważniejszy powód:** ${topReason(assessment)}`, '', riskDataBlock(assessment));
  if (assessment.gates.findings.length > 0) {
    lines.push('', '**Bramki jakości:**');
    lines.push(...assessment.gates.findings.map((f) => `- ${f.status === 'block' ? 'blokada' : 'ostrzeżenie'}: \`${f.path}\` – ${f.message}`));
  }
  if (panel) {
    lines.push('', `**Panel:** ${panel.run.map((m) => m.name).join(', ')}`);
    if (panel.skipped.length > 0) lines.push(`**Pominięte:** ${panel.skipped.map((m) => `${m.name} (${m.reason})`).join(', ')}`);
  }
  const followUps = followUpSection(remainingFindings(reviews));
  if (followUps.length > 0) lines.push('', ...followUps);
  // Braki wytycznych od recenzentów: zapis dla przeglądu instrukcji, który zbiera je z ostatnich PR.
  const at = new Date().toISOString();
  for (const r of reviews) {
    if (r.convention_gap?.trim()) lines.push('', conventionGapBlock({ stage: `review:${r.perspective}`, gap: r.convention_gap, at }));
  }
  lines.push('', "Fabryka niczego nie scala: o merge'u decydujesz Ty. Poziom mówi, ile uwagi wymaga zmiana.");
  return lines.join('\n');
}
