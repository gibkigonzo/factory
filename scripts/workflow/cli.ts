// Jedno wejście dla kroków workflowów fabryki. Każda podkomenda robi jedną deterministyczną rzecz.
// Użycie: node scripts/workflow/cli.ts <podkomenda> [opcje]

import { closeSync, existsSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isOutputKind, OUTPUTS, parseOutput } from '../agents/output.ts';
import type { Question } from '../agents/output.ts';
import { READ_DIR } from '../config/spec.ts';
import type { FactoryConfig } from '../config/spec.ts';
import type { Assessment, Evidence, Review } from '../risk/types.ts';
import { collectIssueTasks, collectLineProblems, collectQueueWaits, collectRecords, factoryIssues, stopState } from '../journal/collect.ts';
import { journalCsv, journalJson, problemsCsv, taskRows } from '../journal/export.ts';
import { renderJournal } from '../journal/journal.ts';
import { readyComment, readyRecord } from '../journal/ready.ts';
import { runCommands } from './ci.ts';
import { buildEvidence } from './evidence.ts';
import type { CiResult, Implementation } from './evidence.ts';
import { toJsonSchema } from './jsonschema.ts';
import { branchName, DENIED_FOR_READERS, implementerTools, pathProblems, READ_ONLY_TOOLS } from './patch.ts';
import { architecturePrompt, assessPrompt, implementPrompt, planPrompt, reviewPrompt } from './prompts.ts';
import { carryAcceptance, latestMarked, lineProblemBlock, parseConventionGaps, parseLineProblems, planComment, PLAN_MARKER, prBody, previousImplementation, PR_MARKER, questionBlock, questionLines } from './render.ts';
import { claudeRuns } from './budget.ts';
import type { Run } from './budget.ts';
import { installCommands } from './dependencies.ts';
import { packageLockChanges, skippedSummary } from './lockfiles.ts';
import type { SkippedFile } from './lockfiles.ts';
import { matchesAny } from '../risk/glob.ts';
import { addedLines, duplicateBlocks, duplicatesReport, introducedBy, repeatedClasses } from '../quality/duplicates.ts';
import { isDue, newNotes, runComment, TRACKING_BODY, TRACKING_TITLE } from '../quality/architecture.ts';
import { hotFiles, hotFilesReport } from '../quality/hotfiles.ts';
import type { RecentPull } from '../quality/hotfiles.ts';
import { conventionSignals } from '../quality/conventions.ts';
import type { RawPull } from '../quality/conventions.ts';
import type { ArchitectureOutput } from '../quality/architecture.ts';
import type { SourceFile } from '../quality/duplicates.ts';
import type { Dependency } from './dependencies.ts';
import { nextRound, noChangeComment, roundComment } from './loop.ts';
import { admitPlan, closedDependencies, splitDependencies, gate, queueState, release } from './queue.ts';
import { followUpPlan, parseFollowUps } from './followup.ts';
import { renderReport, REPORT_MARKER } from './report.ts';
import type { PanelSummary } from './report.ts';
import { compareScreenshots, galleryComment, runScreenshots, unchangedVerdict, visualSummary, writeGallery } from './screenshots.ts';
import { parseDependencies, parseSpec, resolveSplitDependencies } from './spec.ts';
import { isStage, parseUsageBlocks, parseUsageList, readUsage, sessionError, sessionStarted, STAGES, sumUsage } from './usage.ts';
import type { Usage } from './usage.ts';

class UsageError extends Error {}

const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const optionalJson = (path: string): unknown => (existsSync(path) ? json(path) : undefined);
const config = (path?: string): FactoryConfig => json(required(path, '--config')) as FactoryConfig;

function required(value: string | undefined, name: string): string {
  if (!value) throw new UsageError(`brak opcji ${name}`);
  return value;
}

function options(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      config: { type: 'string' },
      work: { type: 'string', default: '.factory/work' },
      issue: { type: 'string' },
      pr: { type: 'string' },
      agent: { type: 'string' },
      criteria: { type: 'string' },
      change: { type: 'boolean', default: false },
      conflicts: { type: 'string' },
      out: { type: 'string' },
      skip: { type: 'string', default: '' },
      rounds: { type: 'string', default: '0' },
      assessment: { type: 'string' },
      panel: { type: 'string' },
      plan: { type: 'string' },
      note: { type: 'string' },
      implementation: { type: 'string' },
      title: { type: 'string' },
      evidence: { type: 'string' },
      raw: { type: 'string' },
      owners: { type: 'string' },
      usage: { type: 'string' },
      previous: { type: 'string' },
      file: { type: 'string' },
      stage: { type: 'string' },
      dir: { type: 'string' },
      limit: { type: 'string' },
      round: { type: 'string', default: '0' },
      waiting: { type: 'string' },
      admit: { type: 'string' },
      runs: { type: 'string' },
      name: { type: 'string' },
      base: { type: 'string' },
      summary: { type: 'string' },
      url: { type: 'string' },
      sha: { type: 'string' },
      'run-url': { type: 'string' },
      'files-url': { type: 'string' },
      before: { type: 'string' },
      publish: { type: 'string' },
      setup: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
    },
  });
}

type Values = ReturnType<typeof options>['values'];

function prompt(stage: string | undefined, v: Values): string {
  const ctx = { work: v.work!, issue: v.issue ? Number(v.issue) : undefined, pr: v.pr ? Number(v.pr) : undefined };
  if (stage === 'plan') return planPrompt(ctx);
  if (stage === 'implement') {
    const cfg = optionalJson(join(ctx.work, 'config.json')) as FactoryConfig | undefined;
    const readDirs = v.dir ? (cfg?.read_dirs ?? []).filter((d) => READ_DIR.test(d)).map((d) => `${v.dir}${d.slice(1)}`) : [];
    return implementPrompt({ ...ctx, change: v.change, screenshots: cfg?.evidence?.screenshots, conflicts: v.conflicts, readDirs });
  }
  if (stage === 'review') {
    return reviewPrompt({ ...ctx, agent: required(v.agent, '--agent'), criteria: v.criteria, previousRound: v.previous });
  }
  if (stage === 'assess') return assessPrompt(ctx);
  if (stage === 'architecture') {
    const cfg = optionalJson(join(ctx.work, 'config.json')) as FactoryConfig | undefined;
    return architecturePrompt({ ...ctx, max: Number(required(v.limit, '--limit')), conventions: cfg?.quality?.conventions_max_issues ?? 0 });
  }
  throw new UsageError('prompt: etap plan, implement, review, assess albo architecture');
}

function verdicts(work: string): Review[] {
  const dir = join(work, 'verdicts');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => json(join(dir, f)) as Review) : [];
}

function waiting(value: string | undefined): 'queue' | 'approval' | undefined {
  if (value === undefined || value === '') return undefined;
  if (value !== 'queue' && value !== 'approval') throw new UsageError(`--waiting: queue albo approval, jest: ${value}`);
  return value;
}

/** Wynik `queue-admit` z pliku: wspólne pliki, na które czeka zadanie; bez pliku albo bez kolizji nic. */
function admission(path: string | undefined): { issues: number[]; files: string[] } | undefined {
  const value = path ? (optionalJson(path) as { clash?: { issues?: unknown; files?: unknown } } | undefined) : undefined;
  const clash = value?.clash;
  if (!clash || !Array.isArray(clash.issues) || !Array.isArray(clash.files)) return undefined;
  return {
    issues: clash.issues.filter((n): n is number => Number.isInteger(n) && n > 0),
    files: clash.files.filter((f): f is string => typeof f === 'string' && f.length > 0),
  };
}

function evidence(v: Values): string {
  const work = v.work!;
  const reviews = verdicts(work);
  const result = buildEvidence({
    spec: parseSpec(readFileSync(join(work, 'spec.md'), 'utf8')),
    ci: optionalJson(join(work, 'ci.json')) as CiResult | undefined,
    implementation: optionalJson(join(work, 'implementation.json')) as Implementation | undefined,
    reviews,
    behavior: optionalJson(join(work, 'behavior.json')) as { level: 'Low' | 'High'; reason: string } | undefined,
    rounds: Number(v.rounds),
  });
  return JSON.stringify(result, null, 2);
}

function extract(kind: string | undefined, file: string | undefined): string {
  if (!kind || !isOutputKind(kind)) throw new UsageError(`extract: rodzaj ${Object.keys(OUTPUTS).join('|')}`);
  const result = parseOutput(kind, readFileSync(required(file, 'plik'), 'utf8'), file!);
  if (!result.ok) throw new UsageError(`Wyjście agenta odrzucone:\n${result.errors.map((e) => `- ${e}`).join('\n')}`);
  return JSON.stringify(result.value, null, 2);
}

/** Plik z listą rekordów zużycia; brak pliku albo zły format to pusta lista. */
function usageFile(path: string | undefined): Usage[] {
  if (!path || !existsSync(path)) return [];
  try {
    return parseUsageList(json(path));
  } catch {
    return [];
  }
}

/** Zużycie ze wszystkich plików JSON w katalogu (artefakty factory-usage-*), zsumowane na etap i recenzenta. */
function usageDir(dir: string): Usage[] {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  return sumUsage(files.flatMap((f) => usageFile(join(dir, f))));
}

/** Zużycie jednej sesji z pliku przebiegu claude-code-action. Zapisuje plik tylko, gdy przebieg ma wynik. */
function usage(v: Values): string {
  const stage = required(v.stage, '--stage');
  if (!isStage(stage)) throw new UsageError(`usage: etap ${STAGES.join('|')}`);
  const file = required(v.file, '--file');
  const raw = existsSync(file) ? json(file) : undefined;
  const record = raw === undefined ? undefined : readUsage(raw, stage, v.name);
  if (!record) return `zużycie: brak wyniku w ${file}`;
  writeFileSync(required(v.out, '--out'), JSON.stringify([record]));
  const error = sessionError(raw);
  const line = `zużycie ${stage}: ${record.cost} USD, tury ${record.turns}, tokeny wyjścia ${record.output}`;
  return error ? `${line}\n::warning::Sesja Claude zakończyła się błędem: ${error}` : line;
}

function marked(kind: 'plan' | 'implementation', v: Values): string {
  const source = JSON.parse(readFileSync(0, 'utf8')) as unknown;
  const comments = Array.isArray(source) ? source : [{ body: (source as { body?: string }).body, user: { login: 'github-actions[bot]' } }];
  const value = latestMarked(comments, kind === 'plan' ? PLAN_MARKER : PR_MARKER);
  if (value === undefined) throw new UsageError(`nie znaleziono bloku ${kind} (${v.issue ?? v.pr ?? ''})`);
  return JSON.stringify(value, null, 2);
}

function run(command: string | undefined, rest: string[]): string {
  const { values: v, positionals: p } = options(rest);
  switch (command) {
    case 'schema':
      if (!p[0] || !isOutputKind(p[0])) throw new UsageError('schema: rodzaj plan|implementation|verdict|behavior');
      return JSON.stringify(toJsonSchema(OUTPUTS[p[0]]));
    case 'prompt':
      return prompt(p[0], v);
    case 'extract':
      return extract(p[0], p[1]);
    case 'spec':
      return JSON.stringify(parseSpec(readFileSync(required(p[0], 'plik'), 'utf8')), null, 2);
    case 'evidence':
      return evidence(v);
    case 'usage':
      return usage(v);
    case 'review-diff':
      return reviewDiff(v);
    case 'budget':
      return String(claudeRuns(json(required(v.runs, '--runs')) as Run[]));
    case 'started': {
      const file = required(v.file, '--file');
      if (!existsSync(file) || !sessionStarted(json(file))) throw new UsageError('Claude nie wystartował: brak wyniku sesji albo błąd bez kosztu');
      return 'Claude wystartował';
    }
    case 'usage-sum':
      return JSON.stringify(usageDir(required(v.dir, '--dir')));
    case 'report':
      return renderReport(
        json(required(v.assessment, '--assessment')) as Assessment,
        v.panel ? (json(v.panel) as PanelSummary) : undefined,
        v.evidence ? ((json(v.evidence) as Evidence).reviews ?? []) : [],
      );
    case 'follow-up': {
      // Po merge'u PR fabryki: uwagi z ostatniego raportu oceny od konta taśmy → JSON z osobną notatką (medium i wyżej)
      // i komentarzem do zbiorczej notatki (low); pusty, gdy nie ma nic nowego do zapisania.
      const pr = Number(required(v.pr, '--pr'));
      const bodies = (path?: string) => ((path ? optionalJson(path) : undefined) as { body?: string }[] | undefined ?? []).map((i) => i.body ?? '');
      const comments = json(required(v.file, '--file')) as { user?: { login?: string }; body?: string }[];
      const report = comments.filter((c) => c.user?.login === 'github-actions[bot]' && c.body?.includes(REPORT_MARKER)).at(-1);
      const items = parseFollowUps(report?.body ?? '');
      const plan = followUpPlan({ pr, title: v.title, items, existing: bodies(required(v.raw, '--raw')), collective: bodies(v.previous) });
      return plan.note || plan.minor || plan.design ? JSON.stringify(plan) : '';
    }
    case 'plan-comment':
      return planComment(
        json(required(v.plan, '--plan')) as Parameters<typeof planComment>[0],
        v.note,
        usageFile(v.usage),
        waiting(v.waiting),
        undefined,
        admission(v.admit),
      );
    case 'install-commands': {
      const plan = json(required(v.plan, '--plan')) as { dependencies?: Dependency[] };
      const result = installCommands(plan.dependencies ?? [], config(v.config));
      if (!result.ok) throw new UsageError(result.reason);
      return result.commands.join('\n');
    }
    case 'loop': {
      const work = v.work!;
      const input = { ci: optionalJson(join(work, 'ci.json')) as CiResult | undefined, reviews: verdicts(work), round: Number(v.round), maxRounds: config(v.config).risk.max_review_rounds };
      const decision = nextRound(input);
      if (decision.retry) writeFileSync(required(v.out, '--out'), roundComment(input, v.usage ? usageDir(v.usage) : []));
      return JSON.stringify(decision);
    }
    case 'no-change-comment':
      return noChangeComment(json(required(v.implementation, '--implementation')) as Implementation, Number(required(v.round, '--round')));
    case 'pr-body': {
      const before = v.previous && existsSync(v.previous) ? readFileSync(v.previous, 'utf8') : '';
      const implementation = json(required(v.implementation, '--implementation')) as Implementation;
      const previous = previousImplementation(before)?.acceptance;
      return prBody(
        { ...implementation, acceptance: carryAcceptance(implementation.acceptance, Array.isArray(previous) ? previous : []) },
        [...parseUsageBlocks(before), ...usageFile(v.usage)],
        parseLineProblems(before),
        undefined,
        parseConventionGaps(before),
      );
    }
    case 'question-block': {
      // Pytanie implementera do właściciela z opcjami i rekomendacją; pusty, gdy implementer nie pytał.
      // W rundzie otwartego PR odpowiedź idzie przez /change w PR, a przed PR przez /plan w issue.
      const output = json(required(v.implementation, '--implementation')) as { question?: Question };
      if (!output.question) return '';
      const command = v.pr ? '/change' : '/plan';
      const block = questionBlock({ stage: 'implement', command, questions: [output.question], at: new Date().toISOString() });
      return [...questionLines([output.question], command), '', block].join('\n');
    }
    case 'line-problem': {
      // Problem taśmy z wyjścia agenta jako tekst do komentarza z blokadą; pusty, gdy agent nic nie zgłosił.
      const output = json(required(v.implementation, '--implementation')) as { line_problem?: string };
      const problem = output.line_problem?.trim();
      return problem ? lineProblemBlock({ stage: required(v.stage, '--stage'), problem, at: new Date().toISOString() }) : '';
    }
    case 'ready-comment':
      return readyComment(
        readyRecord(
          Number(required(v.pr, '--pr')),
          json(required(v.assessment, '--assessment')) as Assessment,
          json(required(v.evidence, '--evidence')) as Evidence,
          usageFile(v.usage),
        ),
      );
    case 'journal': {
      const updated = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
      const raw = required(v.raw, '--raw');
      return renderJournal(collectRecords(raw), updated, {
        tasks: collectIssueTasks(raw),
        filesUrl: v['files-url'],
        problems: collectLineProblems(raw),
        stopped: stopState(raw),
        queueWaits: collectQueueWaits(raw),
      });
    }
    case 'journal-export': {
      // Jeden wiersz na zadanie, także bez PR: journal.csv (tabela) i journal.json obok dziennika.
      const raw = required(v.raw, '--raw');
      const out = required(v.out, '--out');
      const rows = taskRows(collectRecords(raw), collectIssueTasks(raw));
      const problems = collectLineProblems(raw);
      writeFileSync(join(out, 'journal.csv'), journalCsv(rows));
      writeFileSync(join(out, 'problemy.csv'), problemsCsv(problems));
      writeFileSync(
        join(out, 'journal.json'),
        journalJson(rows, new Date().toISOString(), { problems, stopped: stopState(raw), queueWaits: collectQueueWaits(raw) }),
      );
      return `Statystyki: ${rows.length} zadań`;
    }
    case 'journal-issues':
      return factoryIssues(required(v.raw, '--raw')).join('\n');
    case 'queue-admit': {
      const issue = Number(required(v.issue, '--issue'));
      const plan = json(required(v.plan, '--plan')) as { files?: string[] };
      const state = queueState(required(v.raw, '--raw'), issue);
      return JSON.stringify(admitPlan({ issue, files: plan.files ?? [] }, state, limit(v)));
    }
    case 'queue-gate': {
      // Przed planem: zależności ze specu i limit WIP. Treść issue z danych kolejki, które pobrał queue-raw.sh.
      const issue = Number(required(v.issue, '--issue'));
      const raw = required(v.raw, '--raw');
      const body = (JSON.parse(readFileSync(join(raw, 'issues.json'), 'utf8')) as { number: number; body?: string }[])
        .find((i) => i.number === issue)?.body ?? '';
      return JSON.stringify(gate(issue, parseDependencies(body, issue), queueState(raw, issue), limit(v)));
    }
    case 'queue-deps':
      return closedDependencies(required(v.raw, '--raw')).join('\n');
    case 'split-body': {
      // Spec podzadania z tytułami rodzeństwa w „Zależy od” zamienionymi na numery już założonych podzadań.
      const created = (optionalJson(required(v.raw, '--raw')) as Record<string, number> | undefined) ?? {};
      return resolveSplitDependencies(readFileSync(required(v.file, '--file'), 'utf8'), created);
    }
    case 'queue-split-deps':
      return splitDependencies(required(v.raw, '--raw')).join('\n');
    case 'queue-release':
      return JSON.stringify(release(queueState(required(v.raw, '--raw')), limit(v)));
    case 'find-plan':
      return marked('plan', v);
    case 'find-implementation':
      return marked('implementation', v);
    case 'branch':
      return branchName(Number(required(v.issue, '--issue')), v.title ?? '');
    case 'tools':
      return p[0] === 'implement' ? implementerTools(config(v.config)) : READ_ONLY_TOOLS;
    case 'denied-tools':
      return DENIED_FOR_READERS;
    case 'model':
      return modelFor(p[0], config(v.config));
    case 'effort':
      return effortFor(p[0], config(v.config));
    case 'read-dirs': {
      // Katalogi spoza repo (read_dirs) jako ścieżki bezwzględne, po jednej w linii; ~ to katalog domowy runnera.
      const home = required(v.dir, '--dir');
      if (!/^\/[A-Za-z0-9._\/-]+$/.test(home)) throw new UsageError(`read-dirs: nieprawidłowy katalog domowy: ${home}`);
      return config(v.config).read_dirs.filter((d) => READ_DIR.test(d)).map((d) => `${home}${d.slice(1)}`).join('\n');
    }
    case 'advisor':
      return advisorFor(p[0], config(v.config));
    case 'check-paths':
      return checkPaths(config(v.config));
    case 'screenshots': {
      // Bez komendy w factory.yml nic się nie dzieje; czerwona komenda nie przerywa joba.
      const cfg = config(v.config);
      const command = cfg.evidence?.screenshots;
      if (!command) return JSON.stringify({ configured: false });
      // --setup: zrzuty gałęzi bazowej w osobnym katalogu roboczym, który najpierw potrzebuje komendy setup.
      const result = runScreenshots(command, required(v.out, '--out'), process.cwd(), { setup: v.setup ? cfg.commands.setup : undefined });
      return JSON.stringify({ configured: true, ok: result.ok, shots: result.shots.length, rejected: result.rejected.length });
    }
    case 'gallery': {
      // Pliki z artefaktów sprawdza od nowa (i usuwa odrzucone), a do --publish trafiają tylko obrazy galerii.
      const dir = required(v.dir, '--dir');
      const base = required(v.url, '--url').replace(/\/+$/, '');
      const compared = compareScreenshots(dir, v.before);
      const files = writeGallery(compared, dir, required(v.publish, '--publish'));
      const comment = galleryComment(compared, files, {
        url: (file) => `${base}/${encodeURIComponent(file)}`,
        sha: required(v.sha, '--sha'),
        runUrl: v['run-url'],
        round: Number(v.round),
      });
      writeFileSync(required(v.out, '--out'), comment);
      return `Galeria: ${comment.length} znaków`;
    }
    case 'screenshots-summary': {
      // Dla wszystkich recenzentów: które zrzuty zmieniły się względem gałęzi bazowej (bez usuwania plików).
      writeFileSync(required(v.out, '--out'), `${visualSummary(required(v.dir, '--dir'), v.before)}\n`);
      return 'Porównanie zrzutów zapisane.';
    }
    case 'screenshots-unchanged': {
      const work = v.work!;
      const verdict = unchangedVerdict(join(work, 'screenshots'), join(work, 'screenshots-base'), required(v.name, '--name'));
      if (!verdict) throw new UsageError('wygląd się zmienił albo porównania z gałęzią główną nie ma: ocenia recenzent');
      return JSON.stringify(verdict);
    }
    case 'architecture-due':
      // Przegląd po każdych quality.architecture_every_prs scalonych PR fabryki; --force: uruchomienie ręczne.
      return String(v.force || isDue(Number(required(v.runs, '--runs')), config(v.config).quality.architecture_every_prs));
    case 'architecture-issues': {
      // Wyjście agenta → notatki do założenia (JSON Lines: title, body, label): refaktory i propozycje instrukcji,
      // bez otwartych i najwyżej tyle, ile pozwalają limity z quality.
      const output = json(required(v.file, '--file')) as ArchitectureOutput;
      const open = (optionalJson(required(v.raw, '--raw')) as { title: string }[] | undefined) ?? [];
      const cfg = config(v.config);
      const q = cfg.quality;
      const notes = newNotes(
        output,
        open.map((i) => i.title),
        { refactors: q.architecture_max_issues, conventions: q.conventions_max_issues },
        cfg.guidelines.filter((g) => !g.factory).map((g) => g.path),
      );
      return notes.map((n) => JSON.stringify(n)).join('\n');
    }
    case 'conventions-signals': {
      // Sygnały dla przeglądu instrukcji z ostatnich scalonych PR fabryki (--raw: PR z komentarzami PR i issue).
      const cfg = config(v.config);
      const pulls = (optionalJson(required(v.raw, '--raw')) as RawPull[] | undefined) ?? [];
      const claudeLines = existsSync('CLAUDE.md') ? readFileSync('CLAUDE.md', 'utf8').split('\n').length : 0;
      // Wytyczne z presetów zmienia fabryka, nie projekt, więc przegląd instrukcji ich nie proponuje.
      const guidelines = cfg.guidelines.filter((g) => !g.factory).map((g) => ({ path: g.path, exists: existsSync(g.path), about: g.about, paths: g.paths }));
      writeFileSync(required(v.out, '--out'), conventionSignals(pulls, { claudeLines, guidelines }));
      return '';
    }
    case 'hot-files': {
      // Gorące pliki kolejki z ostatnich scalonych PR fabryki (--raw: PR z plikami, datami i komentarzami PR i issue).
      // Liczba linii z repo w katalogu roboczym; pliku, którego już nie ma, nie pokazujemy.
      const pulls = (optionalJson(required(v.raw, '--raw')) as RecentPull[] | undefined) ?? [];
      const lines = (file: string) => {
        if (file.startsWith('/') || file.split('/').includes('..') || !existsSync(file) || !statSync(file).isFile()) return undefined;
        const text = readFileSync(file, 'utf8');
        return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
      };
      writeFileSync(required(v.out, '--out'), hotFilesReport(hotFiles(pulls, lines), pulls.length, v.limit ? Number(v.limit) : undefined));
      return '';
    }
    case 'architecture-comment': {
      // Komentarz przeglądu w issue „Przegląd architektury”, z kosztem dla dziennika.
      const output = optionalJson(required(v.file, '--file')) as ArchitectureOutput | undefined;
      const created = (optionalJson(required(v.raw, '--raw')) as { number: number; title: string; label?: string }[] | undefined) ?? [];
      const summary = output?.summary ?? 'Przegląd nie dał wyniku: agent nie zwrócił poprawnego JSON albo nie wystartował.';
      return runComment({ merged: Number(required(v.runs, '--runs')), summary, created, usage: usageFile(v.usage) });
    }
    case 'architecture-tracking':
      return JSON.stringify({ title: TRACKING_TITLE, body: TRACKING_BODY });
    case 'duplicates': {
      // Z --base: tylko powtórzenia wprowadzone przez PR (dla recenzentów). Bez: całe repo (dla przeglądu architektury).
      const cfg = config(v.config);
      const q = cfg.quality;
      const files = sourceFiles(cfg);
      let groups = [...duplicateBlocks(files, q.duplicate_lines), ...repeatedClasses(files, q.repeated_classes)];
      if (v.base) groups = introducedBy(groups, addedLines(git(['diff', '--unified=0', '--no-color', '--no-renames', v.base, 'HEAD'])));
      const scope = v.base ? 'pr' : 'repo';
      const limit = v.limit ? Number(v.limit) : undefined;
      writeFileSync(required(v.out, '--out'), duplicatesReport(groups, { minLines: q.duplicate_lines, minClasses: q.repeated_classes, scope, limit }));
      return `Powtórzenia (${scope}): ${groups.length}`;
    }
    case 'ci': {
      const result = runCommands(config(v.config).commands, process.cwd(), v.skip!.split(',').filter(Boolean));
      writeFileSync(required(v.out, '--out'), JSON.stringify(result, null, 2));
      return `CI: ${result.status}`;
    }
    default:
      throw new UsageError(`nieznana podkomenda: ${command ?? '(brak)'}`);
  }
}

/** Pliki kodu projektu do wykrywania powtórzeń: bez testów, plików generowanych, lockfile'ów i wyjątków z quality.ignore. */
function sourceFiles(cfg: FactoryConfig): SourceFile[] {
  const skip = [...cfg.files.tests, ...cfg.files.generated, ...cfg.files.lockfiles, ...cfg.quality.ignore.map((i) => i.path)];
  return git(['ls-files', '-z'])
    .split('\0')
    .filter((path) => path && matchesAny(path, cfg.files.source) && !matchesAny(path, skip))
    .flatMap((path) => {
      const stat = statSync(path, { throwIfNoEntry: false });
      return stat?.isFile() && stat.size <= 512 * 1024 ? [{ path, text: readFileSync(path, 'utf8') }] : [];
    });
}

function git(args: string[]): string {
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new UsageError(`git ${args.join(' ')}: ${run.stderr.trim()}`);
  return run.stdout;
}

/** Diff dla recenzentów bez lockfile'ów i plików generowanych, a obok ich streszczenie. */
function reviewDiff(v: Values): string {
  const base = required(v.base, '--base');
  const cfg = config(v.config);
  const skip = [...cfg.files.lockfiles, ...cfg.files.generated];
  const changed = git(['diff', '--name-only', '--no-renames', base, 'HEAD']).split('\n').filter(Boolean);
  const skipped = changed.filter((path) => matchesAny(path, skip));
  const out = openSync(required(v.out, '--out'), 'w');
  const diff = spawnSync('git', ['diff', '--no-color', '-M', base, 'HEAD', '--', '.', ...skipped.map((p) => `:(exclude,literal)${p}`)], {
    stdio: ['ignore', out, 'inherit'],
  });
  closeSync(out);
  if (diff.status !== 0) throw new UsageError('git diff dla recenzentów się nie udał');
  const show = (ref: string, path: string) => {
    const run = spawnSync('git', ['show', `${ref}:${path}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    return run.status === 0 ? run.stdout : undefined;
  };
  const parse = (text: string | undefined): unknown => {
    try {
      return text === undefined ? {} : JSON.parse(text);
    } catch {
      return {};
    }
  };
  const files: SkippedFile[] = skipped.map((path) => {
    const [added = '0', deleted = '0'] = git(['diff', '--numstat', '--no-renames', base, 'HEAD', '--', `:(literal)${path}`]).split('\t');
    const file: SkippedFile = { path, added: Number(added) || 0, deleted: Number(deleted) || 0 };
    if (path === 'package-lock.json' || path.endsWith('/package-lock.json')) {
      file.lock = packageLockChanges(parse(show(base, path)), parse(show('HEAD', path)));
    }
    return file;
  });
  writeFileSync(required(v.summary, '--summary'), skippedSummary(files));
  return `diff dla recenzentów: pominięte pliki: ${skipped.length}`;
}

function limit(v: Values): number {
  const value = Number(required(v.limit, '--limit'));
  if (!Number.isInteger(value) || value < 1) throw new UsageError(`--limit: oczekiwano liczby całkowitej ≥ 1, jest: ${v.limit}`);
  return value;
}

function modelFor(stage: string | undefined, cfg: FactoryConfig): string {
  if (stage === 'planner' || stage === 'implementer' || stage === 'risk_assessor' || stage === 'architect') return cfg.models[stage];
  throw new UsageError('model: planner, implementer, risk_assessor albo architect');
}

/** Wysiłek etapu do flagi --effort; pusty, gdy projekt go nie ustawia (model działa na swoim domyślnym). */
function effortFor(stage: string | undefined, cfg: FactoryConfig): string {
  if (stage === 'planner' || stage === 'implementer' || stage === 'risk_assessor' || stage === 'architect') return cfg.effort?.[stage] ?? '';
  throw new UsageError('effort: planner, implementer, risk_assessor albo architect');
}

/** Model doradcy do flagi --advisor; pusty, gdy projekt go nie włącza. */
function advisorFor(stage: string | undefined, cfg: FactoryConfig): string {
  if (stage === 'planner' || stage === 'implementer') return cfg.advisor?.[stage] ?? '';
  throw new UsageError('advisor: planner albo implementer');
}

function checkPaths(cfg: FactoryConfig): string {
  const paths = readFileSync(0, 'utf8').split('\n').map((p) => p.trim()).filter(Boolean);
  const problems = pathProblems(paths, cfg);
  if (problems.length > 0) throw new UsageError(`Zmiana odrzucona:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  return `ok: ${paths.length} plików`;
}

try {
  const [command, ...rest] = process.argv.slice(2);
  console.log(run(command, rest));
} catch (error) {
  console.error(error instanceof UsageError ? error.message : error);
  process.exit(1);
}
