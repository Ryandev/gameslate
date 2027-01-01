import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginSandbox, readPluginManifest } from '@mabelguide/sdk/host';
import type * as SdkHost from '@mabelguide/sdk/host';
import { loadRigPlugins, newRigRoot, rigMemory, writeRigPlugin } from '../testing/open-rig.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { collectGarbage } from './collect-garbage.js';
import { inspectInOwnEngine } from './install-check.js';
import { disposeReplaced } from './loader.js';
import { SessionDoor } from './plugin-opener.js';

/* The engines a load makes (PLUGINLOAD-14): counted, and held here only weakly, so a test sees which
 * of them something still keeps. */
const memories = vi.hoisted((): Array<WeakRef<WebAssembly.Memory>> => []);
vi.mock('@mabelguide/sdk/host', async importOriginal => {
    const real = await importOriginal<typeof SdkHost>();
    const loadQuickJs: typeof real.loadQuickJs = async opts => {
        const engine = await real.loadQuickJs(opts);
        memories.push(new WeakRef(engine.getWasmMemory()));
        return engine;
    };
    return { ...real, loadQuickJs };
});

let root = '';
beforeEach(() => {
    root = newRigRoot();
    memories.length = 0;
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (id: string, top = '', version = '1.0.0') =>
    writeRigPlugin(root, { id, game: `${id}-game`, version, code: { top } });
const kept = () => memories.map(memory => memory.deref() !== undefined);

/* V8 frees what a collection found a moment after it, so it is asked until it has */
async function keptOnceCollected(expected: boolean[]): Promise<boolean[]> {
    for (let tries = 0; tries < 100; tries++) {
        collectGarbage();
        await new Promise(resolve => setTimeout(resolve, 20));
        if (JSON.stringify(kept()) === JSON.stringify(expected)) break;
    }
    return kept();
}

describe('PLUGINLOAD-14: the engines of a load', () => {
    it('PLUGINLOAD-14: each plugin has its own, and one that is refused keeps none', async () => {
        write('a-one');
        write('b-throws', "throw new Error('no');");
        write('c-two');
        const loaded = await loadRigPlugins(root);
        expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['a-one', 'c-two']);
        expect(memories).toHaveLength(3);
        expect(await keptOnceCollected([true, false, true])).toEqual([true, false, true]);
        for (const source of loaded.sources)
            expect(source.createSession(rigMemory())).not.toBeNull();
    });

    it('PLUGINLOAD-14: the engine its asset code was looked at in goes at once', async () => {
        const assets = "globalThis.__gsAssets = { games: () => ['demo-game'] };";
        writeRigPlugin(root, { assets });
        const loaded = await loadRigPlugins(root);
        expect([...loaded.assets.keys()]).toEqual(['demo-game']);
        expect(memories).toHaveLength(2);
        expect(await keptOnceCollected([false, true])).toEqual([false, true]);
    });

    it('PLUGINLOAD-14: a plugin that was replaced lets go of its own, and the others keep theirs', async () => {
        write('a-one');
        write('b-two');
        const first = await loadRigPlugins(root);
        write('b-two', '', '2.0.0');
        const next = await loadRigPlugins(root, first);
        disposeReplaced(first, next);
        first.plugins.length = first.sources.length = first.packs.length = 0;
        first.sandboxes.clear();
        expect(next.plugins.map(p => p.manifest.version)).toEqual(['1.0.0', '2.0.0']);
        expect(await keptOnceCollected([true, false, true])).toEqual([true, false, true]);
    });
});

describe('PLUGINLOAD-02: the daemon keeps no engine of a load', () => {
    it('PLUGINLOAD-02: every plugin is described and its engine goes at once; a reload makes one only for what changed', async () => {
        write('a-one');
        write('b-two');
        const first = await loadRigPlugins(root, undefined, new SessionDoor());
        expect(first.plugins.map(p => p.manifest.id)).toEqual(['a-one', 'b-two']);
        expect(memories).toHaveLength(2);
        expect(await keptOnceCollected([false, false])).toEqual([false, false]);
        write('b-two', '', '2.0.0');
        const next = await loadRigPlugins(root, first, new SessionDoor());
        expect(next.sandboxes.get('a-one')).toBe(first.sandboxes.get('a-one'));
        expect(next.sandboxes.get('b-two')).not.toBe(first.sandboxes.get('b-two'));
        expect(memories).toHaveLength(3);
        expect(await keptOnceCollected([false, false, false])).toEqual([false, false, false]);
    });
});

describe('PLUGINLOAD-30: a plugin whose load can’t be let go', () => {
    it('PLUGINLOAD-30: is logged, and it and the others are loaded', async () => {
        write('a-one');
        write('b-two');
        const fails = vi.spyOn(PluginSandbox.prototype, 'dispose').mockImplementationOnce(() => {
            throw new Error('not now');
        });
        const lines: string[] = [];
        const loaded = await loadRigPlugins(root, undefined, new SessionDoor(), {
            log: line => lines.push(line),
        });
        fails.mockRestore();
        expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['a-one', 'b-two']);
        expect(lines.join()).toContain('a-one: letting its load go failed: not now');
    });
});

describe('PLUGINLOAD-31: a plugin that ran out of stack', () => {
    it('PLUGINLOAD-31: keeps no engine once it is let go, though it could not be freed', async () => {
        /* recursion through the host: its own stack runs out, and the runtime can't be freed after */
        const recursing = `function again() { return 'a'.replace(/a/, again); }`;
        writeRigPlugin(root, {
            code: { top: recursing, createSession: 'again(); return true;' },
        });
        /* in a function of its own, so nothing here refers to the load after it */
        const loadedRunAndLetGo = async () => {
            const loaded = await loadRigPlugins(root);
            expect(loaded.sources[0]?.createSession(rigMemory())).toBeNull();
            for (const sandbox of loaded.sandboxes.values()) sandbox.dispose();
        };
        await loadedRunAndLetGo();
        expect(await keptOnceCollected([false])).toEqual([false]);
    });
});

describe('PLUGINLOAD-16: the engine of an install check', () => {
    it.each([
        ['one that can run', '', null],
        ['one that throws', "throw new Error('no');", 'threw'],
    ])(
        'PLUGINLOAD-16: is made for the check and let go after it (%s)',
        async (_kind, top, found) => {
            const dir = write('demo', top);
            const read = readPluginManifest(dir);
            if ('problem' in read) throw new Error(read.problem);
            const engineDropped = vi.fn();
            const checked = inspectInOwnEngine(dir, read.manifest, {
                coreVersion: '9.9.9',
                log: () => undefined,
                gameFolders: gameFolderRoots('/home/user', () => undefined),
                engineDropped,
            });
            expect(await checked.catch(() => 'threw')).toBe(found);
            expect(memories).toHaveLength(1);
            expect(engineDropped).toHaveBeenCalledOnce();
            expect(await keptOnceCollected([false])).toEqual([false]);
        },
    );
});
