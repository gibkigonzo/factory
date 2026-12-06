// Schemat kontraktu projektu: pola factory.yml i presetów, warstwy i pola wymagane.

export const LEVELS = ['Low', 'High'] as const;
export type Level = (typeof LEVELS)[number];

export const GATES = ['file_lines', 'function_lines', 'complexity', 'nesting'] as const;
export type Gate = (typeof GATES)[number];


export const FILE_CLASSES = ['source', 'tests', 'lockfiles', 'generated', 'translations'] as const;
export type FileClass = (typeof FILE_CLASSES)[number];

export type Spec =
  | { kind: 'string'; pattern?: RegExp; hint?: string }
  | { kind: 'boolean' }
  | { kind: 'integer'; min: number }
  | { kind: 'number'; min: number; max: number }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'glob' }
  | { kind: 'list'; item: Spec }
  | { kind: 'map'; key: RegExp; keyHint: string; value: Spec }
  | { kind: 'object'; fields: Record<string, Spec>; required?: readonly string[] };

const NAME = /^[a-z][a-z0-9_-]*$/;
const NAME_HINT = 'małe litery, cyfry, „-” i „_”, na początku litera';

const text: Spec = { kind: 'string' };
const name: Spec = { kind: 'string', pattern: NAME, hint: NAME_HINT };
const positive: Spec = { kind: 'integer', min: 1 };
const level: Spec = { kind: 'enum', values: LEVELS };
const globs: Spec = { kind: 'list', item: { kind: 'glob' } };
const names: Spec = { kind: 'list', item: name };

/** Alias modelu (opus, sonnet, haiku) albo pełny identyfikator modelu Claude. */
export const MODEL = /^(opus|sonnet|haiku)$|^claude-[a-z0-9][a-z0-9.-]*$/;
const model: Spec = { kind: 'string', pattern: MODEL, hint: 'opus, sonnet, haiku albo pełny identyfikator modelu claude-…' };

/** Wysiłek rozumowania etapu (claude --effort); bez wpisu model działa na swoim domyślnym wysiłku. */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];
const effort: Spec = { kind: 'enum', values: EFFORTS };

/** Model doradcy (claude --advisor): alias albo pełny identyfikator; doradca musi być co najmniej tak mocny jak model etapu. */
export const ADVISOR = /^(opus|sonnet|fable)$|^claude-[a-z0-9][a-z0-9.-]*$/;
const advisor: Spec = { kind: 'string', pattern: ADVISOR, hint: 'opus, sonnet, fable albo pełny identyfikator modelu claude-…' };

/**
 * Katalog spoza repo, który implementer może czytać, np. źródła pobranych zależności (~/.cargo/registry/src).
 * Tylko w katalogu domowym runnera i bez segmentów `.` i `..`, więc nie wskaże niczego poza nim.
 */
export const READ_DIR = /^~(\/(?!\.\.?(\/|$))[A-Za-z0-9._-]+)+$/;
const readDir: Spec = { kind: 'string', pattern: READ_DIR, hint: 'ścieżka w katalogu domowym, np. ~/.cargo/registry/src' };

/** Plik w repo projektu: ścieżka względna, bez segmentów `.` i `..`. */
export const REPO_FILE = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._/-]+$/;

/**
 * Wytyczne projektu: plik z zasadami dla części kodu (np. wymiary komponentów, pisanie typów) i ścieżki, których dotyczy.
 * Taśma podaje go planerowi i implementerowi zawsze, a recenzentom, gdy PR zmienia któryś z plików ze ścieżek.
 */
const guideline: Spec = {
  kind: 'object',
  fields: {
    path: { kind: 'string', pattern: REPO_FILE, hint: 'ścieżka pliku w repo, np. design/guidelines.md' },
    paths: globs,
    about: text,
  },
  required: ['path', 'paths', 'about'],
};

function namedMap(value: Spec): Spec {
  return { kind: 'map', key: NAME, keyHint: NAME_HINT, value };
}

const sizeLimit: Spec = {
  kind: 'object',
  fields: { lines: positive, files: positive },
  required: ['lines', 'files'],
};

const risk: Spec = {
  kind: 'object',
  fields: {
    zone_levels: namedMap(level),
    unassigned: level,
    size: { kind: 'object', fields: { low: sizeLimit, split: sizeLimit }, required: ['low', 'split'] },
    min_confidence: { kind: 'number', min: 0, max: 1 },
    max_review_rounds: positive,
    min_diff_coverage: { kind: 'number', min: 0, max: 100 },
  },
};

const gates: Spec = {
  kind: 'object',
  fields: {
    file_lines: { kind: 'object', fields: { warn: positive, block: positive }, required: ['warn', 'block'] },
    function_lines: positive,
    complexity: positive,
    nesting: positive,
  },
};

const exception: Spec = {
  kind: 'object',
  fields: { path: { kind: 'glob' }, gate: { kind: 'enum', values: GATES }, max: positive, reason: text },
  required: ['path', 'gate', 'max', 'reason'],
};

const qualityIgnore: Spec = {
  kind: 'object',
  fields: { path: { kind: 'glob' }, reason: text },
  required: ['path', 'reason'],
};

const files: Spec = {
  kind: 'object',
  fields: Object.fromEntries(FILE_CLASSES.map((c) => [c, globs])),
};

/** Wszystkie pola, które może mieć dowolna warstwa. Co wolno której warstwie, mówią reguły niżej. */
export const SCHEMA: Extract<Spec, { kind: 'object' }> = {
  kind: 'object',
  fields: {
    project: { kind: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/, hint: 'litery, cyfry, „.”, „-” i „_”' },
    extends: names,
    commands: { kind: 'map', key: /^[a-z][a-z0-9_]*$/, keyHint: 'małe litery, cyfry i „_”', value: text },
    evidence: { kind: 'object', fields: { screenshots: text } },
    dependencies: {
      kind: 'object',
      fields: {
        add: text,
        add_dev: text,
        ecosystems: namedMap({ kind: 'object', fields: { add: text, add_dev: text, features: text, target: text } }),
      },
    },
    zones: namedMap(globs),
    zone_tests: namedMap(globs),
    files,
    disable_markers: { kind: 'list', item: text },
    assertion_markers: { kind: 'list', item: text },
    protected_files: globs,
    risk,
    gates,
    reviewers: { kind: 'object', fields: { perspectives: names, extra: names } },
    models: {
      kind: 'object',
      fields: { planner: model, implementer: model, risk_assessor: model, architect: model, reviewers: namedMap(model) },
    },
    effort: {
      kind: 'object',
      fields: { planner: effort, implementer: effort, risk_assessor: effort, architect: effort, reviewers: namedMap(effort) },
    },
    advisor: { kind: 'object', fields: { planner: advisor, implementer: advisor } },
    read_dirs: { kind: 'list', item: readDir },
    guidelines: { kind: 'list', item: guideline },
    shadow: {
      kind: 'object',
      fields: {
        gate_prs: positive,
        min_agreement: { kind: 'number', min: 0, max: 1 },
        max_false_low: { kind: 'integer', min: 0 },
        min_low: { kind: 'integer', min: 0 },
        revert_days: positive,
      },
    },
    exceptions: { kind: 'list', item: exception },
    quality: {
      kind: 'object',
      fields: {
        duplicate_lines: positive,
        repeated_classes: positive,
        architecture_every_prs: positive,
        architecture_max_issues: positive,
        conventions_max_issues: positive,
        ignore: { kind: 'list', item: qualityIgnore },
      },
    },
    wip_limit: positive,
    daily_runs: positive,
  },
};

export type LayerKind = 'base' | 'preset' | 'project';

/** Pola, które ustawia tylko factory.yml projektu. */
export const PROJECT_ONLY = [
  'project',
  'extends',
  'commands',
  'evidence',
  'dependencies',
  'exceptions',
  'guidelines',
  'reviewers.extra',
  'quality.ignore',
] as const;

/** Progi i reguły wspólne dla wszystkich projektów; projekt ich nie zmienia. */
export const BASE_ONLY: Record<string, string> = {
  gates: 'progi bramek jakości ustala warstwa base; wyjątek dla ścieżki wpisz w exceptions',
  'risk.zone_levels': 'poziomy stref ustala warstwa base; ścieżki przypisz do stref w zones',
  'risk.unassigned': 'poziom ścieżek spoza mapy stref ustala warstwa base',
  'risk.size': 'progi rozmiaru ustala warstwa base',
  'risk.min_confidence': 'próg pewności recenzentów ustala warstwa base',
  'risk.max_review_rounds': 'limit rund poprawek ustala warstwa base',
  'risk.min_diff_coverage': 'próg pokrycia zmienionych linii ustala warstwa base',
  'reviewers.perspectives': 'podstawowe perspektywy ustala warstwa base; dodatkowe wpisz w reviewers.extra',
  shadow: 'progi Bramki 1 ustala warstwa base',
  'quality.duplicate_lines': 'progi powtórzeń ustala warstwa base; ścieżkę wyłączysz w quality.ignore',
  'quality.repeated_classes': 'progi powtórzeń ustala warstwa base; ścieżkę wyłączysz w quality.ignore',
  'quality.architecture_every_prs': 'częstotliwość przeglądu architektury ustala warstwa base',
  'quality.architecture_max_issues': 'limit propozycji przeglądu architektury ustala warstwa base',
  'quality.conventions_max_issues': 'limit propozycji przeglądu instrukcji ustala warstwa base',
};

/** Pola presetu języka lub frameworka. */
export const PRESET_FIELDS = ['zones', 'zone_tests', 'files', 'disable_markers', 'assertion_markers', 'protected_files', 'read_dirs'] as const;

export const REQUIRED: Record<LayerKind, readonly string[]> = {
  base: [
    'risk.zone_levels',
    'risk.unassigned',
    'risk.size',
    'risk.min_confidence',
    'risk.max_review_rounds',
    'risk.min_diff_coverage',
    'gates.file_lines',
    'gates.function_lines',
    'gates.complexity',
    'gates.nesting',
    'reviewers.perspectives',
    'models.planner',
    'models.implementer',
    'models.risk_assessor',
    'models.architect',
    'models.reviewers.default',
    'shadow.gate_prs',
    'shadow.min_agreement',
    'shadow.max_false_low',
    'shadow.min_low',
    'shadow.revert_days',
    'quality.duplicate_lines',
    'quality.repeated_classes',
    'quality.architecture_every_prs',
    'quality.architecture_max_issues',
    'quality.conventions_max_issues',
    'wip_limit',
    'daily_runs',
  ],
  preset: [],
  project: ['project', 'extends', 'commands.test', 'commands.build'],
};

export interface SizeLimit {
  lines: number;
  files: number;
}

export interface EcosystemCommands {
  add?: string;
  add_dev?: string;
  features?: string;
  /** Flaga platformy pakietu, np. --target dla cargo add; planer podaje platformę w polu target zależności. */
  target?: string;
}

export interface Guideline {
  path: string;
  paths: string[];
  about: string;
}

export interface GateException {
  path: string;
  gate: Gate;
  max: number;
  reason: string;
}

export interface ZoneSource {
  zone: string;
  glob: string;
  layer: string;
}

/** Konfiguracja po złożeniu warstw i uzupełnieniu pustych list. */
export interface FactoryConfig {
  project: string;
  extends: string[];
  commands: Record<string, string>;
  evidence: { screenshots?: string };
  /** Komendy instalacji nowych zależności z planu; workflow dokleja do nich `nazwa@wersja`. Implementer ich nie dostaje.
   * `ecosystems` to kolejne menedżery pakietów (np. cargo), a `features` to ich flaga funkcji pakietu (np. --features). */
  dependencies: { add?: string; add_dev?: string; ecosystems?: Record<string, EcosystemCommands> };
  zones: Record<string, string[]>;
  /** Skąd pochodzi każdy wzorzec strefy: `base`, nazwa presetu albo `project`. Uzupełnia loader, nie factory.yml;
   * reguła stref daje pierwszeństwo wpisom projektu (scripts/risk/rules.ts). */
  zone_sources?: ZoneSource[];
  /** Testy spoza ścieżek strefy, które ją sprawdzają, np. e2e dla stron i układu (reguła 3). */
  zone_tests: Record<string, string[]>;
  files: Record<FileClass, string[]>;
  disable_markers: string[];
  assertion_markers: string[];
  protected_files: string[];
  risk: {
    zone_levels: Record<string, Level>;
    unassigned: Level;
    size: { low: SizeLimit; split: SizeLimit };
    min_confidence: number;
    max_review_rounds: number;
    min_diff_coverage: number;
  };
  gates: {
    file_lines: { warn: number; block: number };
    function_lines: number;
    complexity: number;
    nesting: number;
  };
  reviewers: { perspectives: string[]; extra: string[] };
  /** Model na każdym etapie taśmy; `reviewers.default` dla perspektyw bez własnego wpisu. */
  models: {
    planner: string;
    implementer: string;
    risk_assessor: string;
    architect: string;
    reviewers: Record<string, string> & { default: string };
  };
  /** Wysiłek na etapie i dla perspektyw recenzji (reviewers.default i nazwy perspektyw); brak wpisu: domyślny modelu. */
  effort?: { planner?: Effort; implementer?: Effort; risk_assessor?: Effort; architect?: Effort; reviewers?: Record<string, Effort> };
  /** Doradca w sesji planera albo implementera (eksperyment): mocniejszy model, którego agent pyta w kluczowych chwilach. */
  advisor?: { planner?: string; implementer?: string };
  /** Katalogi spoza repo do odczytu przez implementera (--add-dir), np. źródła zależności; ścieżki od ~/. */
  read_dirs: string[];
  /** Pliki z wytycznymi projektu i ścieżki, których dotyczą; `about` mówi agentom, czego dotyczą. */
  guidelines: Guideline[];
  /** Progi Bramki 1 trybu cienia. */
  shadow: { gate_prs: number; min_agreement: number; max_false_low: number; min_low: number; revert_days: number };
  exceptions: GateException[];
  /** Powtórzenia w kodzie i przegląd architektury. `ignore` to ścieżki wyłączone z wykrywania powtórzeń, z powodem. */
  quality: {
    duplicate_lines: number;
    repeated_classes: number;
    architecture_every_prs: number;
    architecture_max_issues: number;
    conventions_max_issues: number;
    ignore: { path: string; reason: string }[];
  };
  wip_limit: number;
  daily_runs: number;
}
