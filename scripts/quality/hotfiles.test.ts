import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { queueWaitBlock } from '../workflow/render.ts';
import { hotFiles, hotFilesReport } from './hotfiles.ts';
import type { RecentPull } from './hotfiles.ts';

const BOT = { login: 'github-actions[bot]' };
const plan = (at: string, wait?: { blocked_by: number[]; files: string[] }) => ({
  body: `<!-- factory:plan -->\nplan${wait ? `\n${queueWaitBlock({ ...wait, at })}` : ''}`,
  created_at: at,
  user: BOT,
});
const sizes: Record<string, number> = { 'e2e/data.json': 520, 'src/Card.tsx': 218, 'src/a.ts': 40, 'src/b.ts': 30, 'src/c.ts': 20 };
const lines = (file: string) => sizes[file];

// #1 i #2 szły naraz na e2e/data.json, a #2 czekało na #1 2 h; #3 przyszło później i dotknęło tylko Card.tsx.
const pulls: RecentPull[] = [
  { number: 1, created_at: '2026-12-10T09:00:00Z', merged_at: '2026-12-10T12:00:00Z', files: ['e2e/data.json', 'src/a.ts'], comments: [plan('2026-12-10T08:00:00Z')] },
  {
    number: 2,
    created_at: '2026-12-10T13:00:00Z',
    merged_at: '2026-12-10T15:00:00Z',
    files: ['e2e/data.json', 'src/Card.tsx', 'src/b.ts', 'src/gone.ts'],
    comments: [plan('2026-12-10T10:00:00Z', { blocked_by: [1], files: ['e2e/data.json'] }), plan('2026-12-10T12:00:00Z')],
  },
  { number: 3, created_at: '2026-12-11T09:00:00Z', merged_at: '2026-12-11T10:00:00Z', files: ['src/Card.tsx', 'src/c.ts'], comments: [] },
  { number: 4, created_at: '2026-12-12T09:00:00Z', merged_at: '2026-12-12T10:00:00Z', files: ['src/Card.tsx'], comments: [] },
];

describe('gorące pliki kolejki', () => {
  it('na górze plik, na który czekano, potem zadania naraz i liczba zmian; pomija pojedyncze zmiany i usunięte pliki', () => {
    const hot = hotFiles(pulls, lines);
    assert.deepEqual(
      hot.map((f) => [f.file, f.lines, f.prs, f.overlaps, f.waits, f.hours]),
      [
        ['e2e/data.json', 520, [1, 2], 1, 1, 2],
        ['src/Card.tsx', 218, [2, 3, 4], 0, 0, 0],
      ],
    );
  });

  it('liczy wstecz zadania naraz bez bloku oczekiwania, z czasu od pierwszego planu do merge\'u', () => {
    const old = pulls.map((p) => ({ ...p, comments: (p.comments ?? []).map((c) => ({ ...c, body: '<!-- factory:plan -->\nplan' })) }));
    const data = hotFiles(old, lines).find((f) => f.file === 'e2e/data.json');
    assert.deepEqual([data?.overlaps, data?.waits], [1, 0]);
  });

  it('ignoruje plany spoza konta taśmy', () => {
    const forged = pulls.map((p) => ({ ...p, comments: (p.comments ?? []).map((c) => ({ ...c, user: { login: 'someone' } })) }));
    assert.equal(hotFiles(forged, lines).find((f) => f.file === 'e2e/data.json')?.waits ?? 0, 0);
  });

  it('raport podaje liczby dla agenta, a bez gorących plików mówi to wprost', () => {
    const report = hotFilesReport(hotFiles(pulls, lines), pulls.length);
    assert.match(report, /ostatnich 4 scalonych PR/);
    assert.match(report, /- `e2e\/data.json`: 520 linii · zmieniało go 2 PR \(#1, #2\) · równolegle: 1 · oczekiwania w kolejce: 1, razem 2,0 h/);
    assert.match(report, /- `src\/Card.tsx`: 218 linii · zmieniało go 3 PR \(#2, #3, #4\)\n/);
    assert.match(hotFilesReport([], 0), /Brak: żaden plik nie zatrzymywał kolejki\./);
  });

  it('komenda hot-files czyta rozmiary z repo i nie wychodzi poza nie', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-hot-'));
    try {
      mkdirSync(join(dir, 'src'));
      writeFileSync(join(dir, 'src', 'Card.tsx'), 'a\nb\nc\n');
      const raw = join(dir, 'pulls.json');
      const many = [1, 2, 3].map((number) => ({ number, files: ['src/Card.tsx', '../outside.txt', 'src/missing.ts'] }));
      writeFileSync(raw, JSON.stringify(many));
      const cli = join(import.meta.dirname, '..', 'workflow', 'cli.ts');
      const result = spawnSync(process.execPath, [cli, 'hot-files', '--raw', raw, '--out', join(dir, 'hot.md')], { cwd: dir, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      const report = readFileSync(join(dir, 'hot.md'), 'utf8');
      assert.match(report, /`src\/Card.tsx`: 3 linii/);
      assert.doesNotMatch(report, /outside|missing/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
