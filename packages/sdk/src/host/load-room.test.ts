import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PluginManifestSchema, SDK_API } from '../plugin-package/manifest.js';
import { loadRoom } from './load-room.js';
import { byGamePlugin, describing, pack, source } from './testing/by-game-plugin.js';
import { stillClock } from './testing/still-clock.js';
import { validatePlugin } from './validate.js';

/* A plugin that takes nearly all it is given to open is refused by `validate` (PLUGINLOAD-35).
 * Every open makes an engine and fills it: the timeout leaves room for a busy machine. */
const ROOM_MS = 120_000;

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function pluginHolding(top: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-load-room-'));
    dirs.push(dir);
    const described = JSON.stringify({
        id: 'demo',
        packs: [{ ...pack('one'), panels: { map: false } }],
        sources: [source('one')],
    });
    const code = `${top}; globalThis.__gs = { describe: () => ${JSON.stringify(described)} };`;
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    const manifest = PluginManifestSchema.parse({
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
        games: [
            { id: 'one', title: 'One', builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }] },
        ],
    });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    return { dir, manifest };
}

/* pieces small enough for the engine's own limit, held to the end */
const holding = (...sizesMb: number[]) =>
    `globalThis.held = ${JSON.stringify(sizesMb)}.map(mb => new Uint8Array(mb * 1024 * 1024))`;

const validated = (dir: string) => validatePlugin(dir, { log: () => undefined, now: stillClock });

describe('PLUGINLOAD-35: the memory opening a plugin takes', () => {
    it(
        'PLUGINLOAD-35: past 85% of what the app gives is refused: how much, the limit, and what to do',
        async () => {
            const { dir } = pluginHolding(holding(21, 21, 21, 7));
            const { problems } = await validated(dir);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(
                /^memory: opening the plugin takes 7\d MB of memory\. The app gives it 80 MB, and validate wants at most 68 taken/,
            );
            expect(problems[0]).toContain('Give each game a file of its own');
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-35: one that leaves that much room is fine',
        async () => {
            const { dir } = pluginHolding(holding(21, 21, 5));
            expect((await validated(dir)).problems).toEqual([]);
        },
        ROOM_MS,
    );

    it(
        "PLUGINLOAD-35: a game's own file is held to its own, smaller share, and named",
        async () => {
            const full = { code: `${holding(15)}; ${describing('p', 'full')}` };
            const { dir, manifest } = byGamePlugin({ light: {}, full });
            dirs.push(dir);
            const { problems } = await loadRoom(dir, manifest);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(
                /^opening full takes 1[456] MB of memory for its own data\. The app gives it 16 MB, and validate wants at most 13 taken/,
            );
            expect(problems[0]).not.toContain('file of its own');
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-35: one the app refuses for its memory is told that, once',
        async () => {
            const { dir, manifest } = pluginHolding(holding(21, 21, 21, 21));
            expect(await loadRoom(dir, manifest)).toEqual({ problems: [], endless: [] });
            const { problems } = await validated(dir);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toContain('out of memory');
        },
        ROOM_MS,
    );

    /* on the real clock, as an author runs it: with one that stands still nothing ends such code */
    it(
        'PLUGINLOAD-35: code that never ends is told its time and nothing of memory, and validate ends',
        async () => {
            const { dir, manifest } = pluginHolding('while (true) {}');
            expect(await loadRoom(dir, manifest)).toEqual({ problems: [], endless: [] });
            const { problems } = await validatePlugin(dir, { log: () => undefined });
            expect(problems[0]).toMatch(
                /^load: .* steps, stopped there, as code that may never end/,
            );
            expect(problems.join()).not.toMatch(/memory: /);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-35: nor does code its engine cannot interrupt hold validate for good',
        async () => {
            const { dir } = pluginHolding(`/^(a+)+$/.test('a'.repeat(40) + 'b')`);
            const { problems } = await validatePlugin(dir, { log: () => undefined });
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(
                /^refused: demo: loading: interrupted\. .*regular expression/,
            );
        },
        ROOM_MS,
    );
});
