import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { guard } from '../guard.js';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sdkDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scriptPath = path.join(sdkDir, 'scripts', 'annotate-pure.mjs');
const repoModules = path.resolve(sdkDir, '../../node_modules');

interface Annotated {
    output: string;
    marked: Array<{ name: string; root: string | null }>;
    skipped: Array<{ name: string; why: string }>;
}
interface LibReport {
    files: number;
    marked: Array<{ file: string; name: string; root: string | null }>;
    skipped: Array<{ file: string; name: string; why: string }>;
}
interface Script {
    annotatePure: (source: string, fileName?: string) => Annotated;
    annotateLib: (libDir: string, packageDir?: string) => LibReport;
}

async function loadScript(): Promise<Script> {
    const mod: unknown = await import(pathToFileURL(scriptPath).href);
    if (
        typeof mod !== 'object' ||
        mod === null ||
        !('annotatePure' in mod) ||
        !('annotateLib' in mod) ||
        typeof mod.annotatePure !== 'function' ||
        typeof mod.annotateLib !== 'function'
    ) {
        throw new Error('scripts/annotate-pure.mjs does not export annotatePure and annotateLib');
    }
    const { annotatePure, annotateLib } = mod;
    return {
        annotatePure: (source, fileName) =>
            Reflect.apply(annotatePure, undefined, [source, fileName]) as Annotated,
        annotateLib: (libDir, packageDir) =>
            Reflect.apply(annotateLib, undefined, [libDir, packageDir]) as LibReport,
    };
}

/* Two copies of the published build, as prepack makes it: `plain` (tsc only) and `marked` (tsc, then the step). Each
 * sits in a folder with the repo's node_modules beside it, so zod and the rest resolve as they do for a plugin. */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pure-'));
const plain = path.join(root, 'plain');
const marked = path.join(root, 'marked');
let report: LibReport = { files: 0, marked: [], skipped: [] };
let secondRun: LibReport = { files: 0, marked: [], skipped: [] };
let script: Script;

beforeAll(async () => {
    script = await loadScript();
    fs.symlinkSync(repoModules, path.join(root, 'node_modules'), 'dir');
    const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
    const compiled = spawnSync(
        process.execPath,
        [
            tsc,
            '-p',
            path.join(sdkDir, 'tsconfig.publish.json'),
            '--outDir',
            path.join(plain, 'lib'),
        ],
        { cwd: sdkDir, encoding: 'utf8' },
    );
    guard(compiled.status === 0, () => `tsc failed: ${compiled.stdout}`);
    fs.cpSync(path.join(plain, 'lib'), path.join(marked, 'lib'), { recursive: true });
    fs.copyFileSync(path.join(sdkDir, 'package.json'), path.join(marked, 'package.json'));
    report = script.annotateLib(path.join(marked, 'lib'));
    secondRun = script.annotateLib(path.join(marked, 'lib'));
}, 120_000);

afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

async function indexOf(dir: string): Promise<Record<string, unknown>> {
    const mod: unknown = await import(pathToFileURL(path.join(dir, 'lib', 'index.js')).href);
    if (typeof mod !== 'object' || mod === null) throw new Error('the built index did not load');
    return Object.fromEntries(Object.entries(mod));
}

/* The bytes of zod a bundle of each one-import fixture holds (0 when the bundler drops it all). One esbuild call
 * builds them all, each its own bundle, so the parsed files are shared: one call a name took two minutes. */
async function zodBytesForEach(dir: string, exportNames: string[]): Promise<Map<string, number>> {
    const entry = path.join(dir, 'lib', 'index.js');
    const fixtures = path.join(dir, 'fixtures');
    fs.rmSync(fixtures, { recursive: true, force: true });
    fs.mkdirSync(fixtures);
    const files = exportNames.map((name, position) => {
        const file = path.join(fixtures, `${position}.js`);
        fs.writeFileSync(
            file,
            `import { ${name} } from ${JSON.stringify(entry)};\nglobalThis.keep = ${name};\n`,
        );
        return file;
    });
    const built = await build({
        entryPoints: files,
        outdir: path.join(dir, 'bundles'),
        bundle: true,
        write: false,
        metafile: true,
        format: 'esm',
        platform: 'neutral',
        mainFields: ['module', 'main'],
        logLevel: 'silent',
    });
    const sizes = new Map<string, number>();
    for (const output of Object.values(built.metafile.outputs)) {
        let bytes = 0;
        for (const [file, input] of Object.entries(output.inputs)) {
            if (/node_modules\/zod\//.test(file)) bytes += input.bytesInOutput;
        }
        const fixture = output.entryPoint ?? '';
        const position = Number(path.basename(fixture, '.js'));
        const name = exportNames[position];
        if (name === undefined) throw new Error(`no export for the bundle of ${fixture}`);
        sizes.set(name, bytes);
    }
    expect(sizes.size).toBe(exportNames.length);
    return sizes;
}

async function zodBytesFor(dir: string, exportName: string): Promise<number> {
    const sizes = await zodBytesForEach(dir, [exportName]);
    return sizes.get(exportName) ?? -1;
}

/* Each of these runs a schema when it is called (it parses with one, reads one, or builds one), so a plugin that
 * calls it needs zod. Not a missing mark: the mark cannot help a function whose body uses the library. */
const NEEDS_ZOD: Record<string, string> = {
    boundedId: 'returns a zod string schema',
    boundedText: 'returns a zod string schema',
    boundedRecord: 'returns a zod record schema',
    plainText: 'returns a zod string schema with a refinement',
    schemaPathShape: 'walks a zod schema to say where a path leads',
    checkCatalogue: 'parses the catalogue with CatalogueSchema',
    fileFromSupport: 'parses the support file with SupportFileSchema',
    parseSupportFile: 'parses the support file with SupportFileSchema',
    parseGameSupportReadme: 'parses the block with GameSupportSchema',
    isValidAssetOutput: 'parses the output with AssetOutputSchema',
    builtAssetProblems: 'checks each output with isValidAssetOutput',
    usesRetiredPinFields: 'parses with RawPinsSchema',
    diffGameState: 'reads the keys of GameStateSchema to know the fields to compare',
    compareVersions: 'parses both versions with PluginVersionSchema',
    minSdkProblem: 'compares versions with compareVersions',
    minSdkProblemOfRaw: 'compares versions with compareVersions',
    shownAuthor: 'parses the credit text with a credit schema',
    shownCredits: 'parses each credit with PluginCreditSchema',
    worksWhere: 'reads ProgramSystemSchema.enum at run time',
    countFullList: 'parses each list with RowsSchema (game-support/full-count/count-lists)',
};

describe('the sdk build marks its schemas pure (TEMPLATE-38..41)', () => {
    it('TEMPLATE-38: a top-level schema is wrapped as a pure call with no arguments', () => {
        const source = fs.readFileSync(path.join(marked, 'lib', 'condition.js'), 'utf8');
        expect(source).toContain(
            'export const ConditionSchema = /* @__PURE__ */ (() => (buildConditionSchema(false)))();',
        );
        expect(report.marked.length).toBeGreaterThan(300);
        expect(report.files).toBeGreaterThan(60);
    });

    it('TEMPLATE-38: prepack runs the step after tsc, and the step is a script in the package', () => {
        const pkg: unknown = JSON.parse(fs.readFileSync(path.join(sdkDir, 'package.json'), 'utf8'));
        const scripts =
            typeof pkg === 'object' && pkg !== null && 'scripts' in pkg ? pkg.scripts : null;
        const line =
            typeof scripts === 'object' && scripts !== null && 'prepack' in scripts
                ? String(scripts.prepack)
                : '';
        expect(line.indexOf('tsc')).toBeGreaterThan(0);
        expect(line.indexOf('scripts/annotate-pure.mjs')).toBeGreaterThan(line.indexOf('tsc'));
    });

    it('TEMPLATE-39: a bundle of one function of the index holds no zod, but for the named exceptions', async () => {
        const index = await indexOf(marked);
        const functionNames = Object.keys(index)
            .filter(name => typeof index[name] === 'function')
            .sort();
        expect(functionNames.length).toBeGreaterThan(300);
        const sizes = await zodBytesForEach(marked, functionNames);
        const carrying = functionNames.filter(name => (sizes.get(name) ?? 0) > 0);
        expect(carrying).toEqual(Object.keys(NEEDS_ZOD).sort());
        for (const [name, why] of Object.entries(NEEDS_ZOD)) {
            expect(why.length, name).toBeGreaterThan(10);
        }
    }, 180_000);

    it('TEMPLATE-39: without the step the same bundle of a function with no schema holds all of zod', async () => {
        const bytes = await zodBytesFor(plain, 'isPlaced');
        expect(bytes).toBeGreaterThan(100_000);
        expect(await zodBytesFor(marked, 'isPlaced')).toBe(0);
    });

    it('TEMPLATE-40: the marked build gives the verdict and the issues the plain build gives', async () => {
        const plainIndex = await indexOf(plain);
        const markedIndex = await indexOf(marked);
        const catalogue = {
            items: [],
            counters: [],
            flagSets: ['flags'],
            chips: [],
            pinRules: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
        };
        const mission = { id: 'intro', title: 'Intro', group: 'main', done: { has: 'key' } };
        const manifest = {
            schemaVersion: 1,
            gameId: 'game',
            requiresStateSchema: 1,
            title: 'Game',
            capabilities: [],
            locations: {},
            items: {},
        };
        const table: Array<{ schema: string; input: unknown; good: boolean; custom?: true }> = [
            { schema: 'ConditionSchema', input: { has: 'key' }, good: true },
            {
                schema: 'ConditionSchema',
                input: { bit: { set: 's', index: 0, mask: 255 } },
                good: true,
            },
            {
                schema: 'ConditionSchema',
                input: { bit: { set: 's', index: 0, mask: 256 } },
                good: false,
            },
            { schema: 'ConditionSchema', input: { has: '' }, good: false },
            { schema: 'ConditionSchema', input: { has: 'key', flag: 'f' }, good: false },
            { schema: 'ConditionSchema', input: { ref: 'named' }, good: false, custom: true },
            { schema: 'PackConditionSchema', input: { ref: 'named' }, good: true },
            { schema: 'PackConditionSchema', input: { ref: '' }, good: false },
            { schema: 'CatalogueSchema', input: catalogue, good: true },
            { schema: 'CatalogueSchema', input: { ...catalogue, extra: 1 }, good: false },
            { schema: 'CatalogueSchema', input: { ...catalogue, chips: undefined }, good: false },
            { schema: 'CatalogueSchema', input: { ...catalogue, missions: [mission] }, good: true },
            {
                schema: 'CatalogueSchema',
                input: { ...catalogue, missions: [{ ...mission, title: '' }] },
                good: false,
            },
            {
                schema: 'CatalogueSchema',
                input: { ...catalogue, missions: [{ ...mission, done: { ref: 'named' } }] },
                good: true,
            },
            {
                schema: 'CatalogueSchema',
                input: {
                    ...catalogue,
                    conditions: { named: { has: 'key' } },
                    missions: [{ ...mission, done: { ref: 'named' } }],
                },
                good: true,
            },
            { schema: 'GameManifestSchema', input: manifest, good: true },
            { schema: 'GameManifestSchema', input: { ...manifest, schemaVersion: 2 }, good: false },
            {
                schema: 'GameManifestSchema',
                input: { ...manifest, capabilities: ['nope'] },
                good: false,
            },
            {
                schema: 'GameManifestSchema',
                input: {
                    ...manifest,
                    locations: {
                        place: {
                            name: 'Place',
                            objectives: [{ id: 'o', label: 'O', completedBy: { ref: 'named' } }],
                        },
                    },
                },
                good: false,
                custom: true,
            },
            { schema: 'PluginVersionSchema', input: '1.2.3', good: true },
            { schema: 'PluginVersionSchema', input: '1.2', good: false },
            { schema: 'PluginVersionSchema', input: '1.2.3.4', good: false },
        ];
        function verdict(index: Record<string, unknown>, schema: string, input: unknown): unknown {
            const found = index[schema];
            if (typeof found !== 'object' || found === null || !('safeParse' in found)) {
                throw new Error(`${schema} is not a schema`);
            }
            const { safeParse } = found;
            if (typeof safeParse !== 'function') throw new Error(`${schema} has no safeParse`);
            const result: unknown = Reflect.apply(safeParse, found, [input]);
            if (typeof result !== 'object' || result === null || !('success' in result)) {
                throw new Error(`${schema} gave no verdict`);
            }
            if (result.success === true)
                return { success: true, data: 'data' in result ? result.data : null };
            const error = 'error' in result ? result.error : null;
            const issues =
                typeof error === 'object' && error !== null && 'issues' in error
                    ? error.issues
                    : [];
            return { success: false, issues };
        }
        for (const row of table) {
            const fromPlain = verdict(plainIndex, row.schema, row.input);
            const fromMarked = verdict(markedIndex, row.schema, row.input);
            expect(fromMarked, `${row.schema} ${JSON.stringify(row.input)}`).toEqual(fromPlain);
            expect(
                typeof fromPlain === 'object' && fromPlain !== null && 'success' in fromPlain
                    ? fromPlain.success
                    : null,
                `${row.schema} ${JSON.stringify(row.input)}`,
            ).toBe(row.good);
        }
        /* the refinements are among the failures: their issues are `custom`, and the same in both builds */
        const refined = table.filter(row => row.custom === true);
        expect(refined.length).toBe(2);
        for (const row of refined) {
            const failure = JSON.stringify(verdict(markedIndex, row.schema, row.input));
            expect(failure, row.schema).toContain('"code":"custom"');
        }
    });

    it('TEMPLATE-41: a second run changes no file and marks nothing', () => {
        expect(secondRun.files).toBe(0);
        expect(secondRun.marked).toEqual([]);
        const source = 'import { z } from "zod";\nexport const A = z.string();\n';
        const once = script.annotatePure(source);
        expect(once.marked.map(item => item.name)).toEqual(['A']);
        const twice = script.annotatePure(once.output);
        expect(twice.output).toBe(once.output);
        expect(twice.marked).toEqual([]);
    });

    it('TEMPLATE-41: it marks only a chain that starts at zod or a schema, and names each call it leaves alone', () => {
        const source = [
            'import { z } from "zod";',
            'import { readFileSync } from "node:fs";',
            'import other from "some-package";',
            'import { record } from "some-log";',
            'import { own, OtherSchema } from "./own.js";',
            'import { Plain as Aliased } from "./own.js";',
            'export const list = [];',
            'list.push("x");',
            'export const pushed = list.push("y");',
            'export const registered = register("a");',
            'export const table = new Map();',
            'fill(table);',
            'export const filled = fill(table);',
            'export const Fresh = new Set([1]);',
            'export const Waited = await load();',
            'export const Now = (() => { register(); return 1; })();',
            'export const NowArrow = (function () { register(); return 1; })();',
            'export const Text = readFileSync("x");',
            'export const Made = other.make();',
            'export const InArgs = z.object({ id: (() => register())() });',
            'export const ArgEffect = z.object({ id: register("b") });',
            'export const NewInArgs = z.array(new Set());',
            'export const Plain = 5;',
            'export const List = ["a", "b"];',
            'export const Later = () => z.string();',
            'export const Klass = class { static made = z.string(); };',
            'export const Schema = z.string().min(1);',
            'export const Shape = { id: z.string() };',
            'export const Own = own(3);',
            'export const FromOther = OtherSchema.extend({ a: z.string() });',
            'export const FromBuilder = boundedId().optional();',
            'export const Derived = Schema.optional();',
            'export const Copy = Schema;',
            'export const Copied = Copy.optional();',
            'export const ViaAlias = Aliased.optional();',
            'export const logged = record("loaded");',
            'export const parts = [z.number()];',
            'export const grown = parts.push(z.number());',
            '',
        ].join('\n');
        const result = script.annotatePure(source);
        expect(result.marked.map(item => item.name)).toEqual([
            'Schema',
            'Shape',
            'FromOther',
            'FromBuilder',
            'Derived',
            'Copied',
            'parts',
        ]);
        expect(result.skipped).toEqual([
            { name: 'pushed', why: 'not a schema call: list' },
            { name: 'registered', why: 'not a schema call: register' },
            { name: 'table', why: 'new' },
            { name: 'filled', why: 'not a schema call: fill' },
            { name: 'Fresh', why: 'new' },
            { name: 'Waited', why: 'await' },
            { name: 'Now', why: 'iife' },
            { name: 'NowArrow', why: 'iife' },
            { name: 'Text', why: 'not a schema call: readFileSync' },
            { name: 'Made', why: 'not a schema call: other' },
            { name: 'InArgs', why: 'iife' },
            { name: 'ArgEffect', why: 'not a schema call: register' },
            { name: 'NewInArgs', why: 'new' },
            { name: 'Own', why: 'not a schema call: own' },
            { name: 'ViaAlias', why: 'not a schema call: Aliased' },
            { name: 'logged', why: 'not a schema call: record' },
            { name: 'grown', why: 'not a schema call: parts' },
        ]);
        const kept = result.output.split('\n').filter(line => !line.includes('@__PURE__'));
        /* statements that are calls, and every initialiser skipped, come out as they went in */
        for (const line of ['list.push("x");', 'fill(table);', 'export const Plain = 5;']) {
            expect(kept).toContain(line);
        }
        expect(result.output).toContain('export const pushed = list.push("y");');
        expect(result.output).toContain('export const Later = () => z.string();');
        expect(result.output).toContain('export const Copy = Schema;');
        expect(result.output).toContain('export const logged = record("loaded");');
        expect(result.output).toContain('export const grown = parts.push(z.number());');
        expect(result.output).toContain(
            'export const Schema = /* @__PURE__ */ (() => (z.string().min(1)))();',
        );
        expect(result.output).toContain(
            'export const Shape = /* @__PURE__ */ (() => ({ id: z.string() }))();',
        );
    });

    it('TEMPLATE-41: bundled, what a file does at load stays and an unused schema goes with its zod', async () => {
        const dir = path.join(root, 'effects');
        fs.mkdirSync(dir, { recursive: true });
        fs.symlinkSync(repoModules, path.join(dir, 'node_modules'), 'dir');
        const source = [
            "import { z } from 'zod';",
            'export const list = [];',
            'list.push("pushed-at-load");',
            'export function register(name) { list.push(name); return name; }',
            'export const registered = register("registered-at-load");',
            'export const table = new Map();',
            'function fill(map) { map.set("k", "filled-at-load"); return map; }',
            'fill(table);',
            'export const Unused = z.object({ word: z.string().refine(value => value !== "refused-word") });',
            'export function plain() { return list.length + table.size; }',
            '',
        ].join('\n');
        const marked = script.annotatePure(source);
        expect(marked.marked.map(item => item.name)).toEqual(['Unused']);
        fs.writeFileSync(path.join(dir, 'fixture.js'), marked.output);
        const bundleOf = async (contents: string) => {
            const built = await build({
                stdin: { contents, resolveDir: dir },
                bundle: true,
                write: false,
                format: 'esm',
                platform: 'neutral',
                mainFields: ['module', 'main'],
                logLevel: 'silent',
            });
            return built.outputFiles.map(file => file.text).join('');
        };
        const plainOnly = await bundleOf(
            "import { plain } from './fixture.js'; globalThis.keep = plain;",
        );
        expect(plainOnly).toContain('pushed-at-load');
        expect(plainOnly).toContain('registered-at-load');
        expect(plainOnly).toContain('filled-at-load');
        expect(plainOnly).not.toContain('refused-word');
        expect(plainOnly).not.toContain('ZodType');
        const withSchema = await bundleOf(
            "import { Unused } from './fixture.js'; globalThis.keep = Unused.safeParse({ word: 'refused-word' });",
        );
        expect(withSchema).toContain('refused-word');
        expect(withSchema).toContain('ZodType');
    });

    it('TEMPLATE-41: the type files and the file list of the published lib are the unmarked build, and no map is made', () => {
        const list = (dir: string): string[] =>
            fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort();
        const plainFiles = list(path.join(plain, 'lib'));
        expect(list(path.join(marked, 'lib'))).toEqual(plainFiles);
        expect(plainFiles.some(file => file.endsWith('.map'))).toBe(false);
        const declarations = plainFiles.filter(file => file.endsWith('.d.ts'));
        expect(declarations.length).toBeGreaterThan(100);
        for (const file of declarations) {
            expect(fs.readFileSync(path.join(marked, 'lib', file), 'utf8'), file).toBe(
                fs.readFileSync(path.join(plain, 'lib', file), 'utf8'),
            );
        }
    });

    it('TEMPLATE-41: in the built lib the initialisers it left alone are exactly these, each with its reason', () => {
        const news = [
            'count-repeats.js:VITAL_ROLES',
            'floorplan-strokes.js:FILL_INK_HEX',
            'game-support/icons.js:PICTURE_ICONS',
            'game-support/support-features-schema.js:OLD_LIST',
            'game-support/support-proof.js:SHOWN_BY_PACK',
            'game-support/support-text.js:SPEC_ID',
            'host/load-watch.js:STOPPED_ENGINES',
            'host/overlap.js:STOP_WORDS',
            'host/plugin-registry.js:SVG_TAGS',
            'host/quickjs-guest-core.js:DISABLING_KINDS',
            'never-read.js:NAMES',
            'plugin-package/manifest.js:OWN_PLACES',
            'plugin/sandbox-guest.js:inputs',
            'state/state-diff.js:COMPARED_SEPARATELY',
        ].map(entry => `${entry}:new`);
        /* lists and drawings of the pads: no zod in them, so nothing to gain, and not ours to vouch for */
        const notSchemas = [
            'game-folders.js:NEVER_IN_HOME:STEAM_INSTALLS_IN_HOME',
            'game-support/full-list/full-list.js:FULL_FEATURE_IDS:FULL_FEATURE_LIST',
            'game-support/full-list/items.js:ITEMS:share',
            'game-support/full-list/look-manual-chat.js:LOOK_MANUAL_CHAT:share',
            'game-support/full-list/map-ground.js:MAP_GROUND:share',
            'game-support/full-list/map-marks.js:MAP_MARKS:share',
            'game-support/full-list/missions.js:MISSIONS:share',
            'game-support/full-list/not-in-game.js:REASONS:Object',
            'game-support/support-features-schema.js:APP_GIVEN:Object',
            'game-support/support-features.js:FEATURE_LIST:map',
            'game-support/support-features.js:FEATURE_IDS:FEATURE_LIST',
            'game-support/support-features.js:APP_GIVES_IDS:FEATURE_LIST',
            'game-support/support-features.js:IDS_NOT_READ_FROM_PACK:FEATURE_LIST',
            'pads/dreamcast.js:DREAMCAST_PAD:crossPath',
            'pads/gamecube.js:GAMECUBE_PAD:crossPath',
            'pads/n64.js:N64_PAD:crossPath',
            'pads/ps.js:PS_PAD:crossPath',
            'pads/snes.js:SNES_PAD:crossPath',
            'pads/xbox.js:XBOX_PAD:crossPath',
        ].map(entry => entry.replace(/^([^:]+:[^:]+):(.+)$/, '$1:not a schema call: $2'));
        const skipped = report.skipped.map(item => `${item.file}:${item.name}:${item.why}`).sort();
        expect(skipped).toEqual([...news, ...notSchemas].sort());
    });

    it('TEMPLATE-41: the calls it vouches for, beside zod and the package schemas, are these', () => {
        const roots = new Set(report.marked.map(item => item.root));
        const others = [...roots]
            .filter(name => name !== 'z' && !/^[A-Z]\w*(Schema|Shape)$/.test(String(name)))
            .sort();
        /* the builders (SCHEMA_BUILDERS in the script) do nothing but build a schema; `literal` is an object or array
         * written out around such calls. Those nested in an argument are vetted the same way, and not listed here. */
        expect(others).toEqual(['buildConditionSchema', 'literal', 'record', 'supportShape']);
    });

    it('TEMPLATE-42: a plugin built by buildPlugin from the marked lib is the same plugin, without the zod it never used', async () => {
        const manifest = {
            id: 'demo',
            name: 'Demo',
            version: '0.1.0',
            sdkApi: 5,
            minSdk: '0.63.0',
            games: [
                {
                    id: 'a',
                    title: 'a',
                    builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
                },
            ],
        };
        const code = [
            "import { themeFromSeeds, findNextStep, walkthroughReach, type GamePack } from '@mabelguide/sdk';",
            "import type { PluginModule } from '@mabelguide/sdk/plugin';",
            "const pack: GamePack = { id: 'a', title: 'a', world: { unitsPerMeter: 1 },",
            "    theme: themeFromSeeds({ base: '#101826', accent: '#f2b84b', page: ['#b4c4e0', '#7a8eb4'] }),",
            '    catalogue: { items: [], counters: [], flagSets: [], inventoryLayouts: [], missions: [],',
            '        collectibles: [], reference: [], chips: [], pinRules: [] },',
            "    describeState: () => ['the whole text of a', String(typeof findNextStep), String(typeof walkthroughReach)] };",
            'const source = {',
            "    gameId: 'a', stateSchemaVersion: 2, capabilities: [],",
            "    supportedBuildIds: new Map([['abc', { region: 'us' }]]), executableHints: ['a.exe'],",
            '    createSession: () => null };',
            "const plugin: PluginModule = { id: 'demo', packs: [pack], sources: [source] };",
            'export default plugin;',
            '',
        ].join('\n');
        const built = async (dir: string) => {
            const src = path.join(root, `plugin-${path.basename(dir)}`);
            fs.mkdirSync(src, { recursive: true });
            fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(manifest));
            fs.writeFileSync(path.join(src, 'live.ts'), code);
            const out = path.join(root, `dist-${path.basename(dir)}`);
            const result = await buildPlugin({
                srcDir: src,
                outDir: out,
                testedWith: ['2.3.0'],
                alias: {
                    '@mabelguide/sdk/plugin': path.join(dir, 'lib', 'plugin', 'index.js'),
                    '@mabelguide/sdk': path.join(dir, 'lib', 'index.js'),
                },
            });
            return { result, live: fs.readFileSync(path.join(out, 'live.js'), 'utf8') };
        };
        const before = await built(plain);
        const after = await built(marked);
        expect(before.live).toContain('ZodType');
        expect(after.live).not.toContain('ZodType');
        expect(after.live.length).toBeLessThan(before.live.length - 100_000);
        expect(after.live).toContain('the whole text of a');
        /* what the plugin describes: the manifest the build made, but for the hash of its code */
        const { code: codeBefore, ...restBefore } = before.result;
        const { code: codeAfter, ...restAfter } = after.result;
        expect(restAfter).toEqual(restBefore);
        expect(codeAfter).not.toEqual(codeBefore);
    }, 120_000);

    it('TEMPLATE-41: a file the package lists in sideEffects is not touched', () => {
        const plainSource = fs.readFileSync(
            path.join(plain, 'lib', 'host', 'wasm-host.js'),
            'utf8',
        );
        const markedSource = fs.readFileSync(
            path.join(marked, 'lib', 'host', 'wasm-host.js'),
            'utf8',
        );
        expect(markedSource).toBe(plainSource);
        expect(markedSource).not.toContain('@__PURE__');
    });
});
