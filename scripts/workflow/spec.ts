// Odczyt specu z treści issue: kryteria akceptacji, ryzyko produktowe i zależności od innych zadań.
// Format pochodzi z szablonu specu (skill spec-writer): sekcje „## Kryteria akceptacji”, „## Ryzyko produktowe: …”
// i opcjonalna „## Zależy od: #N, #M”.

/** Sekcje specu w kolejności z szablonu. Spec-writer je pisze, planer i recenzenci czytają. */
export const SPEC_SECTIONS = [
  'Cel',
  'Scenariusz',
  'Kryteria akceptacji',
  'Poza zakresem',
  'Założenia',
  'Ryzyko produktowe',
  'Projekt',
] as const;

/** Sekcje, które spec ma tylko wtedy, gdy są potrzebne. Stoją po sekcjach obowiązkowych. */
export const SPEC_OPTIONAL_SECTIONS = ['Zależy od'] as const;

export interface IssueSpec {
  acceptance: string[];
  productRisk?: 'low' | 'high';
}

const HEADING = /^#{1,3}\s+/;
const ACCEPTANCE = /^#{1,3}\s+Kryteria akceptacji/i;
const ITEM = /^\s*[-*]\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/;
const RISK = /^#{0,3}\s*Ryzyko produktowe\s*:\s*(niskie|wysokie)\s*$/im;
const DEPENDS = /^#{1,3}\s*Zależy od\s*:(.*)$/im;

/** Zadania, które muszą być scalone, zanim to dostanie plan: numery issue z „## Zależy od: #3, #5”, bez powtórzeń i siebie. */
export function parseDependencies(body: string, self?: number): number[] {
  const line = DEPENDS.exec(body)?.[1] ?? '';
  const numbers = [...line.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((n) => n !== self);
  return [...new Set(numbers)].sort((a, b) => a - b);
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Spec podzadania z podziału: planer nie zna jeszcze numerów rodzeństwa, więc w „Zależy od” pisze jego tytuły.
 * Workflow zakłada podzadania po kolei i tu podmienia znane tytuły (`created`: tytuł → numer) na `#N`, od
 * najdłuższego, bo tytuł może zawierać przecinek albo „i”. Numery i nieznane wpisy zostają.
 * Lekcja z aplikacji: dwa podziały zostawiły zależności tytułami, których kolejka nie czyta.
 */
export function resolveSplitDependencies(body: string, created: Record<string, number>): string {
  const titles = Object.entries(created)
    .filter(([title]) => title.trim())
    .sort(([a], [b]) => b.length - a.length);
  return body.replace(DEPENDS, (line: string, rest: string) => {
    let deps = rest;
    for (const [title, n] of titles) {
      const pattern = new RegExp(`[„"\`*]*${escapeRegExp(title.trim()).replace(/\s+/g, '\\s+')}[”"\`*]*`, 'gi');
      deps = deps.replace(pattern, `#${n}`);
    }
    return line.slice(0, line.length - rest.length) + deps;
  });
}

export function parseSpec(body: string): IssueSpec {
  const acceptance: string[] = [];
  let inside = false;
  for (const line of body.split(/\r?\n/)) {
    if (ACCEPTANCE.test(line)) {
      inside = true;
      continue;
    }
    if (inside && HEADING.test(line)) break;
    const item = inside ? ITEM.exec(line) : null;
    if (item) acceptance.push(item[1]!);
  }
  const risk = RISK.exec(body)?.[1]?.toLowerCase();
  const spec: IssueSpec = { acceptance };
  if (risk) spec.productRisk = risk === 'wysokie' ? 'high' : 'low';
  return spec;
}

/** Kryterium do porównania: bez formatowania Markdown (`kod`, **pogrubienie**), różnic w odstępach i wielkości liter. */
export function normalizeCriterion(text: string): string {
  return text.replace(/`|\*\*/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Kryterium bez końcowego dopisku w nawiasie, np. „(test)”. Agenci często go dopisują albo przy przepisywaniu pomijają. */
export function looseCriterion(text: string): string {
  return normalizeCriterion(text.replace(/\s*\([^()]*\)\s*$/, ''));
}

function words(text: string): Set<string> {
  return new Set((normalizeCriterion(text).match(/\d+(?:[.,]\d+)*|[\p{L}\p{N}]+/gu) ?? []).map((w) => w.replace(',', '.')));
}

/** Parafraza tego samego kryterium: te same liczby (wymiary, progi, kolory) i co najmniej połowa wspólnych słów. */
export function sameCriterion(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  const numbers = (set: Set<string>) => [...set].filter((w) => /\d/.test(w)).sort().join(' ');
  if (x.size === 0 || y.size === 0 || numbers(x) !== numbers(y)) return false;
  const common = [...x].filter((w) => y.has(w)).length;
  return (2 * common) / (x.size + y.size) >= 0.5;
}
