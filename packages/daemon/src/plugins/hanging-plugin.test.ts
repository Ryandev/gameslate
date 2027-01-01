import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineStopped, loadQuickJs, readPluginManifest } from '@mabelguide/sdk/host';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { loadRigPlugins, newRigRoot, rigMemory, writeRigPlugin } from '../testing/open-rig.js';
import { EnginePluginOpener } from './engine-opener.js';
import { inspectGamesForInstall } from './install-check.js';

/* A plugin whose code never ends, through the loader, the opener and the install check the daemon
 * uses, on the real clock (PLUGINLOAD-26): one the engine can't interrupt takes the 15 s of the wall's
 * clock (PLUGINLOAD-34), so there are few of them. */

/* two more ways for a file never to end */
const LONG_SEARCH = `const long = 'ab'.repeat(2_000_000); let found = 0;
    for (let i = 0; i < 9_000; i++) found += long.indexOf('bb');`;
const LONG_MATCH = `/^(a+)+$/.test('a'.repeat(40) + 'b');`;
const SLOW_LOOP = 'while (true) {}';
/* room for the plugins it stops one after another on a loaded machine; not a budget */
const ROOM_MS = 300_000;

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
function newRoot(): string {
    const root = newRigRoot();
    roots.push(root);
    return root;
}
const write = (root: string, id: string, top = '') =>
    writeRigPlugin(root, { id, game: `${id}-game`, code: { top } });
const reasonFor = (id: string) => `failed to load (${id}: loading: interrupted)`;

describe('PLUGINLOAD-26: a plugin whose code never ends', () => {
    it(
        'PLUGINLOAD-26: is refused as a slow one is, and every other plugin loads, at this start and the next',
        async () => {
            const root = newRoot();
            /* read in the order of their names: good ones before, between and after */
            write(root, 'a-good');
            write(root, 'b-search', LONG_SEARCH);
            write(root, 'c-good');
            write(root, 'd-loop', SLOW_LOOP);
            write(root, 'e-good');
            for (const start of ['this start', 'the next']) {
                const lines: string[] = [];
                const loaded = await loadRigPlugins(root, undefined, undefined, {
                    log: line => lines.push(line),
                });
                const ids = loaded.plugins.map(p => p.manifest.id);
                expect(ids, start).toEqual(['a-good', 'c-good', 'e-good']);
                /* what Settings lists, with the reason */
                expect(loaded.refused, start).toEqual(
                    ['b-search', 'd-loop'].map(id => ({
                        name: id,
                        version: '1.0.0',
                        reason: reasonFor(id),
                    })),
                );
                /* the log says which took long, so a slow start can be explained */
                const slow = lines.filter(line => line.includes('loading took')).join();
                expect(slow, start).toMatch(/b-search: loading took 1\d\.\d s/);
                expect(slow, start).not.toContain('good');
                /* the ones loaded before and after a stopped one both run */
                for (const source of loaded.sources)
                    expect(source.createSession(rigMemory())?.poll()?.locationId).toBe('here');
            }
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-26: that never ends only when it is opened for a game is not opened, and another is',
        async () => {
            const root = newRoot();
            const hangsFrom = Date.now() + 20_000;
            write(root, 'good');
            write(root, 'later', `if (Date.now() > ${hangsFrom}) ${LONG_MATCH}`);
            const loaded = await loadRigPlugins(root);
            expect(loaded.refused).toEqual([]);
            const engines: QuickJSWASMModule[] = [];
            const lines: string[] = [];
            /* no clock of the test's own: an open is watched as the daemon ships it */
            const opener = new EnginePluginOpener({
                loaded: () => loaded,
                log: line => lines.push(line),
                collect: () => undefined,
                makeEngine: async () => {
                    const engine = await loadQuickJs();
                    engines.push(engine);
                    return engine;
                },
            });
            await new Promise(resolve => setTimeout(resolve, hangsFrom - Date.now() + 1_000));
            expect(await opener.open('later')).toEqual({ success: false, kind: 'failed' });
            expect(engines.map(engineStopped)).toEqual([true]);
            expect(lines.join('\n')).toContain('later: loading: interrupted');
            /* such an open holds the daemon's thread, so the next waits longer than after another failure */
            const inAMinute = vi.spyOn(performance, 'now');
            const now = performance.now();
            inAMinute.mockReturnValue(now + 45_000);
            expect(await opener.open('later')).toEqual({ success: false, kind: 'failed' });
            inAMinute.mockRestore();
            expect(engines).toHaveLength(1);
            expect((await opener.open('good')).success).toBe(true);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-26: is refused by the install check, with the reason',
        async () => {
            const dir = write(newRoot(), 'demo', LONG_SEARCH);
            const read = readPluginManifest(dir);
            if ('problem' in read) throw new Error(read.problem);
            const checked = inspectGamesForInstall(await loadQuickJs(), dir, read.manifest, {
                coreVersion: '9.9.9',
                log: () => undefined,
                gameFolders: gameFolderRoots('/home/user', () => undefined),
            });
            await expect(checked).rejects.toThrow('demo: loading: interrupted');
        },
        ROOM_MS,
    );
});
