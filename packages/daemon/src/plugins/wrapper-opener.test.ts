import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { processesOf, currentOs } from '@mabelguide/sources';
import { openedForWrapper } from '../attach/open-first.js';
import type { PinnedSource } from '../config/build-pins.js';
import { routeOf } from '../cli/start-load.js';
import { loadRigPlugins, newRigRoot, rigMemory, writeRigPlugin } from '../testing/open-rig.js';
import { updateEngines } from './load-engine.js';
import type { LoadedPlugins } from './loader.js';
import { SessionDoor } from './plugin-opener.js';
import { wrapperReload } from './reload-plugin.js';
import { WrapperOpener } from './wrapper-opener.js';

/* A launch wrapper's plugins: loaded with no engine kept, and opened for the game it finds
 * (PLUGINLOAD-02, 14), over a real plugin folder and real engines. */

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

async function started() {
    const root = newRigRoot();
    roots.push(root);
    writeRigPlugin(root);
    const door = new SessionDoor();
    const { route, ...more } = routeOf('run', door);
    const loaded: LoadedPlugins = await loadRigPlugins(root, undefined, route, more);
    const engines: QuickJSWASMModule[] = [];
    const opener = new WrapperOpener({
        loaded: () => loaded,
        log: () => undefined,
        collect: () => undefined,
        makeEngine: async () => {
            const engine = await loadQuickJs();
            engines.push(engine);
            return engine;
        },
    });
    door.bind(opener.engines);
    const reading = {
        plugins: loaded.sources as readonly PinnedSource[],
        reload: wrapperReload(await updateEngines(), loaded, {
            gate: () => ({ switchedOn: () => [...loaded.sources] }),
        }),
        gate: { refused: () => false },
        opener,
    };
    const said: string[] = [];
    const notice = {
        say: (text: string) => said.push(text) > 0,
        clear: (text: string) => said.push(`back: ${text}`) > 0,
    };
    const look = async () => {
        const [plugin] = reading.plugins;
        if (!plugin) throw new Error('no source');
        return openedForWrapper(plugin, process.pid, reading, notice);
    };
    return { root, loaded, engines, reading, said, look };
}

describe('a launch wrapper opens its plugin for the game it found', () => {
    it('PLUGINLOAD-02, PLUGINLOAD-14: no engine until the game is found, then one, which its session runs in', async () => {
        expect(processesOf(currentOs()).stat(process.pid)).not.toBeNull();
        const h = await started();
        expect(h.engines).toHaveLength(0);
        expect(await h.look()).toBe(true);
        expect(h.engines).toHaveLength(1);
        const session = h.reading.plugins[0]?.createSession(rigMemory());
        expect(session?.poll()?.locationId).toBe('here');
        expect(h.said).toEqual([]);
    });

    it('PLUGINLOAD-23, GAMECODE-13: a plugin updated since the wrapper started is read again and opened at the next look', async () => {
        const h = await started();
        writeRigPlugin(h.root, { version: '2.0.0', code: { top: 'var two = 2;' } });
        expect(await h.look()).toBe(false);
        expect(h.loaded.plugins[0]?.manifest.version).toBe('2.0.0');
        expect(await h.look()).toBe(true);
        expect(h.said).toEqual([]);
    });

    it('PLUGINLOAD-08: a plugin that cannot be opened is said once on the screens, by its id, and taken back when it opens', async () => {
        const h = await started();
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const file = `${h.root}/demo/live.js`;
        const good = fs.readFileSync(file, 'utf8');
        fs.writeFileSync(file, 'var other = 1;\n');
        expect(await h.look()).toBe(false);
        expect(await h.look()).toBe(false);
        expect(h.said).toEqual([
            "The plugin demo could not be started, so its games can't be read now.",
        ]);
        fs.writeFileSync(file, good);
        vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 31_000);
        expect(await h.look()).toBe(true);
        expect(h.said[1]).toBe(`back: ${h.said[0]}`);
        log.mockRestore();
        vi.restoreAllMocks();
    });
});
