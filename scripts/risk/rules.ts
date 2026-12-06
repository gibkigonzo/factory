// Reguły ryzyka 1–4 (reguła 5 jest w evidence-rule.ts). Każda zwraca poziom i uzasadnienie; wynik zmiany to maksimum z reguł.

import type { FactoryConfig, Level } from '../config/spec.ts';
import { matchesAny, matchesGlob } from './glob.ts';
import { maxLevel, rank } from './types.ts';
import type { ChangedFile, Evidence, RuleResult } from './types.ts';

const MAX_LISTED = 10;

export interface ZoneMatch {
  zone?: string;
  level: Level;
  /** Wpis projektu zastąpił wyższą strefę z presetu, np. `shared z presetu web`. */
  replaced?: string;
}

/** Strefy, których wpis projektu nie obniża: bramki fabryki i bezpieczeństwo. */
export const PROTECTED_ZONES = ['factory', 'security'];

/** Konkretność wzorca: liczba segmentów ścieżki bez `*` i `?`, np. `src/lib/**` → 2, `src/**` → 1, wzorzec zaczynający się od `**` z samą nazwą pliku → 0. */
export function globSpecificity(glob: string): number {
  return glob.split('/').filter((segment) => !/[*?]/.test(segment)).length;
}

/**
 * Strefa pliku. Bez wpisu projektu: najwyższa z pasujących. Wpis w factory.yml projektu wygrywa ze strefą z presetu
 * także wtedy, gdy jest niższy, ale tylko gdy wzorzec projektu jest co najmniej tak konkretny jak wzorzec presetu
 * i strefa presetu nie jest chroniona (PROTECTED_ZONES). Ścieżka spoza mapy dostaje poziom `risk.unassigned`.
 */
export function zoneOf(path: string, config: FactoryConfig): ZoneMatch {
  const levels = config.risk.zone_levels;
  const sources = config.zone_sources ?? Object.entries(config.zones).flatMap(([zone, globs]) => globs.map((glob) => ({ zone, glob, layer: 'preset' })));
  const matches = sources.filter((s) => s.zone in levels && matchesGlob(path, s.glob));
  const highest = (list: typeof matches): ZoneMatch | undefined =>
    list.reduce<ZoneMatch | undefined>((best, m) => (!best || rank(levels[m.zone]!) > rank(best.level) ? { zone: m.zone, level: levels[m.zone]! } : best), undefined);
  const own = matches.filter((m) => m.layer === 'project');
  const project = highest(own);
  if (!project) return highest(matches) ?? { level: config.risk.unassigned };
  const specificity = Math.max(...own.filter((m) => m.zone === project.zone).map((m) => globSpecificity(m.glob)));
  const kept: typeof matches = [];
  const replaced: string[] = [];
  for (const m of matches.filter((x) => x.layer !== 'project' && rank(levels[x.zone]!) > rank(project.level))) {
    if (PROTECTED_ZONES.includes(m.zone) || globSpecificity(m.glob) > specificity) kept.push(m);
    else replaced.push(`${m.zone} z presetu ${m.layer}`);
  }
  const preset = highest(kept);
  if (preset && rank(preset.level) > rank(project.level)) return preset;
  return replaced.length ? { ...project, replaced: [...new Set(replaced)].join(', ') } : project;
}

function touchedPaths(files: readonly ChangedFile[]): string[] {
  const paths = files.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]));
  return [...new Set(paths)].sort();
}

function listed(items: readonly string[]): string[] {
  if (items.length <= MAX_LISTED) return [...items];
  return [...items.slice(0, MAX_LISTED), `…i ${items.length - MAX_LISTED} więcej`];
}

/** Strefa dla reguły 1: plik testów spoza mapy stref liczy się jak `code`, bo ryzyko samych testów
 * (usunięcie, ubytek asercji) sprawdza reguła 5. Inna ścieżka spoza mapy dostaje `risk.unassigned`. */
function ruleZone(path: string, config: FactoryConfig): ZoneMatch {
  const match = zoneOf(path, config);
  if (match.zone || !matchesAny(path, config.files.tests) || !config.risk.zone_levels.code) return match;
  return { zone: 'code', level: config.risk.zone_levels.code };
}

/** Reguła 1: strefy. Przy zmianie nazwy liczy się stara i nowa ścieżka. */
export function zonesRule(files: readonly ChangedFile[], config: FactoryConfig): RuleResult {
  const matches = touchedPaths(files).map((path) => ({ path, ...ruleZone(path, config) }));
  const level = maxLevel(matches.map((m) => m.level));
  const top = matches.filter((m) => m.level === level).map((m) => `${m.path}: ${m.zone ? `strefa ${m.zone}${m.replaced ? ` (projekt zastępuje ${m.replaced})` : ''}` : 'poza mapą stref'}`);
  const reasons = matches.length === 0 ? ['brak zmienionych plików'] : listed(top);
  return { rule: 'zones', name: 'Strefy', level, reasons };
}

/** Reguła 2: zachowanie i odwracalność. Ocenia LLM (oceniacz ryzyka); brak oceny daje Medium.
 * Wysokie ryzyko produktowe ze specu daje High bez względu na ocenę. */
export function behaviorRule(evidence: Evidence): RuleResult {
  const name = 'Zachowanie i odwracalność';
  const assessed: RuleResult = evidence.behavior
    ? { rule: 'behavior', name, level: evidence.behavior.level, reasons: [evidence.behavior.reason] }
    : { rule: 'behavior', name, level: 'Medium', reasons: ['brak oceny oceniacza ryzyka'] };
  if (evidence.product_risk !== 'high') return assessed;
  return { ...assessed, level: 'High', reasons: ['ryzyko produktowe w specu: wysokie', ...assessed.reasons] };
}

/** Reguła 3: kod w strefie bez testów nie może mieć Low (daje Medium). Testy strefy to pliki testów
 * pasujące do jej wzorców albo do wzorców tej strefy w zone_tests. */
export function testsRule(files: readonly ChangedFile[], repoFiles: readonly string[], config: FactoryConfig): RuleResult {
  const name = 'Brak testów';
  const testFiles = repoFiles.filter((f) => matchesAny(f, config.files.tests));
  const untested = new Map<string, string[]>();
  for (const path of touchedPaths(files)) {
    if (!matchesAny(path, config.files.source) || matchesAny(path, config.files.tests)) continue;
    const { zone } = zoneOf(path, config);
    if (!zone) continue;
    const covering = [...(config.zones[zone] ?? []), ...(config.zone_tests[zone] ?? [])];
    if (testFiles.some((t) => matchesAny(t, covering))) continue;
    untested.set(zone, [...(untested.get(zone) ?? []), path]);
  }
  if (untested.size === 0) return { rule: 'tests', name, level: 'Low', reasons: ['zmieniony kod jest w strefach z testami'] };
  const reasons = [...untested].map(([zone, paths]) => `strefa ${zone} nie ma testów, więc nie ma Low: ${listed(paths).join(', ')}`);
  return { rule: 'tests', name, level: 'Medium', reasons };
}

export function excludedFromSize(path: string, config: FactoryConfig): boolean {
  const { tests, lockfiles, generated, translations } = config.files;
  return matchesAny(path, [...tests, ...lockfiles, ...generated, ...translations]);
}

/** Reguła 4: rozmiar kodu produkcyjnego. Ponad próg Low zmiana ma Medium, a ponad próg podziału High i znacznik
 * podziału: wraca do planera, a do właściciela trafia dopiero, gdy podziału nie da się zrobić. */
export function sizeRule(
  files: readonly ChangedFile[],
  config: FactoryConfig,
  evidence: Evidence = {},
): RuleResult & { split: boolean } {
  const counted = files.filter((f) => !excludedFromSize(f.path, config));
  const lines = counted.reduce((sum, f) => sum + f.additions + f.deletions, 0);
  const { low, split } = config.risk.size;
  const fits = (limit: { lines: number; files: number }) => lines <= limit.lines && counted.length <= limit.files;
  const tooBig = !fits(split);
  const level: Level = fits(low) ? 'Low' : tooBig ? 'High' : 'Medium';
  const reasons = [
    `kod produkcyjny: zmienionych linii: ${lines}, plików: ${counted.length}`,
    `progi: Low do ${low.lines} linii i ${low.files} plików, Medium do ${split.lines} linii i ${split.files} plików, powyżej High i podział`,
  ];
  const skipped = files.length - counted.length;
  if (skipped > 0) reasons.push(`pominięte pliki (testy, lockfile, generowane, tłumaczenia): ${skipped}`);
  if (tooBig && evidence.split_impossible) reasons.push('za duża zmiana, a planer stwierdził, że podziału nie da się zrobić: decyduje właściciel');
  else if (tooBig) reasons.push('za duża zmiana: wraca do planera do podziału, do właściciela trafia dopiero, gdy podział jest niemożliwy');
  return { rule: 'size', name: 'Rozmiar', level, reasons, split: tooBig && !evidence.split_impossible };
}
