import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bytes } from '../index.js';
import { SDK_API } from '../plugin-package/manifest.js';
import { type PluginManifest } from '../plugin-package/manifest-schema.js';
import type { GameMemory } from '../plugin/index.js';
import { inspectPlugin, openPluginLive, readPluginManifest } from './inspect.js';
import { LIVE_ENGINE_MAX_BYTES, loadQuickJs, PluginLimits, PluginSandbox } from './live-sandbox.js';
import { stillClock } from './testing/still-clock.js';

/* An engine for each open, and a plugin's files opened again (docs/specs/plugin-loading.md, step 2). */

const sha = (data: string) => createHash('sha256').update(data).digest('hex');

const description = (hint: string) => ({
    id: 'demo',
    packs: [],
    sources: [
        {
            gameId: 'g',
            stateSchemaVersion: 2,
            capabilities: [],
            supportedBuildIds: [],
            executableHints: [hint],
        },
    ],
});

const live = (hint = 'a', pollBody = 'return null;') =>
    `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description(hint)))}, createSession: () => true, poll: () => { ${pollBody} }, closeSession: () => undefined, views: () => '{}' };\n`;

/* the manifest as the load read it: parsed, as the loader hands it to a reopen */
function folder(code: string): { dir: string; manifest: PluginManifest } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reopen-'));
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    const raw = {
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: sha(code) },
        games: [{ id: 'g', title: 'G', builds: [] }],
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(raw));
    const read = readPluginManifest(dir);
    if ('problem' in read) throw new Error(read.problem);
    return { dir, manifest: read.manifest };
}

const memory: GameMemory = {
    buildId: 'abc',
    commandLine: ['game'],
    moduleBase: 0x400000n,
    read: (_a, length) => new Bytes(new Uint8Array(length)),
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
};

const log = () => undefined;

afterEach(() => vi.restoreAllMocks());

describe('an engine for each open (PLUGINLOAD-14, 15)', () => {
    it('PLUGINLOAD-15: two calls give two engines, each with a WebAssembly memory of its own', async () => {
        const [a, b] = [await loadQuickJs(), await loadQuickJs()];
        expect(a.getWasmMemory()).not.toBe(b.getWasmMemory());
    });

    it('PLUGINLOAD-15: the engine file is read once, however many engines are made', async () => {
        const read = vi.spyOn(fs, 'readFileSync');
        await loadQuickJs();
        await loadQuickJs();
        await loadQuickJs({ maxBytes: LIVE_ENGINE_MAX_BYTES });
        const engineReads = read.mock.calls.filter(([file]) => String(file).endsWith('.wasm'));
        expect(engineReads.length).toBeLessThanOrEqual(1);
    });

    it('PLUGINLOAD-15: an engine with a maximum may not grow past it, and a guest filling its heap fails inside it', async () => {
        const engine = await loadQuickJs({ maxBytes: LIVE_ENGINE_MAX_BYTES });
        const memoryOf = engine.getWasmMemory();
        expect(() => memoryOf.grow(LIVE_ENGINE_MAX_BYTES / 65_536)).toThrow(RangeError);
        const problems: string[] = [];
        const code = live('a', 'const a = []; for (;;) a.push(new Array(100000).fill(1));');
        const sandbox = new PluginSandbox(engine, code, 'demo', {
            log,
            now: stillClock,
            onProblem: problem => problems.push(problem.kind),
        });
        const [source] = sandbox.module(sandbox.describe()).sources;
        expect(source?.createSession(memory)?.poll()).toBeNull();
        expect(problems).toEqual(['over-memory']);
        expect(memoryOf.buffer.byteLength).toBeLessThanOrEqual(LIVE_ENGINE_MAX_BYTES);
        sandbox.dispose();
    });

    it('PLUGINLOAD-15: an engine with no maximum, which asset jobs use, is not held to one', async () => {
        const engine = await loadQuickJs();
        expect(() => engine.getWasmMemory().grow(1)).not.toThrow();
    });
});

describe('a plugin opened again (PLUGINLOAD-23)', () => {
    async function loadedOnce(code: string) {
        const { dir, manifest } = folder(code);
        const engine = await loadQuickJs();
        const inspected = inspectPlugin(engine, dir, manifest, { coreVersion: '9.9.9', log });
        if (typeof inspected === 'string') throw new Error(inspected);
        const kept = { manifest, describedSha256: inspected.describedSha256 };
        inspected.dispose();
        return { dir, kept };
    }
    const reopen = async (dir: string, kept: Awaited<ReturnType<typeof loadedOnce>>['kept']) =>
        openPluginLive(await loadQuickJs(), dir, kept, { log, limits: new PluginLimits() });

    it('PLUGINLOAD-23: unchanged files are reopened, running the bytes that were hashed', async () => {
        const { dir, kept } = await loadedOnce(live());
        const opened = await reopen(dir, kept);
        if (typeof opened === 'string') throw new Error(opened);
        expect(opened.module.sources[0]?.gameId).toBe('g');
        opened.sandbox.dispose();
    });

    it('PLUGINLOAD-23: the load keeps a hash of what describe said', async () => {
        const { kept } = await loadedOnce(live());
        expect(kept.describedSha256).toBe(sha(JSON.stringify(description('a'))));
    });

    it('PLUGINLOAD-23: refused after a changed code file', async () => {
        const { dir, kept } = await loadedOnce(live());
        fs.appendFileSync(path.join(dir, 'live.js'), '// changed\n');
        expect(await reopen(dir, kept)).toBe("live.js doesn't match its hash");
    });

    it('PLUGINLOAD-23: refused after an update on disk, which goes through the whole load check', async () => {
        const { dir, kept } = await loadedOnce(live());
        const file = path.join(dir, 'manifest.json');
        fs.writeFileSync(file, JSON.stringify({ ...kept.manifest, version: '1.0.1' }));
        expect(await reopen(dir, kept)).toBe('its manifest changed since it was loaded');
    });

    it('PLUGINLOAD-23: refused when describe says something else than it did at the load', async () => {
        const { dir, kept } = await loadedOnce(live());
        const other = { ...kept, describedSha256: sha('something else') };
        expect(await reopen(dir, other)).toBe(
            'its describe() says something else than it did when it was loaded',
        );
    });

    it('PLUGINLOAD-21: the limits handed in are the plugin’s own: a breach in one open is still there in the next', async () => {
        const { dir, kept } = await loadedOnce(
            live('a', 'const a = []; for (;;) a.push(new Array(100000).fill(1));'),
        );
        const limits = new PluginLimits();
        for (let i = 0; i < 2; i++) {
            const opened = openPluginLive(await loadQuickJs(), dir, kept, {
                log,
                now: stillClock,
                limits,
            });
            if (typeof opened === 'string') throw new Error(opened);
            opened.module.sources[0]?.createSession(memory)?.poll();
            opened.sandbox.dispose();
            expect(limits.restartWaitMs(0)).not.toBeNull();
        }
    });

    it('PLUGINLOAD-21: a plugin switched off waits for its restart, and one that is not has no wait', () => {
        const limits = new PluginLimits();
        expect(limits.restartWaitMs(0)).toBeNull();
        limits.switchOff({ kind: 'over-memory', at: 0, ranMs: 0 });
        expect(limits.restartWaitMs(0)).toBe(0);
        for (let i = 0; i < 3; i++)
            limits.restarts.spend({ kind: 'over-memory', at: 0, ranMs: 0 }, 0);
        expect(limits.restartWaitMs(1000)).toBeGreaterThan(0);
    });
});
