// Gorące pliki kolejki dla przeglądu architektury: pliki, przez które zadania taśmy idą po kolei zamiast równolegle.
// Kolejka wpuszcza naraz tylko zadania bez wspólnych plików, więc plik zmieniany przez większość zadań staje się
// wąskim gardłem całej taśmy. Skrypt liczy trzy sygnały z ostatnich scalonych PR fabryki:
//   - oczekiwania: bloki `factory:queue-wait` w komentarzach planu (dokładne, od wersji z tym blokiem);
//   - równoległe zadania: pary PR na tym samym pliku, których czas od pierwszego planu do merge'u się nakłada
//     (liczone wstecz, także dla PR sprzed bloku oczekiwania);
//   - zmiany: ile z ostatnich PR zmieniało plik.
// Agent architektury sam ocenia, czy plik da się podzielić; skrypt tylko wskazuje kandydatów.

import { issueQueueWaits } from '../journal/collect.ts';
import { PLAN_MARKER } from '../workflow/render.ts';

const BOT = 'github-actions[bot]';

/** Scalony PR fabryki z danych przeglądu: pliki, daty i komentarze PR oraz issue zadania. */
export interface RecentPull {
  number: number;
  created_at?: string;
  merged_at?: string;
  files?: string[];
  comments?: { body?: string; created_at?: string; user?: { login?: string } }[];
}

export interface HotFile {
  file: string;
  lines: number;
  /** PR-y z ostatnich, które zmieniały plik. */
  prs: number[];
  /** Pary PR na tym pliku, które trwały w tym samym czasie: jeden z nich czekał albo dostał konflikt. */
  overlaps: number;
  /** Oczekiwania w kolejce na ten plik i ich łączny czas. */
  waits: number;
  hours: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Komentarze planu od konta taśmy: w treści issue zadania, z datą. */
function plans(pull: RecentPull) {
  return (pull.comments ?? []).filter((c) => c.user?.login === BOT && (c.body ?? '').includes(PLAN_MARKER) && typeof c.created_at === 'string');
}

/** Czas zadania w taśmie: od pierwszego planu (albo założenia PR) do merge'u. */
function span(pull: RecentPull): [number, number] | undefined {
  const start = [pull.created_at, ...plans(pull).map((c) => c.created_at)].filter((t): t is string => !!t).sort()[0];
  if (!start || !pull.merged_at) return undefined;
  return [Date.parse(start), Date.parse(pull.merged_at)];
}

/**
 * Gorące pliki z ostatnich scalonych PR, od najbardziej blokującego: czas oczekiwań, potem równoległe zadania,
 * potem liczba zmian. `lines` zwraca liczbę linii pliku w repo albo `undefined`, gdy pliku już nie ma (pomijamy go).
 * Plik wchodzi na listę, gdy na niego czekano, gdy dwa zadania szły na nim w tym samym czasie albo gdy zmieniało go
 * co najmniej `minPrs` PR.
 */
export function hotFiles(pulls: readonly RecentPull[], lines: (file: string) => number | undefined, minPrs = 3): HotFile[] {
  const byFile = new Map<string, { prs: Set<number>; waits: number; hours: number }>();
  const entry = (file: string) => {
    const found = byFile.get(file) ?? { prs: new Set<number>(), waits: 0, hours: 0 };
    byFile.set(file, found);
    return found;
  };
  for (const pull of pulls) {
    for (const file of new Set(pull.files ?? [])) entry(file).prs.add(pull.number);
    const now = pull.merged_at ?? new Date().toISOString();
    for (const wait of issueQueueWaits(pull.number, plans(pull), pull.created_at, now)) {
      for (const file of wait.files) {
        const found = entry(file);
        found.waits += 1;
        found.hours += wait.hours;
      }
    }
  }
  const spans = new Map(pulls.map((p) => [p.number, span(p)]));
  const result: HotFile[] = [];
  for (const [file, data] of byFile) {
    const count = lines(file);
    if (count === undefined) continue;
    const numbers = [...data.prs].sort((a, b) => a - b);
    let overlaps = 0;
    for (let i = 0; i < numbers.length; i++) {
      for (let j = i + 1; j < numbers.length; j++) {
        const a = spans.get(numbers[i]!);
        const b = spans.get(numbers[j]!);
        if (a && b && a[0] < b[1] && b[0] < a[1]) overlaps += 1;
      }
    }
    if (data.waits === 0 && overlaps === 0 && numbers.length < minPrs) continue;
    result.push({ file, lines: count, prs: numbers, overlaps, waits: data.waits, hours: round2(data.hours) });
  }
  return result.sort(
    (a, b) => b.hours - a.hours || b.overlaps - a.overlaps || b.prs.length - a.prs.length || b.lines - a.lines || a.file.localeCompare(b.file),
  );
}

const decimal = (value: number) => value.toFixed(1).replace('.', ',');

/** Raport dla agenta architektury: najwyżej `limit` plików. */
export function hotFilesReport(files: readonly HotFile[], total: number, limit = 15): string {
  const head = [
    '# Gorące pliki kolejki',
    '',
    `Pliki z ostatnich ${total} scalonych PR fabryki, przez które zadania szły po kolei: kolejka nie wpuszcza naraz dwóch zadań na tym samym pliku. „Równolegle” to pary zadań na tym pliku, które trwały w tym samym czasie (od pierwszego planu do merge'u), więc jedno czekało na drugie albo dostało konflikt.`,
    '',
  ];
  if (!files.length) return [...head, 'Brak: żaden plik nie zatrzymywał kolejki.', ''].join('\n');
  return [
    ...head,
    ...files.slice(0, limit).map((f) => {
      const parts = [`${f.lines} linii`, `zmieniało go ${f.prs.length} PR (${f.prs.map((n) => `#${n}`).join(', ')})`];
      if (f.overlaps) parts.push(`równolegle: ${f.overlaps}`);
      if (f.waits) parts.push(`oczekiwania w kolejce: ${f.waits}, razem ${decimal(f.hours)} h`);
      return `- \`${f.file}\`: ${parts.join(' · ')}`;
    }),
    ...(files.length > limit ? [`- …i ${files.length - limit} kolejnych`] : []),
    '',
  ].join('\n');
}
