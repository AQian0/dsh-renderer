/**
 * Build, packaging, and toolchain guard tests.
 *
 * Verifies that `tsc -p tsconfig.json` and `tsc -p tsconfig.client.json` emit
 * `lib/*.js` and `lib/types/*.d.ts`, the package manifest and Vite+/pnpm
 * toolchain stay consistent, the Host entry loads cleanly under plain Node and
 * Cordis, and the Client classic script survives repeated execution without
 * leaking globals.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Script, createContext } from 'node:vm';
import type * as RootApi from '@aqian0/dsh-renderer';
import type * as ConfigApi from '@aqian0/dsh-renderer/config';
import type { createArtifactResourceProvider } from '../src/client/artifact-resource.ts';
import { artifactCallAddressFor } from '../src/shared/sandbox-core.ts';

// Compile-time guard: ensure `tsconfig.test.json` maps published subpaths pre-build.
type _PublishedSubpathCheck = [typeof RootApi.apply, typeof ConfigApi.resolveConfig];
const _publishedSubpathCheck: _PublishedSubpathCheck | undefined = undefined;
void _publishedSubpathCheck;

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const execFileAsync = promisify(execFile);

/**
 * Compiler the build test must use.
 *
 * Prefer the workspace-local `tsc` so a direct `vp test test/build.test.ts`
 * produces the same emit as `vp run test` and CI.
 */
function tscCommand(): string {
  const local = join(packageDir, 'node_modules', '.bin', 'tsc');
  return existsSync(local) ? local : 'tsc';
}

/** Hand-written source modules (`src/<name>.ts`), derived from disk. */
function sourceModuleNames(): string[] {
  return readdirSync(join(packageDir, 'src'))
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => entry.slice(0, -'.ts'.length))
    .sort();
}

/** Manifest fields inspected by the packaging and toolchain guards. */
interface PackageManifest {
  readonly name?: string;
  readonly main?: string;
  readonly types?: string;
  readonly exports?: Readonly<Record<string, unknown>>;
  readonly files?: readonly string[];
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly engines?: {
    readonly dsh?: string;
    readonly node?: string;
  };
  readonly scripts?: Readonly<Record<string, string>>;
  readonly packageManager?: string;
  readonly dsh?: {
    readonly bundle?: { readonly patch?: string };
    readonly client?: { readonly platform?: string; readonly inject?: readonly string[] };
  };
}

/** Read and parse `package.json`. */
function readPackageManifest(): PackageManifest {
  return JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as PackageManifest;
}

/** Read a tsconfig-style JSON file that carries whole-line `//` comments. */
function readJsonWithComments(relativePath: string): unknown {
  const text = readFileSync(join(packageDir, relativePath), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  return JSON.parse(text) as unknown;
}

/** Every hand-written TypeScript test source under `test/`, recursively. */
function testSourceFiles(): string[] {
  const files: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts')) files.push(full);
    }
  };
  walk(join(packageDir, 'test'));
  return files.sort();
}

/** Strip the leading `./` from a `package.json` path target. */
function packageTargetPath(target: string): string {
  return target.replace(/^\.\//, '');
}

/** Assert one `exports` target exists on disk (recursing into conditional export objects). */
function assertExportTarget(specifier: string, target: unknown): void {
  if (typeof target === 'string') {
    const relativeTarget = packageTargetPath(target);
    const wildcard = relativeTarget.indexOf('*');
    if (wildcard >= 0) {
      const prefix = relativeTarget.slice(0, wildcard);
      const directory = prefix.endsWith('/') ? prefix.slice(0, -1) : dirname(prefix);
      const suffix = relativeTarget.slice(wildcard + 1);
      const directoryPath = join(packageDir, directory);
      assert.ok(existsSync(directoryPath), `exports ${specifier}: wildcard directory ${directory}/ is missing`);
      const entries = readdirSync(directoryPath);
      assert.ok(
        entries.some((entry) => suffix.length === 0 || entry.endsWith(suffix)),
        `exports ${specifier}: no ${directory}/*${suffix} file exists`,
      );
      return;
    }
    assert.ok(existsSync(join(packageDir, relativeTarget)), `exports ${specifier}: target ${target} is missing`);
    return;
  }
  if (target !== null && typeof target === 'object') {
    for (const [condition, nested] of Object.entries(target as Record<string, unknown>)) {
      assertExportTarget(`${specifier} (${condition})`, nested);
    }
    return;
  }
  assert.fail(`exports ${specifier}: unsupported target ${JSON.stringify(target)}`);
}

/** Assert one `files` entry resolves to a shipped path. */
function assertFilesEntry(entry: string): void {
  const wildcard = entry.indexOf('*');
  const basePath = wildcard >= 0 ? entry.slice(0, wildcard).replace(/\/$/, '') : entry;
  assert.ok(existsSync(join(packageDir, basePath)), `files entry ${entry} does not resolve to a shipped path`);
}

/** Collect every string target from one `exports` value, recursively. */
function exportTargets(target: unknown, collected: string[] = []): string[] {
  if (typeof target === 'string') collected.push(packageTargetPath(target));
  else if (target !== null && typeof target === 'object') {
    for (const nested of Object.values(target as Record<string, unknown>)) exportTargets(nested, collected);
  }
  return collected;
}

/** Whether one `files` glob covers one package-relative path. */
function filesPatternCovers(pattern: string, target: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regex = escaped
    .replace(/\*\*\//g, '(?:.*/)?')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*');
  return new RegExp(`^${regex}$`).test(target);
}

/** Targets npm always includes regardless of `files`. */
const IMPLICIT_TARBALL_FILES = new Set(['package.json']);

/** Build `lib/` identically to `vp run build`. */
async function buildLib(): Promise<void> {
  for (const project of ['tsconfig.json', 'tsconfig.client.json']) {
    const result = await execFileAsync(tscCommand(), ['-p', project], { cwd: packageDir, timeout: 180_000 });
    assert.equal(String(result.stderr).trim(), '', `tsc -p ${project} stderr: ${String(result.stderr)}`);
  }
  const vpResult = await execFileAsync('vp', ['build', '--config', 'vite.client.config.ts'], {
    cwd: packageDir,
    timeout: 180_000,
  });
  assert.equal(String(vpResult.stderr).trim(), '', `vp build client stderr: ${String(vpResult.stderr)}`);
}

test('the documented build emits lib/ and lib/types/ for every source module', async () => {
  await buildLib();
  const modules = sourceModuleNames();
  for (const required of ['index', 'config', 'client']) {
    assert.ok(modules.includes(required), `src/${required}.ts is missing from ${modules.join(', ')}`);
  }
  for (const name of modules) {
    assert.ok(existsSync(join(packageDir, 'lib', `${name}.js`)), `missing build artifact lib/${name}.js`);
    assert.ok(
      existsSync(join(packageDir, 'lib', 'types', `${name}.d.ts`)),
      `missing declaration lib/types/${name}.d.ts`,
    );
  }
});

const REQUIRED_EXPORTS = ['.', './config', './client', './locale/*.json', './icon', './cordis.patch.yml'] as const;

const REQUIRED_FILES = ['lib/**/*.js', 'lib/types/**/*.d.ts', 'cordis.patch.yml', 'locale/*.json', 'icon.svg'] as const;

test('the published package manifest points only at shipped artifacts', () => {
  assert.ok(existsSync(join(packageDir, 'lib', 'index.js')), 'lib/ is missing: run the build test first');
  const manifest = readPackageManifest();

  assert.equal(manifest.name, '@aqian0/dsh-renderer');
  assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh?.client?.platform, 'web');

  const main = manifest.main;
  assert.ok(typeof main === 'string', 'package.json main must be a string');
  assert.ok(existsSync(join(packageDir, packageTargetPath(main))), `main ${main} does not exist`);
  const types = manifest.types;
  assert.ok(typeof types === 'string', 'package.json types must be a string');
  assert.ok(existsSync(join(packageDir, packageTargetPath(types))), `types ${types} does not exist`);

  const exportsMap = manifest.exports ?? {};
  for (const specifier of REQUIRED_EXPORTS) {
    assert.ok(specifier in exportsMap, `package.json exports is missing ${specifier}`);
  }
  for (const [specifier, target] of Object.entries(exportsMap)) assertExportTarget(specifier, target);

  const files = manifest.files ?? [];
  for (const entry of REQUIRED_FILES) {
    assert.ok(files.includes(entry), `package.json files is missing ${entry}`);
  }
  for (const entry of files) assertFilesEntry(entry);

  for (const target of Object.entries(exportsMap).flatMap(([, value]) => exportTargets(value))) {
    if (target.includes('*') || IMPLICIT_TARBALL_FILES.has(target)) continue;
    assert.ok(
      files.some((pattern) => filesPatternCovers(pattern, target)),
      `exports target ${target} is not covered by any files pattern`,
    );
  }
  assert.equal('./src/*' in exportsMap, false, 'exports must not advertise ./src/*');
  assert.equal(
    files.some((entry) => entry.startsWith('src/')),
    false,
    'the tarball must not ship raw TypeScript sources',
  );
});

test('the bundle entry ships valid locale metadata and a self-contained SVG icon', () => {
  for (const lang of ['en', 'zh'] as const) {
    const raw = JSON.parse(readFileSync(join(packageDir, 'locale', `${lang}.json`), 'utf8')) as {
      meta?: { title?: unknown; description?: unknown };
    };
    assert.ok(
      typeof raw.meta?.title === 'string' && raw.meta.title.length > 0,
      `locale/${lang}.json must define a non-empty meta.title`,
    );
    assert.ok(
      typeof raw.meta?.description === 'string' && raw.meta.description.length > 0,
      `locale/${lang}.json must define a non-empty meta.description`,
    );
  }

  const icon = readFileSync(join(packageDir, 'icon.svg'), 'utf8');
  assert.match(icon, /^<svg\b[^>]*viewBox="0 0 36 36"/, 'icon.svg must declare a 36x36 viewBox');
  assert.doesNotMatch(
    icon,
    /<(?:script|style|text|image|foreignObject)\b/i,
    'icon.svg must stay self-contained without scripts, styles, text, or embedded images',
  );
});

test('the release workflow validates every published entry and locale', () => {
  const workflow = readFileSync(join(packageDir, '.github', 'workflows', 'release.yml'), 'utf8');
  const required = [
    'lib/index.js',
    'lib/types/index.d.ts',
    'lib/config.js',
    'lib/types/config.d.ts',
    'lib/client.js',
    'lib/types/client.d.ts',
    'cordis.patch.yml',
    'icon.svg',
    'locale/en.json',
    'locale/zh.json',
  ];
  for (const path of required) assert.ok(workflow.includes(`'${path}'`), `release.yml must validate ${path}`);
  assert.doesNotMatch(workflow, /'src\//, 'release.yml must not expect raw TypeScript sources in the tarball');
});

test('DSH peer ranges admit compatible releases instead of pinning exact versions', () => {
  const manifest = readPackageManifest();
  assert.equal(manifest.engines?.dsh, '0.4.x', 'DSH should accept 0.4 prereleases and stable patch releases');
  assert.match(manifest.devDependencies?.['@deepseek-ai/dsh-system-prompt'] ?? '', /^0\.4\./);
  assert.match(
    manifest.engines?.node ?? '',
    /\^24\.22\.3\b/,
    `engines.node must enforce the DSH Node.js baseline (^24.22.3 || >=26.13.1), got ${JSON.stringify(manifest.engines?.node)}`,
  );
  const deepseekPeers = Object.entries(manifest.peerDependencies ?? {}).filter(([name]) =>
    name.startsWith('@deepseek-ai/'),
  );
  assert.ok(deepseekPeers.length > 0, 'the manifest must declare its @deepseek-ai peer dependencies');
  for (const [name, range] of deepseekPeers) {
    assert.match(
      range,
      /^\^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/,
      `${name} must declare a caret range so compatible releases stay supported, got ${JSON.stringify(range)}`,
    );
  }
});

test('pnpm and Vite+ are wired as the repository toolchain', () => {
  const manifest = readPackageManifest();
  assert.equal(
    manifest.packageManager?.startsWith('pnpm@'),
    true,
    'package.json must pin the pnpm version used locally and in CI',
  );
  const devDependencies = manifest.devDependencies ?? {};
  for (const name of ['vite-plus', '@vitest/coverage-v8', 'typescript', '@types/node']) {
    assert.ok((devDependencies[name] ?? '').length > 0, `package.json devDependencies is missing ${name}`);
  }

  const scripts = manifest.scripts ?? {};
  for (const name of [
    'build',
    'format',
    'format:check',
    'lint',
    'lint:fix',
    'check',
    'check:fix',
    'typecheck',
    'test',
    'test:unit',
    'test:coverage',
  ]) {
    assert.ok((scripts[name] ?? '').length > 0, `package.json scripts.${name} is missing`);
  }
  assert.equal(scripts.prepack, 'vp run build', 'prepack must invoke the build script through Vite+');
  assert.equal(scripts.format, 'vp fmt', 'formatting must go through the Vite+ CLI');
  assert.equal(scripts['format:check'], 'vp fmt --check', 'CI must check formatting through the Vite+ CLI');
  assert.equal(scripts.lint, 'vp lint', 'linting must go through the Vite+ CLI');
  assert.equal(scripts.check, 'vp check --deny-warnings', 'the static gate must deny Oxlint warnings');
  assert.equal(scripts['test:unit'], 'vp test', 'unit tests must run through Vite+ Vitest');
  assert.equal(scripts['test:coverage'], 'vp test --coverage', 'coverage must run through Vite+ Vitest');
  assert.match(scripts.test ?? '', /vp run check/, 'the test gate must run the static checks');
  assert.match(scripts.test ?? '', /vp run typecheck/, 'the test gate must run tsc type-checking');
  assert.match(scripts.test ?? '', /vp test/, 'the test gate must run Vite+ Vitest');

  for (const file of ['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vite.config.ts']) {
    assert.ok(existsSync(join(packageDir, file)), `${file} must exist at the repository root`);
  }

  // Keep pnpm overrides synchronized with the installed `vite-plus` package's bundled core & vitest.
  const vitePlusPkg = JSON.parse(
    readFileSync(join(packageDir, 'node_modules', 'vite-plus', 'package.json'), 'utf8'),
  ) as { dependencies?: Record<string, string> };
  const expectedViteAlias = vitePlusPkg.dependencies?.['vite'];
  const expectedVitest = vitePlusPkg.dependencies?.['vitest'];
  assert.ok(typeof expectedViteAlias === 'string', 'vite-plus must declare its bundled vite alias');
  assert.ok(typeof expectedVitest === 'string', 'vite-plus must declare its bundled vitest version');

  const workspace = readFileSync(join(packageDir, 'pnpm-workspace.yaml'), 'utf8');
  const viteAlias = /vite@\*:\s*(\S+)/.exec(workspace);
  assert.ok(viteAlias !== null, 'pnpm-workspace.yaml must alias vite to the Vite+ core package');
  assert.equal(viteAlias[1], expectedViteAlias, 'the pnpm vite alias must match vite-plus bundled vite');
  const vitestPin = /vitest@\*:\s*(\S+)/.exec(workspace);
  assert.ok(vitestPin !== null, 'pnpm-workspace.yaml must pin vitest to the Vite+ bundled runner');
  assert.equal(vitestPin[1], expectedVitest, 'the pnpm vitest override must match vite-plus bundled vitest');
  assert.equal(
    devDependencies['@vitest/coverage-v8'],
    expectedVitest,
    '@vitest/coverage-v8 must match the bundled vitest version',
  );

  const viteConfig = readFileSync(join(packageDir, 'vite.config.ts'), 'utf8');
  assert.match(viteConfig, /fmt:\s*\{/, 'vite.config.ts must configure Oxfmt');
  assert.match(viteConfig, /lint:\s*\{/, 'vite.config.ts must configure Oxlint');
  assert.match(viteConfig, /test:\s*\{/, 'vite.config.ts must configure Vitest');
  assert.match(viteConfig, /coverage:\s*\{/, 'vite.config.ts must configure coverage');
});

test('the test project maps every self-referenced subpath to source', () => {
  const config = readJsonWithComments('tsconfig.test.json') as {
    compilerOptions?: { paths?: Record<string, readonly string[]> };
  };
  const paths = config.compilerOptions?.paths ?? {};

  const specifiers = new Set<string>();
  for (const file of testSourceFiles()) {
    for (const match of readFileSync(file, 'utf8').matchAll(/@aqian0\/dsh-renderer(?:\/[a-z][a-z-]*)?/g)) {
      specifiers.add(match[0]);
    }
  }
  assert.ok(specifiers.size >= 2, 'the suite should self-reference published subpaths');
  for (const specifier of specifiers) {
    assert.ok(
      specifier in paths,
      `tsconfig.test.json paths is missing ${specifier}: typecheck would fail on a fresh checkout`,
    );
  }
  for (const [specifier, targets] of Object.entries(paths)) {
    assert.equal(targets.length, 1, `${specifier} must map to exactly one source file`);
    const [target] = targets;
    assert.ok(target !== undefined && existsSync(join(packageDir, target)), `${specifier} maps to missing ${target}`);
  }
});

test('the host entry imports under plain Node with name/inject/apply/Config', async () => {
  const entryUrl = pathToFileURL(join(packageDir, 'lib', 'index.js')).href;
  const probe = `
    const m = await import(process.argv[1]);
    process.stdout.write(JSON.stringify({
      name: m.name,
      inject: Array.isArray(m.inject) ? [...m.inject] : [],
      applyType: typeof m.apply,
      hasConfig: m.Config !== undefined,
    }));
  `;
  const { stdout, stderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', probe, entryUrl], {
    cwd: packageDir,
    timeout: 30_000,
  });
  assert.equal(String(stderr).trim(), '', `plain Node import stderr: ${String(stderr)}`);
  const loaded = JSON.parse(String(stdout)) as {
    name: unknown;
    inject: string[];
    applyType: string;
    hasConfig: boolean;
  };
  assert.equal(loaded.name, 'renderer');
  assert.deepEqual(loaded.inject, []);
  assert.equal(loaded.applyType, 'function');
  assert.equal(loaded.hasConfig, true);
});

test('the bare package name resolves and activates cleanly on a real Cordis context', async () => {
  // Run inside plain Node so package self-reference resolution (`exports`) is tested
  // directly against the freshly built `lib/` without Vitest's startup resolver cache.
  const probe = `
    const { Context } = await import('@deepseek-ai/cordis');
    const root = await import('@aqian0/dsh-renderer');
    const configModule = await import('@aqian0/dsh-renderer/config');
    const ctx = new Context();
    root.apply(ctx, {});
    process.stdout.write(JSON.stringify({
      name: root.name,
      inject: [...root.inject],
      applyType: typeof root.apply,
      sameConfig: root.Config === configModule.Config,
      resolved: configModule.resolveConfig({}),
      defaults: configModule.DEFAULT_RENDERER_CONFIG,
    }));
  `;
  const { stdout, stderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: packageDir,
    timeout: 30_000,
  });
  assert.equal(String(stderr).trim(), '', `bare package import stderr: ${String(stderr)}`);
  const result = JSON.parse(String(stdout)) as {
    name: unknown;
    inject: string[];
    applyType: string;
    sameConfig: boolean;
    resolved: Record<string, unknown>;
    defaults: Record<string, unknown>;
  };
  assert.equal(result.name, 'renderer');
  assert.deepEqual(result.inject, []);
  assert.equal(result.applyType, 'function');
  assert.equal(result.sameConfig, true);
  assert.deepEqual(result.resolved, result.defaults);
});

test('the client bundle survives re-execution as a classic script without leaking globals', async () => {
  const source = readFileSync(join(packageDir, 'lib', 'client.js'), 'utf8');
  assert.doesNotMatch(source, /^\s*(import|export)\s/m, 'a client bundle must be a classic script, not an ES module');
  assert.doesNotMatch(
    source,
    /sandbox\s*:\s*["'][^"']*allow-same-origin/i,
    'sandboxes must never combine allow-scripts with allow-same-origin',
  );
  assert.match(
    source,
    /\.dshr-code-wrap\s*>\s*\[data-slot-children\]\s*>\s*\*/,
    'client styles must traverse DSH 0.3.0 [data-slot-children] hoc outlets',
  );
  assert.match(source, /corner-shape:\s*round/, 'circular spinner must declare corner-shape: round for DSH 0.3.0');

  interface LoaderModule {
    readonly id: string;
    readonly factory: (require: (id: string) => unknown) => {
      readonly inject?: readonly string[];
      readonly apply?: (ctx: unknown) => void;
    };
  }
  const registered: LoaderModule[] = [];
  const sandbox: Record<string, unknown> = {
    __ModuleLoader__: { load: (module: LoaderModule) => registered.push(module) },
  };
  const context = createContext(sandbox);
  const baseline = new Set(Object.getOwnPropertyNames(sandbox));
  for (const run of [1, 2]) {
    new Script(source, { filename: `client.js?rev=${run}` }).runInContext(context);
  }
  assert.deepEqual(
    registered.map((item) => item.id),
    ['@aqian0/dsh-renderer', '@aqian0/dsh-renderer'],
    'every execution registers the factory under the package name',
  );
  const leaked = Object.getOwnPropertyNames(sandbox).filter((name) => !baseline.has(name));
  assert.deepEqual(leaked, [], 'the client bundle must not define globals');
  const lexical = new Script('typeof CLIENT_BUNDLE_ID').runInContext(context) as string;
  assert.equal(lexical, 'undefined', 'top-level bindings stay inside the bundle scope');

  const reactStub = {
    Fragment: Symbol('Fragment'),
    createElement: (type: unknown, props?: unknown, ...children: unknown[]) => ({ type, props, children }),
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, () => {}],
    useEffect: () => {},
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useRef: (initial: unknown) => ({ current: initial }),
  };

  const clientModule = registered[0]!.factory((id) => {
    if (id === 'react') return reactStub;
    throw new Error(`unexpected host module request: ${id}`);
  });
  assert.deepEqual([...(clientModule.inject ?? [])], ['slots', 'locale']);
  assert.equal(typeof clientModule.apply, 'function');

  const dictionariesByNamespace: Record<string, Record<string, Record<string, string>>> = {};
  const registeredSlots: Array<{ readonly definition: Record<string, unknown>; readonly component: unknown }> = [];
  const registeredTabs: Array<Record<string, unknown>> = [];
  const openedResources: Array<{ readonly address: string; readonly options: unknown }> = [];
  const cleanups: Array<() => void> = [];

  clientModule.apply?.({
    locale: {
      register: (namespace: string, dictionaries: Record<string, Record<string, string>>) => {
        dictionariesByNamespace[namespace] = dictionaries;
        return () => {};
      },
      bind: () => (key: string) => key,
    },
    slots: {
      inject: (_name: string, callback: () => unknown) => {
        const dispose = callback();
        return typeof dispose === 'function' ? (dispose as () => void) : () => {};
      },
      register: (definition: Record<string, unknown>, component: unknown) => {
        registeredSlots.push({ definition, component });
        return () => {};
      },
    },
    get: (service: string) => {
      if (service === 'sidebarRightTabs') {
        return {
          register: (def: Record<string, unknown>) => {
            registeredTabs.push(def);
            return () => {};
          },
        };
      }
      if (service === 'sidebarRight') {
        return {
          openResource: (address: string, options: unknown) => {
            openedResources.push({ address, options });
          },
        };
      }
      return undefined;
    },
    on: () => () => {},
    effect: (body: () => unknown) => {
      const cleanup = body();
      if (typeof cleanup === 'function') cleanups.push(cleanup as () => void);
    },
  });

  const dictionaries = dictionariesByNamespace['dshRenderer'];
  assert.ok(dictionaries !== undefined, 'the client registers its locale namespace');
  assert.ok(dictionaries['zh'] !== undefined && dictionaries['en'] !== undefined, 'both zh and en baselines exist');
  assert.deepEqual(
    Object.keys(dictionaries['zh']).sort(),
    Object.keys(dictionaries['en']).sort(),
    'zh and en dictionaries must carry identical keys',
  );

  // Verify fence layers (keyed html/htm/xhtml + svg/svg+xml/xml + wildcard complex overflow), workbench tab + title, modal, and turnTail are registered.
  const fenceRegistrations = registeredSlots.filter(
    (entry) => entry.definition['name'] === 'conversation.chat.markdown.fence',
  );
  const keyedFenceKeys = fenceRegistrations
    .map((entry) => entry.definition['key'])
    .filter((key): key is string => typeof key === 'string')
    .sort();
  assert.deepEqual(keyedFenceKeys, ['htm', 'html', 'svg', 'svg+xml', 'xhtml', 'xml']);
  const wildcardFenceEntry = fenceRegistrations.find((entry) => entry.definition['key'] === undefined);
  assert.ok(typeof wildcardFenceEntry?.component === 'function', 'wildcard complex-overflow fence layer is registered');
  assert.ok(registeredSlots.some((entry) => entry.definition['name'] === 'shell.overlay'));
  assert.ok(registeredSlots.some((entry) => entry.definition['name'] === 'conversation.chat.turnTail'));
  assert.ok(registeredSlots.some((entry) => entry.definition['name'] === 'sidebar.right.pane.tab'));
  assert.ok(registeredSlots.some((entry) => entry.definition['name'] === 'sidebar.right.pane.tab.title'));
  const toolViewEntry = registeredSlots.find(
    (entry) => entry.definition['name'] === 'tool.call.toolview' && entry.definition['key'] === 'render_artifact',
  );
  assert.ok(typeof toolViewEntry?.component === 'function', 'render_artifact toolview is registered');
  assert.equal(registeredTabs.length, 1);
  assert.equal(registeredTabs[0]?.['kind'], 'dsh-renderer:artifact');

  // Verify simple HTML renders inline while complex HTML, SVG, and code render Document Expand Cards that open the Sidebar.
  const htmlFenceEntry = fenceRegistrations.find((entry) => entry.definition['key'] === 'html');
  const svgFenceEntry = fenceRegistrations.find((entry) => entry.definition['key'] === 'svg');
  const xmlFenceEntry = fenceRegistrations.find((entry) => entry.definition['key'] === 'xml');
  assert.ok(typeof htmlFenceEntry?.component === 'function');
  assert.ok(typeof svgFenceEntry?.component === 'function');
  assert.ok(typeof xmlFenceEntry?.component === 'function');
  type VNode = { type?: unknown; props?: Record<string, unknown>; children?: unknown[] };
  const renderHtmlFence = htmlFenceEntry.component as (props: Record<string, unknown>) => VNode;
  const renderSvgFence = svgFenceEntry.component as (props: Record<string, unknown>) => VNode;
  const renderXmlFence = xmlFenceEntry.component as (props: Record<string, unknown>) => unknown;
  const renderWildcardFence = wildcardFenceEntry.component as (props: Record<string, unknown>) => unknown;

  // XML containing `<svg>` renders visually, whereas ordinary XML passes through untouched.
  const plainXmlChild = { type: 'pre', props: {}, children: ['plain-xml'] };
  assert.equal(
    renderXmlFence({ lang: 'xml', code: '<config><item>1</item></config>', streaming: false, children: plainXmlChild }),
    plainXmlChild,
  );
  const xmlSvgTree = renderXmlFence({
    lang: 'xml',
    code: '<?xml version="1.0"?><svg viewBox="0 0 100 100"><circle r="20"/></svg>',
    streaming: false,
    children: plainXmlChild,
  }) as VNode;
  assert.equal(xmlSvgTree.props?.['className'], 'dshr-card');
  assert.equal(xmlSvgTree.props?.['data-dshr-fence'], 'svg');

  const simpleTree = renderHtmlFence({ lang: 'html', code: '<div>Simple badge</div>', streaming: false });
  assert.equal(simpleTree.props?.['className'], 'dshr-card');
  assert.equal(simpleTree.props?.['data-dshr-fence'], 'html');

  // Streaming early-collapse: simple HTML stays passthrough while full HTML document collapses mid-stream.
  const streamingFallback = { type: 'pre', props: {}, children: ['streaming'] };
  assert.equal(
    renderHtmlFence({ lang: 'html', code: '<div>Hi', streaming: true, children: streamingFallback }),
    streamingFallback,
  );
  const streamingDocTree = renderHtmlFence({
    lang: 'html',
    code: '<!doctype html><html><head><title>Live Demo</title>',
    streaming: true,
    children: streamingFallback,
  });
  assert.equal(streamingDocTree.type, 'div');
  assert.equal(streamingDocTree.props?.['className'], 'dshr-doc-card');
  assert.equal(streamingDocTree.props?.['data-dshr-state'], 'streaming');

  const complexHtml = `<!doctype html><html><head><title>Complex App</title><style>body{height:100vh;position:fixed}</style></head><body><canvas id="c"></canvas><script>const ctx=c.getContext('2d');requestAnimationFrame(()=>{});</script></body></html>`;
  const complexTree = renderHtmlFence({ lang: 'html', code: complexHtml, streaming: false });
  assert.equal(complexTree.type, 'button');
  assert.equal(complexTree.props?.['className'], 'dshr-doc-card');
  assert.equal(complexTree.props?.['data-dshr-document-card'], 'html');
  const onClick = complexTree.props?.['onClick'] as (() => void) | undefined;
  assert.equal(typeof onClick, 'function');
  onClick?.();
  onClick?.();
  assert.equal(openedResources.length, 2);
  assert.match(openedResources[0]!.address, /^dsh-resource:\/\/dsh-renderer\/artifact\/html-/);
  assert.equal(openedResources[0]!.address, openedResources[1]!.address, 're-clicking reuses the same artifact tab');
  assert.equal((openedResources[0]!.options as { destination?: string } | undefined)?.destination, 'sidebar');

  // Complex SVG collapses to an SVG Document Expand Card.
  const complexSvg = `<svg viewBox="0 0 1200 720"><title>System Map</title><defs><linearGradient id="g"/><filter id="f"/><marker id="m"/></defs>${Array.from({ length: 40 }, (_, i) => `<rect x="${i}" y="${i}" width="20" height="20"/><text x="${i}" y="${i}">N${i}</text>`).join('\n')}</svg>`;
  const svgTree = renderSvgFence({ lang: 'svg', code: complexSvg, streaming: false });
  assert.equal(svgTree.type, 'button');
  assert.equal(svgTree.props?.['className'], 'dshr-doc-card');
  assert.equal(svgTree.props?.['data-dshr-document-card'], 'svg');

  // Wildcard layer passes short code through untouched, and collapses overly complex code to a Document Expand Card.
  const passthroughChild = { type: 'pre', props: {}, children: ['short'] };
  assert.equal(
    renderWildcardFence({ lang: 'ts', code: 'const x = 1;', streaming: false, children: passthroughChild }),
    passthroughChild,
  );
  assert.equal(
    renderWildcardFence({ lang: 'html', code: complexHtml, streaming: false, children: passthroughChild }),
    passthroughChild,
    'wildcard layer delegates handled visual languages to their keyed layer',
  );
  const longTs = Array.from(
    { length: 24 },
    (_, i) =>
      `export interface Item${i} {\n  id: string;\n  count: number;\n}\nexport function processItem${i}(item: Item${i}): string {\n  return item.id + String(item.count);\n}\n`,
  ).join('\n');
  const codeTree = renderWildcardFence({
    lang: 'ts',
    code: longTs,
    meta: 'title="src/processor.ts"',
    streaming: false,
    children: passthroughChild,
  }) as VNode;
  assert.equal(codeTree.type, 'button');
  assert.equal(codeTree.props?.['className'], 'dshr-doc-card');
  assert.equal(codeTree.props?.['data-dshr-document-card'], 'code');
  (codeTree.props?.['onClick'] as (() => void) | undefined)?.();
  assert.equal(openedResources.length, 3);
  assert.match(openedResources[2]!.address, /^dsh-resource:\/\/dsh-renderer\/artifact\/ts-/);

  // Verify the right-Sidebar tab title component renders an icon + live artifact title.
  const tabTitleEntry = registeredSlots.find((entry) => entry.definition['name'] === 'sidebar.right.pane.tab.title');
  assert.ok(typeof tabTitleEntry?.component === 'function');
  const titleTree = (tabTitleEntry.component as (props: Record<string, unknown>) => VNode)({
    useTabInfo: () => ({
      tab: { contentId: openedResources[0]!.address, title: 'Fallback Title' },
    }),
  });
  assert.equal(titleTree.children?.[1], 'Complex App');
  const codeTitleTree = (tabTitleEntry.component as (props: Record<string, unknown>) => VNode)({
    useTabInfo: () => ({
      tab: { contentId: openedResources[2]!.address, title: 'Fallback Title' },
    }),
  });
  assert.equal(codeTitleTree.children?.[1], 'src/processor.ts');

  // Exercise the `render_artifact` custom tool.call.toolview across preparing, settled, and error states.
  const renderToolView = toolViewEntry.component as (props: Record<string, unknown>) => VNode;
  const preparingView = renderToolView({
    phase: 'preparing',
    callId: 'call-1',
    toolName: 'render_artifact',
    block: {
      phase: 'preparing',
      args: {
        text: (k: string) => (k === 'title' ? 'Interactive Report' : k === 'kind' ? 'html' : undefined),
        stringLength: (k: string) => (k === 'content' ? 2048 : undefined),
      },
    },
  });
  assert.equal(preparingView.type, 'div');
  assert.equal(preparingView.props?.['className'], 'dshr-doc-card');
  assert.equal(preparingView.props?.['data-dshr-state'], 'streaming');

  const settledView = renderToolView({
    phase: 'result',
    callId: 'call-1',
    toolName: 'render_artifact',
    block: {
      kind: 'tool-result',
      isError: false,
      call: {
        name: 'render_artifact',
        argsRaw: JSON.stringify({
          title: 'Interactive Report',
          kind: 'html',
          content: '<!doctype html><html><body><h1>Report</h1></body></html>',
        }),
      },
    },
  });
  assert.equal(settledView.type, 'button');
  assert.equal(settledView.props?.['className'], 'dshr-doc-card');
  assert.equal(settledView.props?.['data-dshr-state'], 'ready');
  (settledView.props?.['onClick'] as (() => void) | undefined)?.();
  assert.equal(openedResources.length, 4);
  assert.match(openedResources[3]!.address, /^dsh-resource:\/\/dsh-renderer\/artifact\/html-/);

  const errorView = renderToolView({
    phase: 'result',
    callId: 'call-2',
    toolName: 'render_artifact',
    block: {
      kind: 'tool-result',
      isError: true,
      content: [{ type: 'text', text: 'content exceeds limit' }],
      call: { name: 'render_artifact', argsRaw: JSON.stringify({ title: 'Huge', kind: 'html' }) },
    },
  });
  assert.equal(errorView.type, 'div');
  assert.equal(errorView.props?.['data-dshr-state'], 'error');

  // Verify all owned effects tear down cleanly without throwing.
  for (const cleanup of cleanups) {
    assert.doesNotThrow(cleanup);
  }
  assert.doesNotThrow(() => clientModule.apply?.({}));

  // Verify bundled client promotes `render_artifact` via `uiConversation` + `ctx.resources` when present.
  const promotedDefs: Array<Record<string, unknown>> = [];
  type Provider = ReturnType<typeof createArtifactResourceProvider>;
  const registeredResources: Provider[] = [];
  const promotedSlots: Array<{ definition: Record<string, unknown>; component: unknown }> = [];
  const promotedCleanups: Array<() => void> = [];

  clientModule.apply?.({
    locale: {
      register: () => () => {},
      bind: () => (key: string) => key,
    },
    slots: {
      inject: (_name: string, cb: () => unknown) => cb(),
      register: (definition: Record<string, unknown>, component: unknown) => {
        promotedSlots.push({ definition, component });
        return () => {};
      },
    },
    get: (service: string) => {
      if (service === 'uiConversation') {
        return {
          events: {
            register: (def: Record<string, unknown>) => {
              promotedDefs.push(def);
              return () => {};
            },
          },
        };
      }
      if (service === 'resources') {
        return {
          register: (provider: Provider) => {
            registeredResources.push(provider);
            return () => {};
          },
        };
      }
      if (service === 'remote:session') {
        return {
          events: async () => ({ ok: false, error: { code: 'session/missing', message: 'Missing Session' } }),
        };
      }
      return undefined;
    },
    on: () => () => {},
    effect: (body: () => unknown) => {
      const cleanup = body();
      if (typeof cleanup === 'function') promotedCleanups.push(cleanup as () => void);
    },
  });

  assert.equal(promotedDefs.length, 1);
  assert.equal(promotedDefs[0]?.['kind'], 'dsh-renderer:artifact');
  assert.equal(registeredResources.length, 1);
  assert.equal(registeredResources[0]?.protocol, 'dsh-renderer');
  const address = artifactCallAddressFor({ session: { kind: 'session', sessionId: 'cold' }, callId: 'history' });
  const stream = registeredResources[0].open(address, { signal: new AbortController().signal });
  const first = await stream[Symbol.asyncIterator]().next();
  assert.ok(!first.done && !first.value.ok);
  assert.equal(first.value.error.code, 'session/missing', 'the bundle resolves the remote:session service directly');
  assert.ok(
    promotedSlots.some(
      (entry) =>
        entry.definition['name'] === 'conversation.chat.node' && entry.definition['key'] === 'dsh-renderer:artifact',
    ),
    'promoted conversation.chat.node renderer is registered',
  );
  const promotedToolView = promotedSlots.find(
    (entry) => entry.definition['name'] === 'tool.call.toolview' && entry.definition['key'] === 'render_artifact',
  );
  assert.ok(typeof promotedToolView?.component === 'function');
  const compactReceipt = (promotedToolView.component as (props: Record<string, unknown>) => VNode)({
    phase: 'result',
    callId: 'c-promoted',
    toolName: 'render_artifact',
    block: {
      kind: 'tool-result',
      isError: false,
      call: {
        name: 'render_artifact',
        argsRaw: JSON.stringify({ title: 'Compact Receipt', kind: 'svg', content: '<svg/>' }),
      },
    },
  });
  assert.equal(compactReceipt.props?.['className'], 'dshr-tool-receipt');
  for (const cleanup of promotedCleanups) {
    assert.doesNotThrow(cleanup);
  }
});
