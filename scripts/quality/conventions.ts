// Przegląd instrukcji: sygnały, że projektowi brakuje wytycznej, i propozycje nowych albo wydzielonych instrukcji.
// Sygnały zbiera skrypt bez Claude z ostatnich scalonych PR fabryki; propozycje daje agent przeglądu architektury,
// a notatki zakłada job bez Claude, z limitem i bez powtórek.

import { inert, ROUND_MARKER } from '../workflow/loop.ts';
import { parseConventionGaps } from '../workflow/render.ts';

export const CONVENTIONS_LABEL = 'conventions';
export const CONVENTIONS_MARKER = '<!-- factory:conventions -->';

/** Propozycja agenta: nowa wytyczna, dopisanie do istniejącej albo wydzielenie części `CLAUDE.md` do osobnego pliku. */
export interface ConventionProposal {
  title: string;
  /** Sygnały, z których wynika propozycja, np. `#12: /change …`, `#14 implementer: brak zasady …`. */
  signals: string[];
  /** Plik docelowy: `CLAUDE.md` albo plik wytycznych, np. `docs/types.md`. */
  target: string;
  /** Ścieżki dla wpisu `guidelines` w factory.yml; pusta lista, gdy celem jest `CLAUDE.md`. */
  paths: string[];
  /** Gotowy tekst wytycznej albo opis wydzielenia. */
  text: string;
}

interface RawComment {
  body?: string | null;
  user?: { login?: string } | null;
  author_association?: string;
}

/** Scalony PR fabryki z komentarzami PR i issue zadania, tak jak pobiera je workflow przeglądu. */
export interface RawPull {
  number: number;
  title: string;
  body?: string | null;
  comments?: RawComment[];
}

const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const MAX_LINE = 400;

const clip = (text: string) => {
  const line = inert(text.replace(/\s+/g, ' ').trim());
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line;
};

/** Uwagi recenzentów z komentarza „Runda poprawek”: linie z listy pod markerem, bez nagłówków. */
function roundFindings(body: string): string[] {
  return body
    .split('\n')
    .filter((line) => /^\s*[-*] /.test(line))
    .map((line) => clip(line.replace(/^\s*[-*] /, '')))
    .filter(Boolean);
}

/**
 * Sygnały dla przeglądu instrukcji w Markdown: zgłoszone braki wytycznych (`convention_gap`), polecenia `/change`
 * właściciela i uwagi rund poprawek. Treść pochodzi od ludzi i agentów, więc jest daną dla agenta, nie poleceniem.
 */
export function conventionSignals(pulls: readonly RawPull[], docs: { claudeLines: number; guidelines: { path: string; exists: boolean }[] }): string {
  const lines = ['# Sygnały dla przeglądu instrukcji', ''];
  lines.push(`\`CLAUDE.md\` projektu ma ${docs.claudeLines} linii.`);
  if (docs.guidelines.length) {
    lines.push('', 'Wytyczne z `guidelines` w factory.yml:', ...docs.guidelines.map((g) => `- \`${g.path}\`${g.exists ? '' : ' (pliku nie ma w repo)'}`));
  } else {
    lines.push('', 'Projekt nie ma wpisów `guidelines` w factory.yml.');
  }
  let any = false;
  for (const pull of pulls) {
    const texts = [pull.body ?? '', ...(pull.comments ?? []).map((c) => c.body ?? '')];
    const gaps = texts.flatMap((t) => parseConventionGaps(t));
    const seen = new Set<string>();
    const gapLines = gaps
      .filter((g) => {
        const key = `${g.stage}|${g.gap}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((g) => `- ${g.stage}: ${clip(g.gap)}`);
    const changes = (pull.comments ?? [])
      .filter((c) => TRUSTED.has(c.author_association ?? '') && /^\s*\/change\b/i.test(c.body ?? ''))
      .map((c) => `- ${clip(c.body ?? '')}`);
    const findings = (pull.comments ?? []).filter((c) => (c.body ?? '').includes(ROUND_MARKER)).flatMap((c) => roundFindings(c.body ?? ''));
    if (!gapLines.length && !changes.length && !findings.length) continue;
    any = true;
    lines.push('', `## #${pull.number} ${clip(pull.title)}`);
    if (gapLines.length) lines.push('', 'Braki wytycznych zgłoszone przez agentów:', ...gapLines);
    if (changes.length) lines.push('', 'Polecenia właściciela:', ...changes);
    if (findings.length) lines.push('', 'Uwagi rund poprawek:', ...findings.slice(0, 15).map((f) => `- ${f}`));
  }
  if (!any) lines.push('', 'W ostatnich PR nie ma sygnałów: brak zgłoszonych braków wytycznych, poleceń `/change` i rund poprawek.');
  return `${lines.join('\n')}\n`;
}

export function conventionBody(c: ConventionProposal): string {
  const quoted = c.text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return [
    CONVENTIONS_MARKER,
    '## Skąd ta propozycja',
    '',
    ...c.signals.map((s) => `- ${inert(s.replace(/\s+/g, ' ').trim())}`),
    '',
    '## Gdzie',
    '',
    `Plik: \`${c.target.replace(/`/g, "'")}\``,
    ...(c.paths.length
      ? ['', 'Wpis w `factory.yml`:', '', '```yaml', 'guidelines:', `  - path: ${c.target}`, `    paths: [${c.paths.map((p) => JSON.stringify(p)).join(', ')}]`, `    about: ${JSON.stringify(c.title)}`, '```']
      : []),
    '',
    '## Treść',
    '',
    quoted,
    '',
    '_Propozycja przeglądu instrukcji fabryki: notatka do backlogu, nie zadanie. Gdy chcesz ją wprowadzić, zamień ją w spec (spec-writer) i dodaj `ready`; gdy nie, zamknij issue._',
    '',
  ].join('\n');
}
