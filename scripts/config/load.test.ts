import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { loadConfig, presetDir } from './load.ts';
import type { PresetSource } from './load.ts';

const TEMPLATE = readFileSync(new URL('../../templates/factory.yml', import.meta.url), 'utf8');

const MINIMAL = `
project: przyklad
extends: [base]
commands:
  test: npm test
  build: npm run build
`;

function errorsOf(text: string, presets?: PresetSource): string[] {
  const result = loadConfig(text, 'factory.yml', presets);
  assert.equal(result.ok, false, 'konfiguracja powinna zostać odrzucona');
  return result.ok ? [] : result.errors;
}

function assertError(text: string, expected: string): void {
  const errors = errorsOf(text);
  assert.ok(
    errors.some((e) => e.includes(expected)),
    `brak błędu zawierającego:\n  ${expected}\nzgłoszone błędy:\n  ${errors.join('\n  ')}`,
  );
}

describe('poprawny kontrakt', () => {
  it('przykładowy templates/factory.yml przechodzi walidację', () => {
    const result = loadConfig(TEMPLATE, 'templates/factory.yml');
    assert.ok(result.ok, result.ok ? '' : result.errors.join('\n'));
    assert.deepEqual(result.config.extends, ['base', 'typescript', 'web']);
    assert.equal(result.config.wip_limit, 2);
    assert.deepEqual(result.config.zone_tests.shared, ['e2e/**']);
    assert.match(result.config.dependencies.add ?? '', /--ignore-scripts/);
    assert.match(result.config.commands.setup ?? '', /playwright install/, 'setup instaluje przeglądarki do e2e');
  });

  it('minimalny kontrakt dostaje progi z base i puste listy zamiast braków', () => {
    const result = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(result.ok, result.ok ? '' : result.errors.join('\n'));
    const { config } = result;
    assert.equal(config.risk.unassigned, 'Medium');
    assert.deepEqual(config.files.tests, []);
    assert.deepEqual(config.exceptions, []);
    assert.deepEqual(config.reviewers.extra, []);
    assert.deepEqual(config.evidence, {});
  });

  it('dopuszcza własne komendy; pola, których taśma nie używa, odrzuca', () => {
    const result = loadConfig(`${MINIMAL}  scene_check: ./tools/check.sh\n`, 'factory.yml');
    assert.ok(result.ok, result.ok ? '' : result.errors.join('\n'));
    assert.equal(result.config.commands.scene_check, './tools/check.sh');
    for (const field of ['schedules: { po: weekly }', 'human_gates: { playtest: [feel] }']) {
      assert.ok(!loadConfig(`${MINIMAL}${field}\n`, 'factory.yml').ok, field);
    }
  });

  it('każdy preset z presets/ daje się dołączyć', () => {
    const others = presetDir().list().filter((name) => name !== 'base');
    const text = MINIMAL.replace('extends: [base]', `extends: [base, ${others.join(', ')}]`);
    const result = loadConfig(text, 'factory.yml');
    assert.ok(result.ok, result.ok ? '' : result.errors.join('\n'));
  });
});

describe('błędny kontrakt: komunikat wskazuje pole', () => {
  it('zły typ wartości', () => {
    assertError(`${MINIMAL}wip_limit: dużo\n`, 'factory.yml: wip_limit: oczekiwano liczby całkowitej ≥ 1, jest: "dużo"');
  });

  it('literówka w nazwie pola podpowiada poprawną', () => {
    assertError(`${MINIMAL}wip_limt: 3\n`, 'factory.yml: wip_limt: nieznane pole (czy chodziło o „wip_limit”?)');
  });

  it('element listy ma indeks w ścieżce', () => {
    assertError(`${MINIMAL}zones:\n  data: ["db/**", "/abs/**"]\n`, 'factory.yml: zones.data[1]: nieprawidłowy wzorzec "/abs/**"');
  });

  it('nieznana strefa wymienia dostępne', () => {
    assertError(`${MINIMAL}zones:\n  ui: ["src/ui/**"]\n`, 'factory.yml: zones.ui: nieznana strefa „ui”; dostępne: data, security');
    assertError(`${MINIMAL}zone_tests:\n  ui: ["e2e/**"]\n`, 'factory.yml: zone_tests.ui: nieznana strefa „ui”; dostępne: data, security');
  });

  it('wartość spoza listy dozwolonych', () => {
    const text = `${MINIMAL}exceptions:\n  - { path: a.ts, gate: size, max: 900, reason: stary plik }\n`;
    assertError(text, 'factory.yml: exceptions[0].gate: oczekiwano jednej z wartości: file_lines, function_lines');
  });

  it('wyjątek bez powodu', () => {
    const text = `${MINIMAL}exceptions:\n  - { path: a.ts, gate: file_lines, max: 900 }\n`;
    assertError(text, 'factory.yml: exceptions[0].reason: brak wymaganego pola');
  });

  it('brak wymaganej komendy', () => {
    assertError(MINIMAL.replace('  build: npm run build\n', ''), 'factory.yml: commands.build: brak wymaganego pola');
  });

  it('extends musi zaczynać się od base', () => {
    assertError(MINIMAL.replace('[base]', '[typescript]'), 'factory.yml: extends: pierwszym presetem musi być base');
  });

  it('nieznany preset wymienia dostępne', () => {
    assertError(MINIMAL.replace('[base]', '[base, rails]'), 'factory.yml: extends[1]: nieznany preset „rails”; dostępne: base, nuxt, rust, tauri, typescript, web');
  });

  it('projekt nie zmienia progów z base', () => {
    assertError(`${MINIMAL}gates:\n  complexity: 30\n`, 'factory.yml: gates: progi bramek jakości ustala warstwa base');
    assertError(`${MINIMAL}risk:\n  size: { low: { lines: 1000, files: 50 }, split: { lines: 2000, files: 90 } }\n`, 'factory.yml: risk.size: progi rozmiaru ustala warstwa base');
  });

  it('niezacytowany wzorzec z „*” na początku', () => {
    assertError(`${MINIMAL}protected_files: [**/secret]\n`, 'factory.yml: linia 7: wartość zaczynająca się od „*” ujmij w cudzysłów');
  });

  it('błąd składni YAML podaje linię', () => {
    assertError('project: a\nproject: b\n', 'factory.yml: linia 2: błąd składni YAML: Map keys must be unique');
  });

  it('pusty plik i plik, który nie jest mapą', () => {
    assertError('', 'factory.yml: plik jest pusty');
    assertError('- a\n- b\n', 'factory.yml: oczekiwano mapy „pole: wartość”, jest: lista');
  });

  it('zgłasza wszystkie błędy naraz', () => {
    const errors = errorsOf(`${MINIMAL}wip_limit: 0\ndaily_runs: -1\nfoo: 1\n`);
    assert.equal(errors.length, 3, errors.join('\n'));
  });
});

describe('kilka menedżerów pakietów', () => {
  it('projekt dopisuje kolejny menedżer w dependencies.ecosystems z flagą funkcji pakietu', () => {
    const text = `${MINIMAL}dependencies:\n  add: npm install --save-exact --ignore-scripts\n  ecosystems:\n    cargo:\n      add: cargo add --manifest-path src-tauri/Cargo.toml\n      features: --features\n`;
    const result = loadConfig(text, 'factory.yml');
    assert.ok(result.ok, result.ok ? '' : result.errors.join('\n'));
    assert.deepEqual(result.config.dependencies.ecosystems, { cargo: { add: 'cargo add --manifest-path src-tauri/Cargo.toml', features: '--features' } });
    assertError(`${MINIMAL}dependencies:\n  ecosystems:\n    Cargo: { add: x }\n`, 'factory.yml: dependencies.ecosystems.Cargo');
  });
});

describe('powtórzenia w kodzie', () => {
  it('base ustawia progi i przegląd architektury, a projekt dopisuje tylko wyjątki z powodem', () => {
    const base = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(base.ok);
    assert.deepEqual(base.config.quality, {
      duplicate_lines: 6,
      repeated_classes: 6,
      architecture_every_prs: 5,
      architecture_max_issues: 3,
      conventions_max_issues: 2,
      ignore: [],
    });
    const ignored = loadConfig(`${MINIMAL}quality:\n  ignore:\n    - path: src/components/ui/**\n      reason: komponenty biblioteki\n`, 'factory.yml');
    assert.ok(ignored.ok, ignored.ok ? '' : ignored.errors.join('\n'));
    assert.deepEqual(ignored.config.quality.ignore, [{ path: 'src/components/ui/**', reason: 'komponenty biblioteki' }]);
    assertError(`${MINIMAL}quality:\n  ignore:\n    - path: src/**\n`, 'factory.yml: quality.ignore[0].reason: brak wymaganego pola');
    assertError(`${MINIMAL}quality:\n  duplicate_lines: 50\n`, 'factory.yml: quality.duplicate_lines: progi powtórzeń ustala warstwa base');
  });
});

describe('modele na etapach', () => {
  it('base ustawia modele startowe, a projekt może je nadpisać', () => {
    const base = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(base.ok);
    assert.deepEqual(base.config.models, {
      planner: 'opus',
      implementer: 'sonnet',
      risk_assessor: 'sonnet',
      architect: 'opus',
      reviewers: { default: 'sonnet', security: 'opus' },
    });
    const custom = loadConfig(`${MINIMAL}models:\n  implementer: opus\n  reviewers:\n    tests: haiku\n`, 'factory.yml');
    assert.ok(custom.ok, custom.ok ? '' : custom.errors.join('\n'));
    assert.equal(custom.config.models.implementer, 'opus');
    assert.deepEqual(custom.config.models.reviewers, { default: 'sonnet', security: 'opus', tests: 'haiku' });
  });

  it('przyjmuje pełny identyfikator modelu', () => {
    assert.ok(loadConfig(`${MINIMAL}models:\n  planner: claude-example-1-0\n`, 'factory.yml').ok);
  });

  it('błędny model jest odrzucany z komunikatem, który wskazuje pole', () => {
    assertError(`${MINIMAL}models:\n  planner: gpt-5\n`, 'factory.yml: models.planner: niedozwolona wartość "gpt-5"; dozwolone: opus, sonnet, haiku albo pełny identyfikator modelu claude-…');
  });

  it('model tylko dla włączonej perspektywy', () => {
    assertError(`${MINIMAL}models:\n  reviewers:\n    securty: opus\n`, 'factory.yml: models.reviewers.securty: perspektywa „securty” nie jest włączona');
  });

  it('wytyczne projektu: plik w repo, ścieżki i opis', () => {
    const minimal = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(minimal.ok);
    assert.deepEqual(minimal.config.guidelines, []);
    const yml = `${MINIMAL}guidelines:\n  - path: design/guidelines.md\n    paths: ["src/components/**", "design/**"]\n    about: wymiary komponentów i cele dotyku\n`;
    const ok = loadConfig(yml, 'factory.yml');
    assert.ok(ok.ok, ok.ok ? '' : ok.errors.join('\n'));
    assert.deepEqual(ok.config.guidelines, [{ path: 'design/guidelines.md', paths: ['src/components/**', 'design/**'], about: 'wymiary komponentów i cele dotyku' }]);
    for (const bad of ['/etc/passwd', '../x.md', 'docs/../../x.md', './x.md', 'a b.md']) {
      assert.equal(errorsOf(`${MINIMAL}guidelines:\n  - path: ${JSON.stringify(bad)}\n    paths: ["src/**"]\n    about: x\n`).length, 1, bad);
    }
    assert.ok(errorsOf(`${MINIMAL}guidelines:\n  - path: x.md\n    paths: ["src/**"]\n`).length >= 1, 'about jest wymagane');
  });

  it('wytyczne typu projektu: preset podaje plik z repo fabryki, oznaczony factory; projekt dopisuje swoje', () => {
    const yml = MINIMAL.replace('extends: [base]', 'extends: [base, web]') + 'guidelines:\n  - path: design/guidelines.md\n    paths: ["design/**"]\n    about: cele dotyku\n';
    const result = loadConfig(yml, 'factory.yml');
    assert.ok(result.ok, result.ok ? '' : result.errors.join('\n'));
    assert.deepEqual(result.config.guidelines.map((g) => [g.path, g.factory]), [
      ['presets/guidelines/web-mockups.md', true],
      ['design/guidelines.md', undefined],
    ]);
    for (const name of presetDir().list()) {
      const loaded = loadConfig(MINIMAL.replace('extends: [base]', name === 'base' ? 'extends: [base]' : `extends: [base, ${name}]`), 'factory.yml');
      assert.ok(loaded.ok, name);
      for (const g of loaded.config.guidelines) assert.ok(existsSync(new URL(`../../${g.path}`, import.meta.url)), `${name}: ${g.path}`);
    }
  });

  it('katalogi spoza repo do odczytu: tylko w katalogu domowym, bez . i ..; preset rust podaje źródła skrzyń', () => {
    const minimal = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(minimal.ok);
    assert.deepEqual(minimal.config.read_dirs, []);
    const ok = loadConfig(`${MINIMAL}read_dirs: ["~/.cache/x", "~/.cargo/registry/src"]\n`, 'factory.yml');
    assert.ok(ok.ok, ok.ok ? '' : ok.errors.join('\n'));
    assert.deepEqual(ok.config.read_dirs, ['~/.cache/x', '~/.cargo/registry/src']);
    for (const bad of ['/etc', '~', '~/../root', '~/.cargo/../.ssh', '~/a b', '$HOME/x']) {
      assert.equal(errorsOf(`${MINIMAL}read_dirs: [${JSON.stringify(bad)}]\n`).length, 1, bad);
    }
    const rust = readFileSync(new URL('../../presets/rust.yml', import.meta.url), 'utf8');
    assert.match(rust, /read_dirs:\n {2}- "~\/\.cargo\/registry\/src"\n {2}- "~\/\.cargo\/git\/checkouts"/);
    assert.doesNotMatch(rust, /- "~\/\.cargo\/credentials/, 'bez danych logowania cargo');
  });

  it('wysiłek etapów i doradca to opcje projektu; bez wpisu nie ma ich w konfiguracji', () => {
    const base = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(base.ok);
    assert.equal(base.config.effort, undefined);
    assert.equal(base.config.advisor, undefined);
    const custom = loadConfig(`${MINIMAL}effort:\n  planner: high\n  risk_assessor: low\n  reviewers:\n    default: medium\n    security: high\nadvisor:\n  implementer: opus\n`, 'factory.yml');
    assert.ok(custom.ok, custom.ok ? '' : custom.errors.join('\n'));
    assert.deepEqual(custom.config.effort, { planner: 'high', risk_assessor: 'low', reviewers: { default: 'medium', security: 'high' } });
    assert.deepEqual(custom.config.advisor, { implementer: 'opus' });
    assert.equal(errorsOf(`${MINIMAL}effort:\n  planner: ultra\n`).length, 1, 'tylko low, medium, high, xhigh, max');
    assert.equal(errorsOf(`${MINIMAL}advisor:\n  implementer: gpt-5\n`).length, 1);
    assert.equal(errorsOf(`${MINIMAL}advisor:\n  reviewer: opus\n`).length, 1, 'doradca tylko u planera i implementera');
    assertError(`${MINIMAL}effort:\n  reviewers:\n    securty: high\n`, 'factory.yml: effort.reviewers.securty: perspektywa „securty” nie jest włączona; włączone: correctness, tests, security, maintainability, spec');
  });

  it('preset języka nie ustawia modeli', () => {
    const base = readFileSync(new URL('../../presets/base.yml', import.meta.url), 'utf8');
    const presets: PresetSource = { list: () => ['base', 'x'], read: (name) => ({ base, x: 'models:\n  planner: haiku\n' })[name] };
    const errors = errorsOf(MINIMAL.replace('[base]', '[base, x]'), presets);
    assert.ok(errors.some((e) => e.startsWith('presets/x.yml: models: preset języka lub frameworka ustawia tylko')), errors.join('\n'));
  });
});

describe('warstwy', () => {
  const base = readFileSync(new URL('../../presets/base.yml', import.meta.url), 'utf8');
  const source = (presets: Record<string, string>): PresetSource => ({
    list: () => Object.keys(presets).sort(),
    read: (name) => presets[name],
  });

  it('preset języka ustawia tylko strefy, klasy plików, znaczniki i pliki chronione', () => {
    const errors = errorsOf(MINIMAL.replace('[base]', '[base, x]'), source({ base, x: 'wip_limit: 9\n' }));
    assert.ok(errors.some((e) => e.startsWith('presets/x.yml: wip_limit: preset języka lub frameworka ustawia tylko')), errors.join('\n'));
  });

  it('komendy instalacji nowych zależności ustawia tylko projekt', () => {
    const ok = loadConfig(`${MINIMAL}dependencies:\n  add: npm install --save-exact --ignore-scripts\n`, 'factory.yml', source({ base }));
    assert.ok(ok.ok, ok.ok ? '' : ok.errors.join('\n'));
    assert.equal(ok.config.dependencies.add, 'npm install --save-exact --ignore-scripts');
    const errors = errorsOf(MINIMAL, source({ base: `${base}\ndependencies:\n  add: npm i\n` }));
    assert.ok(errors.includes('presets/base.yml: dependencies: to pole należy do factory.yml projektu'), errors.join('\n'));
  });

  it('progi base muszą być spójne', () => {
    const broken = base.replace('low: { lines: 100', 'low: { lines: 1000');
    const errors = errorsOf(MINIMAL, source({ base: broken }));
    assert.ok(errors.includes('presets/base.yml: risk.size.low.lines: próg Low (1000) jest wyższy niż próg podziału (400)'), errors.join('\n'));
  });

  it('listy się sumują, więc projekt nie usunie ochrony z base', () => {
    const result = loadConfig(`${MINIMAL}protected_files: ["backup/**", "**/.env"]\n`, 'factory.yml');
    assert.ok(result.ok);
    const files = result.config.protected_files;
    assert.ok(files.includes('**/.env') && files.includes('backup/**'));
    assert.equal(files.filter((f) => f === '**/.env').length, 1);
  });

  it('strefy z presetów i projektu łączą się w kolejności warstw', () => {
    const result = loadConfig(TEMPLATE, 'templates/factory.yml');
    assert.ok(result.ok);
    const shared = result.config.zones.shared ?? [];
    assert.ok(shared.indexOf('**/package-lock.json') < shared.indexOf('src/store/**'));
  });

  it('ten sam plik zawsze daje ten sam wynik', () => {
    const first = loadConfig(TEMPLATE, 'templates/factory.yml');
    const second = loadConfig(TEMPLATE, 'templates/factory.yml');
    assert.equal(JSON.stringify(first), JSON.stringify(second));
  });
});

describe('presets/base.yml', () => {
  it('ma progi startowe z README', () => {
    const result = loadConfig(MINIMAL, 'factory.yml');
    assert.ok(result.ok);
    const { risk, gates, reviewers } = result.config;
    assert.deepEqual(risk.size, { low: { lines: 100, files: 5 }, split: { lines: 400, files: 15 } });
    assert.deepEqual([risk.unassigned, risk.zone_levels.shared, risk.zone_levels.code], ['Medium', 'Medium', 'Low'], 'trzy poziomy: Low, Medium i High');
    assert.deepEqual([risk.zone_levels.security, risk.zone_levels.data, risk.zone_levels.factory], ['High', 'High', 'High']);
    assert.equal(risk.min_confidence, 0.8);
    assert.deepEqual(gates, { file_lines: { warn: 300, block: 500 }, function_lines: 50, complexity: 15, nesting: 4 });
    assert.equal(reviewers.perspectives.length, 5);
    assert.equal(result.config.zones.factory?.includes('factory.yml'), true);
  });
});
