// Reguła 5: dowody. Low wymaga kompletu dowodów. Poważne braki dają High: nierozstrzygnięta uwaga high lub critical,
// osłabienie testów, niskie pokrycie zmienionych linii, uwagi nierozstrzygnięte po limicie rund i czerwone CI.
// Pozostałe braki dają Medium. Powody High są na początku listy.

import type { FactoryConfig, Level } from '../config/spec.ts';
import { matchesAny } from './glob.ts';
import type { ChangedFile, Evidence, Finding, Review, RuleResult } from './types.ts';

export function evidenceRule(
  files: readonly ChangedFile[],
  evidence: Evidence,
  config: FactoryConfig,
  required?: readonly string[],
): RuleResult {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const tests = testProblems(sorted, config);
  const high = [
    ...seriousFindings(evidence, SERIOUS),
    ...tests.weakened,
    ...coverageProblems(evidence, config),
    ...unresolved(evidence, config),
    ...ciProblems(evidence),
  ];
  const medium = [
    ...seriousFindings(evidence, ['medium']),
    ...acceptanceProblems(evidence),
    ...regressionProblems(evidence),
    ...reviewProblems(evidence, config, required),
    ...citationProblems(sorted, evidence),
    ...tests.moved,
    ...newMarkers(sorted, config),
  ];
  const reasons = [...high, ...medium];
  const level: Level = high.length > 0 ? 'High' : medium.length > 0 ? 'Medium' : 'Low';
  return { rule: 'evidence', name: 'Dowody', level, reasons: reasons.length > 0 ? reasons : ['komplet dowodów dla Low'] };
}

function ciProblems(evidence: Evidence): string[] {
  return evidence.ci === 'success' ? [] : [`CI: ${evidence.ci ?? 'brak wyniku'}`];
}

function acceptanceProblems(evidence: Evidence): string[] {
  const criteria = evidence.acceptance ?? [];
  if (criteria.length === 0) return ['brak kryteriów akceptacji'];
  return criteria.filter((c) => !c.evidence?.trim()).map((c) => `kryterium bez dowodu: „${c.criterion}”`);
}

function regressionProblems(evidence: Evidence): string[] {
  if (!evidence.bugfix) return [];
  const test = evidence.regression_test;
  if (test?.fails_on_base && test.passes_on_head) return [];
  return ['poprawka błędu bez testu, który nie przechodzi przed zmianą, a przechodzi po niej'];
}

const SERIOUS: readonly Finding['severity'][] = ['high', 'critical'];
/** Uwagi do poprawy przed merge'em: medium, high i critical. Low trafia po merge'u do notatki dla właściciela. */
const TO_FIX: readonly Finding['severity'][] = ['medium', ...SERIOUS];

/** `approve` z uwagą o wadze high lub critical jest sprzeczny, więc liczy się jak `request_changes`. */
export function effectiveVerdict(review: Review): Review['verdict'] {
  return review.findings.some((f) => SERIOUS.includes(f.severity)) ? 'request_changes' : review.verdict;
}

/** Recenzent chce poprawek: `request_changes` albo uwaga medium lub poważniejsza, także przy `approve`. */
export function wantsChanges(review: Review): boolean {
  return review.verdict === 'request_changes' || review.findings.some((f) => TO_FIX.includes(f.severity));
}

/** Recenzenci, którzy się różnią, albo pewność poniżej progu dają Medium. */
function reviewProblems(evidence: Evidence, config: FactoryConfig, required?: readonly string[]): string[] {
  const perspectives = [...new Set(required ?? [...config.reviewers.perspectives, ...config.reviewers.extra])];
  const minimum = config.risk.min_confidence;
  return perspectives.flatMap((perspective) => {
    const review = evidence.reviews?.find((r) => r.perspective === perspective);
    if (!review) return [`brak werdyktu recenzenta: ${perspective}`];
    const verdict = effectiveVerdict(review);
    if (verdict !== review.verdict) return [`recenzent ${perspective}: approve z uwagą high lub critical liczy się jak request_changes`];
    if (verdict !== 'approve') return [`recenzent ${perspective}: ${verdict}`];
    if (review.confidence < minimum) return [`recenzent ${perspective}: pewność ${review.confidence} poniżej ${minimum}`];
    return [];
  });
}

/** Cytat w uwadze recenzenta musi występować w diffie (w zmienionych liniach albo ich kontekście). */
function citationProblems(files: readonly ChangedFile[], evidence: Evidence): string[] {
  return (evidence.reviews ?? []).flatMap((review) =>
    review.findings
      .filter((finding) => !citationFound(finding, files))
      .map((finding) => `recenzent ${review.perspective}: cytat nie występuje w diffie (${where(finding)})`),
  );
}

/**
 * Cytat to linie z diffu. Recenzent często kopiuje je ze znakiem diffu na początku (`+export {}`), a skrypt zna
 * treść linii bez niego, więc linia pasuje także po zdjęciu jednego `+` albo `-`. Lekcja z pilota: pięć prawdziwych
 * cytatów ze znakiem `+` skrypt uznał za zmyślone i dał High.
 */
function citationFound(finding: Finding, files: readonly ChangedFile[]): boolean {
  const quoted = (finding.evidence ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (quoted.length === 0) return true;
  const scope = finding.file ? files.filter((f) => f.path === finding.file || f.oldPath === finding.file) : files;
  const text = scope.flatMap((f) => [...f.addedLines, ...f.removedLines, ...f.contextLines]).map((l) => l.trim()).join('\n');
  const unmarked = (line: string) => line.replace(/^[+-]/, '').trim();
  return quoted.every((line) => text.includes(line) || (/^[+-]/.test(line) && unmarked(line) !== '' && text.includes(unmarked(line))));
}

function where(finding: Finding): string {
  if (!finding.file) return finding.issue;
  return finding.line ? `${finding.file}:${finding.line}` : finding.file;
}

/** Nierozstrzygnięte uwagi o podanych wagach: high i critical dają High, medium daje Medium. */
function seriousFindings(evidence: Evidence, severities: readonly Finding['severity'][]): string[] {
  return (evidence.reviews ?? []).flatMap((review) =>
    review.findings
      .filter((finding) => severities.includes(finding.severity))
      .map((finding) => `nierozstrzygnięta uwaga ${finding.severity} recenzenta ${review.perspective}: ${finding.issue} (${where(finding)})`),
  );
}

function unresolved(evidence: Evidence, config: FactoryConfig): string[] {
  const rounds = evidence.review_rounds ?? 0;
  const open = (evidence.reviews ?? []).filter(wantsChanges).map((r) => r.perspective);
  if (rounds < config.risk.max_review_rounds || open.length === 0) return [];
  return [`uwagi nierozstrzygnięte po ${rounds} rundach poprawek (${[...open].sort().join(', ')})`];
}

/** Pokrycie zmienionych linii; warunek działa dopiero, gdy CI je liczy. */
function coverageProblems(evidence: Evidence, config: FactoryConfig): string[] {
  const coverage = evidence.diff_coverage;
  const minimum = config.risk.min_diff_coverage;
  if (coverage === undefined || coverage >= minimum) return [];
  return [`pokrycie zmienionych linii ${coverage}%, próg ${minimum}%`];
}

function occurrences(lines: readonly string[], marker: string): number {
  return lines.reduce((sum, line) => sum + line.split(marker).length - 1, 0);
}

/** Więcej wystąpień w liniach dodanych niż w usuniętych; przeniesienie znacznika się nie liczy. */
function netAdded(file: ChangedFile, marker: string): number {
  return occurrences(file.addedLines, marker) - occurrences(file.removedLines, marker);
}

/** Nazwa pliku bez rozszerzenia i znaczników testu: Button.test.ts, button.vue i test_button.gd → button. */
export function stem(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  return name.replace(/\.[^.]+$/, '').replace(/[._-](test|spec)$/, '').replace(/^test[_-]/, '');
}

/**
 * Usunięty plik testów albo ubytek asercji to osłabienie testów. Usunięcie testów razem z testowanym kodem albo
 * przy nowych testach z co najmniej taką liczbą asercji (zwykle przeniesienie z przepisaniem, którego git nie
 * rozpozna jako zmiany nazwy) daje Medium, a osłabienie testów High.
 */
function testProblems(files: readonly ChangedFile[], config: FactoryConfig): { weakened: string[]; moved: string[] } {
  const isTest = (path: string) => matchesAny(path, config.files.tests);
  const deletedCode = new Set(files.filter((f) => f.status === 'deleted' && !isTest(f.path)).map((f) => stem(f.path)));
  const tests = files.filter((f) => isTest(f.path));
  const assertions = (lines: readonly string[]) => config.assertion_markers.reduce((sum, marker) => sum + occurrences(lines, marker), 0);
  const removedAssertions = tests.filter((f) => f.status === 'deleted').reduce((sum, f) => sum + assertions(f.removedLines), 0);
  const addedTests = tests.filter((f) => f.status === 'added');
  const addedAssertions = addedTests.reduce((sum, f) => sum + assertions(f.addedLines), 0);
  const replaced = addedTests.length > 0 && addedAssertions >= removedAssertions;
  const weakened: string[] = [];
  const moved: string[] = [];
  for (const file of tests) {
    if (file.status === 'deleted') {
      if (deletedCode.has(stem(file.path))) moved.push(`usunięty plik testów razem z testowanym kodem: ${file.path}`);
      else if (replaced) {
        moved.push(`usunięty plik testów, ale zmiana dodaje testy z co najmniej tyloma asercjami (${addedAssertions} ≥ ${removedAssertions}): ${file.path}`);
      } else weakened.push(`usunięty plik testów, a testowany kod został: ${file.path}`);
      continue;
    }
    const removed = -config.assertion_markers.reduce((sum, marker) => sum + netAdded(file, marker), 0);
    if (removed > 0) weakened.push(`ubyło asercji w ${file.path}: ${removed}`);
  }
  return { weakened, moved };
}

/** Nowe wyłączenie reguły lub testu w kodzie daje Medium: właściciel sprawdza, czy było konieczne. */
function newMarkers(files: readonly ChangedFile[], config: FactoryConfig): string[] {
  return files
    .filter((file) => matchesAny(file.path, config.files.source))
    .flatMap((file) =>
      config.disable_markers
        .filter((marker) => netAdded(file, marker) > 0)
        .map((marker) => `nowy znacznik wyłączenia „${marker}” w ${file.path}`),
    );
}
