// Wyjście agentów fabryki: wyciąga ostatni blok ```json z odpowiedzi agenta i sprawdza go schematem.
// Workflowy ustawiają etykiety i składają dowody tylko na podstawie sprawdzonego wyjścia.
//
// Użycie: node scripts/agents/output.ts <plan|implementation|verdict|behavior> <plik z odpowiedzią agenta>

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../config/spec.ts';
import type { Spec } from '../config/spec.ts';
import { check } from '../config/validate.ts';
import type { Issue } from '../config/validate.ts';
import { BEHAVIOR_SPEC, REVIEW_SPEC } from '../risk/evidence.ts';

const text: Spec = { kind: 'string' };
const texts: Spec = { kind: 'list', item: text };
const count: Spec = { kind: 'integer', min: 0 };


/**
 * Kryterium z dowodem. W planie ma też przypadki testowe (sytuacja → oczekiwany wynik), które implementer zamienia w
 * testy, a recenzent testów rozlicza; implementer może je przepisać. Rozpisanie kryterium na przypadki wyciąga
 * niejasność specu przed kodem, a nie w trzeciej rundzie poprawek (lekcja z aplikacji: „6 px od każdej krawędzi”
 * nie dało się spełnić przy przyciskach 8 px od siebie).
 */
const CRITERION: Spec = {
  kind: 'object',
  fields: { criterion: text, evidence: text, cases: texts },
  required: ['criterion', 'evidence'],
};

/** Nowa zależność z planu. Nazwa i wersja bez znaków powłoki, bo workflow dokleja je do komendy instalacji. */
export const DEPENDENCY_NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
export const DEPENDENCY_VERSION = /^\d+(\.\d+){0,2}$/;
/** Menedżer pakietów spoza domyślnego, np. cargo; nazwa z dependencies.ecosystems w factory.yml. */
export const DEPENDENCY_ECOSYSTEM = /^[a-z][a-z0-9_-]*$/;
/**
 * Platforma zależności (np. skrzynia tylko dla Androida): `cfg(target_os = "…")` albo triple celu. Workflow ujmuje ją
 * w apostrofy, więc wzorzec nie dopuszcza apostrofu ani innych znaków poza tymi z dwóch form.
 */
export const DEPENDENCY_TARGET = /^(cfg\(target_os = "[a-z]+"\)|[a-z0-9_]+(-[a-z0-9_]+){1,3})$/;
/** Funkcja pakietu (np. feature skrzyni Rusta): bez znaków powłoki. */
export const DEPENDENCY_FEATURE = /^[A-Za-z0-9_][A-Za-z0-9_-]*(\/[A-Za-z0-9_][A-Za-z0-9_-]*)?$/;

const DEPENDENCY: Spec = {
  kind: 'object',
  fields: {
    name: { kind: 'string', pattern: DEPENDENCY_NAME, hint: 'nazwa pakietu, np. tailwindcss albo @scope/pakiet' },
    version: { kind: 'string', pattern: DEPENDENCY_VERSION, hint: 'wersja albo jej początek, np. 4, 4.1 albo 4.1.3' },
    dev: { kind: 'boolean' },
    ecosystem: { kind: 'string', pattern: DEPENDENCY_ECOSYSTEM, hint: 'menedżer z dependencies.ecosystems, np. cargo' },
    features: {
      kind: 'list',
      item: { kind: 'string', pattern: DEPENDENCY_FEATURE, hint: 'nazwa funkcji pakietu, np. derive albo serde/std' },
    },
    target: { kind: 'string', pattern: DEPENDENCY_TARGET, hint: 'platforma, np. cfg(target_os = "android") albo aarch64-linux-android' },
  },
  required: ['name', 'version'],
};

/** Pytanie do właściciela: opcje do wyboru i numer rekomendowanej (od 1). Odpowiedź przychodzi komendą /plan albo /change. */
export const QUESTION_SPEC: Spec = {
  kind: 'object',
  fields: { question: text, options: texts, recommended: { kind: 'integer', min: 1 } },
  required: ['question', 'options', 'recommended'],
};

/** Decyzja planu, której spec nie przesądza: wybór, powód i odrzucone opcje z powodem. */
const DECISION: Spec = {
  kind: 'object',
  fields: { choice: text, reason: text, rejected: texts },
  required: ['choice', 'reason'],
};

/** Odpowiedź planera na uwagę albo pytanie właściciela z komendy /plan. */
const REPLY: Spec = { kind: 'object', fields: { remark: text, reply: text }, required: ['remark', 'reply'] };

/** Plan planera: decyzja, szacowany rozmiar, pliki, prognoza poziomu i plan dowodów. */
export const PLAN_SPEC: Spec = {
  kind: 'object',
  fields: {
    decision: { kind: 'enum', values: ['planned', 'blocked', 'split'] },
    summary: text,
    details: text,
    size: { kind: 'object', fields: { lines: count, files: count }, required: ['lines', 'files'] },
    files: texts,
    expected_level: { kind: 'enum', values: LEVELS },
    tests: texts,
    acceptance: { kind: 'list', item: CRITERION },
    assumptions: texts,
    dependencies: { kind: 'list', item: DEPENDENCY },
    decisions: { kind: 'list', item: DECISION },
    replies: { kind: 'list', item: REPLY },
    questions: { kind: 'list', item: QUESTION_SPEC },
    sub_issues: {
      kind: 'list',
      item: { kind: 'object', fields: { title: text, body: text }, required: ['title', 'body'] },
    },
    line_problem: text,
    convention_gap: text,
  },
  required: ['decision', 'summary', 'size', 'files', 'expected_level', 'acceptance', 'assumptions'],
};

/** Blok JSON w opisie PR implementera: stan, dowody kryteriów i założenia. */
export const IMPLEMENTATION_SPEC: Spec = {
  kind: 'object',
  fields: {
    issue: { kind: 'integer', min: 1 },
    status: { kind: 'enum', values: ['done', 'blocked'] },
    blocker: text,
    question: QUESTION_SPEC,
    summary: text,
    bugfix: { kind: 'boolean' },
    regression_test: text,
    acceptance: { kind: 'list', item: CRITERION },
    assumptions: texts,
    line_problem: text,
    convention_gap: text,
  },
  required: ['issue', 'status', 'bugfix', 'acceptance', 'assumptions'],
};

/** Przegląd architektury: propozycje refaktoru jako notatki do backlogu. Limit i powtórzenia sprawdza skrypt. */
export const ARCHITECTURE_SPEC: Spec = {
  kind: 'object',
  fields: {
    summary: text,
    proposals: {
      kind: 'list',
      item: {
        kind: 'object',
        fields: {
          title: text,
          problem: text,
          proposal: text,
          places: texts,
          size: { kind: 'object', fields: { lines: count, files: count }, required: ['lines', 'files'] },
        },
        required: ['title', 'problem', 'proposal', 'places', 'size'],
      },
    },
    conventions: {
      kind: 'list',
      item: {
        kind: 'object',
        fields: { title: text, signals: texts, target: text, paths: texts, text },
        required: ['title', 'signals', 'target', 'paths', 'text'],
      },
    },
    line_problem: text,
  },
  required: ['summary', 'proposals'],
};

export interface Question {
  question: string;
  options: string[];
  recommended: number;
}

export const OUTPUTS = {
  plan: PLAN_SPEC,
  implementation: IMPLEMENTATION_SPEC,
  verdict: REVIEW_SPEC,
  behavior: BEHAVIOR_SPEC,
  architecture: ARCHITECTURE_SPEC,
} as const;

export type OutputKind = keyof typeof OUTPUTS;

export function isOutputKind(kind: string): kind is OutputKind {
  return Object.hasOwn(OUTPUTS, kind);
}

/** Ostatni blok ```json z wiadomości albo cała wiadomość, jeśli jest samym JSON-em. */
export function extractJson(message: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const blocks = [...message.matchAll(/```json[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g)];
  const source = blocks.length > 0 ? blocks[blocks.length - 1]![1]! : message.trim();
  if (blocks.length === 0 && !source.startsWith('{')) return { ok: false, error: 'brak bloku ```json w odpowiedzi agenta' };
  try {
    return { ok: true, value: JSON.parse(source) };
  } catch (error) {
    return { ok: false, error: `nieprawidłowy JSON: ${(error as Error).message}` };
  }
}

function semanticProblems(kind: OutputKind, value: Record<string, unknown>): Issue[] {
  const length = (key: string) => (Array.isArray(value[key]) ? (value[key] as unknown[]).length : 0);
  const questions = kind === 'plan' ? ((value.questions as Question[] | undefined) ?? []) : value.question ? [value.question as Question] : [];
  const bad = questions.findIndex((q) => q.options.length < 2 || q.recommended > q.options.length);
  if (bad >= 0) {
    const path = kind === 'plan' ? `questions[${bad}]` : 'question';
    return [{ path, message: 'pytanie wymaga co najmniej dwóch opcji, a recommended to numer jednej z nich (od 1)' }];
  }
  if (kind === 'plan') {
    if (value.decision === 'blocked' && length('questions') === 0) {
      return [{ path: 'questions', message: 'decyzja blocked wymaga pytań do właściciela' }];
    }
    if (value.decision === 'split' && length('sub_issues') < 2) {
      return [{ path: 'sub_issues', message: 'decyzja split wymaga co najmniej dwóch mniejszych issue' }];
    }
    if (value.decision === 'planned' && length('questions') > 0) {
      return [{ path: 'questions', message: 'plan z decyzją planned nie może mieć otwartych pytań' }];
    }
    if (value.decision === 'planned') {
      const acceptance = (value.acceptance as { cases?: unknown[] }[] | undefined) ?? [];
      const missing = acceptance.findIndex((a) => !Array.isArray(a.cases) || a.cases.length === 0);
      if (missing >= 0) {
        return [{ path: `acceptance[${missing}].cases`, message: 'każde kryterium planu wymaga co najmniej jednego przypadku testowego' }];
      }
    }
    // Lekcja z aplikacji: planer wybrał starszą wersję skrzyni bez magazynu dla Androida, a plan nie mówił dlaczego.
    if (value.decision === 'planned' && length('dependencies') > 0 && length('decisions') === 0) {
      return [{ path: 'decisions', message: 'plan z nowymi zależnościami wymaga decyzji z powodem i odrzuconymi opcjami' }];
    }
  }
  if (kind === 'implementation' && value.question && value.status !== 'blocked') {
    return [{ path: 'question', message: 'pytanie do właściciela wymaga statusu blocked' }];
  }
  if (kind === 'implementation' && value.status === 'blocked' && !value.blocker) {
    return [{ path: 'blocker', message: 'status blocked wymaga opisu blokady' }];
  }
  if (kind === 'implementation' && value.bugfix === true && value.regression_test === undefined) {
    return [{ path: 'regression_test', message: 'poprawka błędu wymaga testu regresji' }];
  }
  return [];
}

export function parseOutput(
  kind: OutputKind,
  message: string,
  file: string,
): { ok: true; value: unknown } | { ok: false; errors: string[] } {
  const extracted = extractJson(message);
  if (!extracted.ok) return { ok: false, errors: [`${file}: ${extracted.error}`] };
  const issues: Issue[] = [];
  check(extracted.value, OUTPUTS[kind], '', issues);
  if (issues.length === 0) issues.push(...semanticProblems(kind, extracted.value as Record<string, unknown>));
  if (issues.length > 0) return { ok: false, errors: issues.map((i) => `${file}: ${i.path ? `${i.path}: ` : ''}${i.message}`) };
  return { ok: true, value: extracted.value };
}

function main(args: string[]): number {
  const [kind, file] = args;
  if (!kind || !file || !isOutputKind(kind)) {
    console.error(`Użycie: node scripts/agents/output.ts <${Object.keys(OUTPUTS).join('|')}> <plik>`);
    return 1;
  }
  const result = parseOutput(kind, readFileSync(file, 'utf8'), file);
  if (!result.ok) {
    console.error(`Wyjście agenta odrzucone:\n${result.errors.map((e) => `- ${e}`).join('\n')}`);
    return 1;
  }
  console.log(JSON.stringify(result.value, null, 2));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
