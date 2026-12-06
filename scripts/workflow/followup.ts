// Uwagi recenzentów, które zostały w PR po pętli poprawek. Medium i poważniejsze pętla odsyła do implementera,
// więc zostają zwykle low, a medium i wyżej tylko po ostatniej rundzie. Raport oceny pokazuje je właścicielowi
// i niesie w ukrytym bloku. Po merge'u skrypt zakłada z uwag medium i poważniejszych osobną notatkę `idea` + `follow-up`,
// a drobiazgi (low) dopisuje komentarzem do jednej zbiorczej notatki projektu, którą sesja backlogu domyślnie pomija.
// Lekcja z aplikacji: w dwa dni powstało pięć osobnych notatek, prawie same drobiazgi w testach.
// Nowe elementy wyglądu spoza Design Systemu idą do osobnej notatki `design-system`: Design System zmienia tylko właściciel
// w Claude Design, więc notatka nie trafia na taśmę, tylko na listę sesji z Design Systemem.
// Bez Claude: treść to uwagi z werdyktów recenzentów, więc trafia do komentarzy bez znaczników taśmy.

import type { Finding, Review } from '../risk/types.ts';
import { codeBlock, inert, SEVERITY } from './loop.ts';

export const FOLLOW_UP_LABEL = 'follow-up';
export const DESIGN_SYSTEM_LABEL = 'design-system';
/** Znacznik zbiorczej notatki z drobnymi uwagami; jedna otwarta na projekt. */
export const MINOR_MARKER = '<!-- factory:follow-up-minor -->';
const MAJOR: readonly Finding['severity'][] = ['critical', 'high', 'medium'];
const BLOCK = /<!-- factory:follow-up (\[.*?\]) -->/s;

export interface FollowUp extends Finding {
  perspective: string;
  /** `design-system`: element wyglądu do dodania w Design Systemie, nie uwaga do poprawy. */
  kind?: 'design-system';
}

/** Notatka po PR ma jeden znacznik z numerem PR, żeby ponowne uruchomienie nie zakładało jej drugi raz. */
export const noteMarker = (pr: number) => `<!-- factory:follow-up-note ${pr} -->`;
/** Znacznik notatki `design-system` po PR. */
export const designMarker = (pr: number) => `<!-- factory:design-system-note ${pr} -->`;

/**
 * Wszystkie uwagi z werdyktów, od najpoważniejszej, i luki zakresu: elementy wzorca albo specu, których PR nie robi,
 * a które nie mają zadania. Luka ma wagę `medium`, żeby po merge'u trafiła do osobnej notatki, a nie do zbiorczej,
 * którą sesja backlogu pomija; nie jest uwagą do poprawy, więc nie odsyła PR do implementera ani nie zmienia poziomu.
 * Lekcja z aplikacji: implementer uznał wiersze karty z makiety za poza zakresem, a żadne zadanie ich nie obejmowało.
 */
export function remainingFindings(reviews: readonly Review[]): FollowUp[] {
  const gaps = unique(reviews, (review) => review.scope_gaps).map(
    ([perspective, gap]): FollowUp => ({ perspective, severity: 'medium', issue: `${SCOPE_GAP_PREFIX}${gap}` }),
  );
  const design = unique(reviews, (review) => review.design_system).map(
    ([perspective, element]): FollowUp => ({ perspective, severity: 'medium', issue: element, kind: 'design-system' }),
  );
  return [...reviews.flatMap((review) => review.findings.map((finding) => ({ perspective: review.perspective, ...finding }))), ...gaps, ...design]
    .sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity));
}

/** Pozycje list z werdyktów jako [perspektywa, tekst], bez pustych i bez powtórzeń między recenzentami. */
function unique(reviews: readonly Review[], list: (review: Review) => readonly string[] | undefined): [string, string][] {
  const seen = new Set<string>();
  return reviews.flatMap((review) =>
    (list(review) ?? [])
      .map((text) => oneLine(text))
      .filter((text) => text && !seen.has(text.toLowerCase()) && seen.add(text.toLowerCase()))
      .map((text): [string, string] => [review.perspective, text]),
  );
}

const isDesign = (f: FollowUp) => f.kind === 'design-system';

/** Początek treści luki zakresu w notatce: odróżnia ją od uwagi do poprawy. */
export const SCOPE_GAP_PREFIX = 'Bez zadania (poza zakresem tego PR): ';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

function where(f: Finding): string {
  if (!f.file) return '';
  return ` (\`${inert(f.file).replace(/`/g, "'")}${f.line ? `:${f.line}` : ''}\`)`;
}

/**
 * Ukryty blok z uwagami w raporcie oceny. `<` i `>` są zakodowane, więc tekst recenzenta nie zamknie komentarza HTML
 * ani nie wstawi znacznika taśmy, a JSON dalej jest poprawny.
 */
export function followUpBlock(items: readonly FollowUp[]): string {
  const data = items.map(({ perspective, severity, issue, file, line, evidence, kind }) => ({ perspective, severity, issue, file, line, evidence, kind }));
  return `<!-- factory:follow-up ${JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')} -->`;
}

/** Sekcja raportu oceny: uwagi, które zostały w PR, i zapowiedź notatki po merge'u. */
export function followUpSection(items: readonly FollowUp[]): string[] {
  if (items.length === 0) return [];
  return [
    `**Uwagi recenzentów, które zostały (${items.length}):**`,
    ...items.map((f) => `- ${isDesign(f) ? 'Design System' : f.severity} · ${f.perspective}: ${inert(oneLine(f.issue))}${where(f)}`),
    '',
    "Po merge'u fabryka zapisze uwagi medium i poważniejsze jako osobną notatkę `idea` + `follow-up`, a drobiazgi dopisze do zbiorczej notatki „Drobne uwagi recenzentów”.",
    ...(items.some(isDesign) ? ['Nowe elementy wyglądu spoza Design Systemu trafią do notatki `design-system` na sesję z Design Systemem.'] : []),
    followUpBlock(items),
  ];
}

const isFollowUp = (x: unknown): x is FollowUp => {
  const f = x as Partial<FollowUp> | null;
  return (
    typeof f?.perspective === 'string' &&
    typeof f.issue === 'string' &&
    (SEVERITY as readonly string[]).includes(String(f.severity)) &&
    (f.file === undefined || typeof f.file === 'string') &&
    (f.line === undefined || typeof f.line === 'number') &&
    (f.evidence === undefined || typeof f.evidence === 'string') &&
    (f.kind === undefined || f.kind === 'design-system')
  );
};

/** Uwagi z ukrytego bloku raportu; zły albo brakujący blok to brak uwag. */
export function parseFollowUps(body: string): FollowUp[] {
  const match = BLOCK.exec(body);
  if (!match) return [];
  try {
    const data: unknown = JSON.parse(match[1]!);
    return Array.isArray(data) ? data.filter(isFollowUp) : [];
  } catch {
    return [];
  }
}

/** Notatka po merge'u: jedno issue na PR, z uwagami i cytatami, do sesji backlogu w spec-writerze. */
export function followUpNote(input: { pr: number; title?: string; items: readonly FollowUp[] }): { title: string; body: string } {
  const suffix = input.title ? `: ${oneLine(input.title).slice(0, 80)}` : '';
  const body = [
    noteMarker(input.pr),
    `Uwagi recenzentów, które zostały w PR #${input.pr} w chwili merge'u. Fabryka zebrała je po scaleniu.`,
    '',
    ...input.items.flatMap((f) => [
      `### ${f.severity} · ${f.perspective}`,
      '',
      `${inert(oneLine(f.issue))}${where(f)}`,
      ...(f.evidence ? ['', ...codeBlock(f.evidence)] : []),
      '',
    ]),
    '_Notatka do backlogu, nie zadanie. Gdy chcesz coś z niej zrobić, zamień ją w spec (spec-writer) i dodaj `ready`; gdy nie, zamknij issue._',
    '',
  ].join('\n');
  return { title: `Uwagi recenzentów po PR #${input.pr}${suffix}`, body };
}

/** Komentarz do zbiorczej notatki: drobne uwagi jednego PR, bez cytatów (są w raporcie oceny PR). */
export function minorComment(input: { pr: number; title?: string; items: readonly FollowUp[] }): string {
  const title = input.title ? `: ${oneLine(input.title).slice(0, 80)}` : '';
  return [
    noteMarker(input.pr),
    `### PR #${input.pr}${title}`,
    '',
    ...input.items.map((f) => `- **${f.perspective}:** ${inert(oneLine(f.issue))}${where(f)}`),
    '',
  ].join('\n');
}

/** Zbiorcza notatka z drobnymi uwagami: zakłada ją pierwszy PR z drobiazgami, kolejne dopisują komentarze. */
export function minorNote(): { title: string; body: string } {
  return {
    title: 'Drobne uwagi recenzentów',
    body: [
      MINOR_MARKER,
      'Drobne uwagi recenzentów (waga `low`) ze scalonych PR fabryki. Każdy PR dopisuje tu komentarz zamiast osobnej notatki.',
      '',
      '_Sesja backlogu domyślnie pomija tę notatkę. Gdy chcesz coś z niej zrobić, wskaż ją albo konkretne uwagi w sesji backlogu; gdy nie, zamknij issue. Kolejne drobiazgi otworzą nową notatkę._',
      '',
    ].join('\n'),
  };
}

/** Notatka `design-system` po merge'u: nowe elementy wyglądu, które trzeba dodać w Design Systemie albo potwierdzić, że już tam są. */
export function designNote(input: { pr: number; title?: string; items: readonly FollowUp[] }): { title: string; body: string } {
  const suffix = input.title ? `: ${oneLine(input.title).slice(0, 80)}` : '';
  const body = [
    designMarker(input.pr),
    `Nowe elementy wyglądu z PR #${input.pr}, których recenzent nie znalazł w motywie ani w makietach na gałęzi głównej. Fabryka zebrała je po scaleniu.`,
    '',
    ...input.items.map((f) => `- [ ] ${inert(oneLine(f.issue))}${where(f)} _(${f.perspective})_`),
    '',
    "_Do sesji z Design Systemem, nie na taśmę. Dodaj elementy w Claude Design (albo potwierdź, że już tam są), potem zgraj motyw i makiety z systemem zadaniem taśmy i zamknij notatkę z linkiem do niego._",
    '',
  ].join('\n');
  return { title: `Do Design Systemu po PR #${input.pr}${suffix}`, body };
}

export interface FollowUpPlan {
  /** Osobna notatka z uwagami medium i poważniejszymi. */
  note?: { title: string; body: string };
  /** Notatka `design-system` z nowymi elementami wyglądu. */
  design?: { title: string; body: string };
  /** Drobiazgi do zbiorczej notatki: komentarz oraz tytuł i treść notatki, gdy żadna nie jest otwarta. */
  minor?: { comment: string; title: string; body: string };
}

/**
 * Co zrobić z uwagami po merge'u. existing: treść issue z etykietą follow-up albo design-system (notatka tego PR już jest),
 * collective: komentarze otwartej zbiorczej notatki (drobiazgi tego PR już są). Ponowny przebieg niczego nie dubluje.
 */
export function followUpPlan(input: {
  pr: number;
  title?: string;
  items: readonly FollowUp[];
  existing: readonly string[];
  collective: readonly string[];
}): FollowUpPlan {
  const marker = noteMarker(input.pr);
  const findings = input.items.filter((f) => !isDesign(f));
  const design = input.items.filter(isDesign);
  const major = findings.filter((f) => MAJOR.includes(f.severity));
  const minor = findings.filter((f) => !MAJOR.includes(f.severity));
  const result: FollowUpPlan = {};
  if (design.length > 0 && !input.existing.some((body) => body.includes(designMarker(input.pr)))) {
    result.design = designNote({ pr: input.pr, title: input.title, items: design });
  }
  if (major.length > 0 && !input.existing.some((body) => body.includes(marker))) {
    result.note = followUpNote({ pr: input.pr, title: input.title, items: major });
  }
  if (minor.length > 0 && !input.collective.some((body) => body.includes(marker))) {
    result.minor = { comment: minorComment({ pr: input.pr, title: input.title, items: minor }), ...minorNote() };
  }
  return result;
}
