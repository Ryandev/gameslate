import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { schemaUseProblems } from '../../build/live-schemas.mjs';

/* TEMPLATE-29 and TEMPLATE-30: what a plugin's live.js holds (build/live-schemas.mjs, and `sideEffects`
 * in packages/sdk/package.json). */
const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@mabelguide/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@mabelguide/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
};
const lines = (...l: string[]) => l.join('\n');

describe('schemaUseProblems', () => {
    it.each([
        ['a named import', "import { CatalogueSchema } from '@mabelguide/sdk';", 'CatalogueSchema'],
        [
            'a renamed import',
            "import { CatalogueSchema as C } from '@mabelguide/sdk';",
            'CatalogueSchema',
        ],
        [
            'one among others',
            "import { guard, type GameState, GameStateSchema } from '@mabelguide/sdk';",
            'GameStateSchema',
        ],
        ['a re-export', "export { PackDataSchema } from '@mabelguide/sdk';", 'PackDataSchema'],
        [
            'a member of a namespace import',
            lines("import * as sdk from '@mabelguide/sdk';", 'sdk.CatalogueSchema.parse(x);'),
            'CatalogueSchema',
        ],
    ])('names %s', (_, text, name) => {
        const problems = schemaUseProblems('plugin/x.ts', text);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain(`plugin/x.ts:`);
        expect(problems[0]).toContain(name);
    });

    it.each([
        ['a type import', "import type { CatalogueSchema } from '@mabelguide/sdk';"],
        ['a type specifier', "import { type CatalogueSchema, guard } from '@mabelguide/sdk';"],
        ['a function', "import { guard, themeFromSeeds } from '@mabelguide/sdk';"],
        ['a name that only ends like one', "import { SchemaVersion } from '@mabelguide/sdk';"],
        ['a schema of another package', "import { PlaceSchema } from './schemas';"],
        ['zod itself', "import { z } from 'zod';"],
        [
            'a type read off a namespace',
            "import * as sdk from '@mabelguide/sdk';\nlet x: sdk.Catalogue;",
        ],
    ])('lets %s through', (_, text) => {
        expect(schemaUseProblems('plugin/x.ts', text)).toEqual([]);
    });
});

/* Each case bundles a small plugin with esbuild (spread-limit.test.ts: past vitest's 5 s default in a
 * loaded full check). The budget isn't what these test. */
const BUILD_BUDGET_MS = 30_000;

describe('a plugin build and the live bundle', { timeout: BUILD_BUDGET_MS }, () => {
    const LIVE = lines(
        "import { themeFromSeeds, type GamePack } from '@mabelguide/sdk';",
        "import type { PluginModule } from '@mabelguide/sdk/plugin';",
        "import { extra } from './extra';",
        "const pack: GamePack = { id: 'demo-game', title: 'Demo', world: { unitsPerMeter: 1 },",
        "    theme: themeFromSeeds({ base: '#101826', accent: '#f2b84b', page: ['#b4c4e0', '#7a8eb4'] }),",
        '    catalogue: { items: [], counters: [], flagSets: [], inventoryLayouts: [], missions: [],',
        '        collectibles: [], reference: [], chips: [], pinRules: [] },',
        '    describeState: () => [extra] };',
        'const plugin: PluginModule = { id: `demo`, packs: [pack], sources: [] };',
        'export default plugin;',
    );

    async function build(extra: string, files: Record<string, string> = {}) {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-live-'));
        const src = path.join(root, 'plugin');
        fs.mkdirSync(src);
        fs.writeFileSync(
            path.join(src, 'manifest.json'),
            JSON.stringify({ id: 'demo', version: '0.1.0' }),
        );
        fs.writeFileSync(path.join(src, 'live.ts'), LIVE);
        fs.writeFileSync(path.join(src, 'extra.ts'), extra);
        for (const [file, text] of Object.entries(files))
            fs.writeFileSync(path.join(src, file), text);
        const out = path.join(root, 'dist');
        const built = await buildPlugin({ srcDir: src, outDir: out, testedWith: ['2.3.0'], alias });
        return { built, live: fs.readFileSync(path.join(out, 'live.js'), 'utf8') };
    }

    it('holds none of the sdk the guest never reaches (TEMPLATE-29)', async () => {
        const { live } = await build("export const extra = 'x';");
        /* a schema of a module the guest and the pack never import: only a package that is not
         * marked free of side effects drags it in, whole, to be built inside the sandbox */
        expect(live).not.toContain('PairingViewSchema');
        expect(live).not.toContain('UpdateStatusSchema');
        /* what the guest does run stays */
        expect(live).toContain('SandboxMemoryInfoSchema');
    });

    it('refuses an sdk schema its own code imports, naming the file and the import (TEMPLATE-30)', async () => {
        await expect(
            build(
                lines(
                    "import { CatalogueSchema } from '@mabelguide/sdk';",
                    'export const extra = String(CatalogueSchema.safeParse({}).success);',
                ),
            ),
        ).rejects.toThrow(/plugin\/extra\.ts:1: CatalogueSchema/);
    });

    it('builds a plugin that imports only types and functions (TEMPLATE-30)', async () => {
        const { built } = await build(
            lines(
                "import { guard, type Catalogue } from '@mabelguide/sdk';",
                'const none: Catalogue | undefined = undefined;',
                'guard(none === undefined, `no catalogue`);',
                "export const extra = 'x';",
            ),
        );
        expect(built.id).toBe('demo');
    });

    it('builds a plugin whose assets.ts imports a schema: only live.js is checked (TEMPLATE-30)', async () => {
        const { built } = await build("export const extra = 'x';", {
            'assets.ts': lines(
                "import { CatalogueSchema } from '@mabelguide/sdk';",
                'export default { id: `demo`, extractors: new Map(), ok: CatalogueSchema.safeParse({}).success };',
            ),
        });
        expect(built.id).toBe('demo');
    });
});
