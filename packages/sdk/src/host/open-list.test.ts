import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SAMPLE_PACK } from '../game-support/testing/sample-game.js';
import type { SupportFile } from '../game-support/support-file.js';
import { sampleFile } from '../game-support/testing/sample-file.js';
import { SDK_API } from '../plugin-package/manifest.js';
import { readBuiltGame } from './built-game.js';
import { openLists } from './open-list.js';

/* `mabel-plugin open-list` on a built plugin and a folder of built maps (SUPPORT-52). */

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(files: Record<string, unknown>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-open-list-'));
    dirs.push(dir);
    for (const [name, content] of Object.entries(files)) {
        const file = path.join(dir, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    }
    return dir;
}

const pack = {
    ...SAMPLE_PACK,
    catalogue: { ...SAMPLE_PACK.catalogue, reference: [] },
    theme: { logo: 'logo' },
};
const builtPlugin = () => {
    const description = JSON.stringify({ id: 'sample', packs: [pack], sources: [] });
    const code = `globalThis.__gs = { describe: () => ${JSON.stringify(description)} };\n`;
    return folder({
        'live.js': code,
        'manifest.json': {
            id: 'sample',
            name: 'Sample',
            version: '1.0.0',
            sdkApi: SDK_API,
            testedWith: ['9.9.9'],
            code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
            games: [{ id: 'sample-game', title: 'Sample Game' }],
        },
    });
};
const maps = (icons: string[]) =>
    folder({
        'sample-game/manifest.json': { schemaVersion: 1, gameId: 'sample-game', locations: {} },
        'sample-game/assets-manifest.json': { icons, actors: [] },
        'sample-game/notes/foes.json': { schemaVersion: 1, actors: { imp: { name: 'Imp' } } },
    });
const run = ({
    record = sampleFile(),
    ...more
}: { record?: SupportFile; mapsDir?: string; game?: string } = {}) =>
    openLists({
        gamesDir: folder({ 'sample-game/support.json': record }),
        builtDir: builtPlugin(),
        log: () => undefined,
        now: () => 0,
        ...more,
    });
const textOf = async (more?: Parameters<typeof run>[0]) => {
    const result = await run(more);
    return 'problem' in result ? `refused: ${result.problem}` : result.lines.join('\n');
};

describe('open-list', () => {
    it('SUPPORT-52: counts the built maps when it is given them', async () => {
        const text = await textOf({ mapsDir: maps(['logo']) });
        expect(text).toMatch(/\(look\.logo\).*\n.*\n\s+can be answered "yes"/);
        expect(text).not.toContain('No built maps');
        expect(await textOf({ mapsDir: maps([]) })).toMatch(
            /\(look\.logo\).*\n.*\n\s+can be answered "no"/,
        );
    });

    it('SUPPORT-52: says so when there are no built maps, and counts nothing that needs them', async () => {
        const text = await textOf();
        expect(text).toContain('No built maps were given');
        expect(text).toMatch(/\(look\.logo\): not answered\n.*\n(?!.*can be answered)/);
    });

    it('SUPPORT-52: names a mark that is higher than the code finds, which no open feature shows', async () => {
        const base = sampleFile();
        const logo = { state: 'yes' as const, seen: 'a run' };
        const record = { ...base, features: { ...base.features, 'look.logo': logo } };
        const text = await textOf({ record, mapsDir: maps([]) });
        expect(text).toContain('Marked higher than the code finds:\n  look.logo is "yes"');
        expect(await textOf({ record, mapsDir: maps(['logo']) })).not.toContain('look.logo is');
    });

    it('SUPPORT-52: a game the plugin lacks is a refusal', async () => {
        expect(await textOf({ game: 'other' })).toContain(
            'refused: the plugin has no game "other"',
        );
    });

    it('SUPPORT-50: reads a build with its enemy list, and refuses a folder that is no build', () => {
        const dir = path.join(maps(['logo']), 'sample-game');
        const built = readBuiltGame(dir, { actorNotes: { file: 'notes/foes.json' } });
        expect(Object.keys(built.actorNotes ?? {})).toEqual(['imp']);
        expect(readBuiltGame(dir, {}).actorNotes).toBeNull();
        expect(() => readBuiltGame(folder({}), {})).toThrow('manifest.json');
    });
});
