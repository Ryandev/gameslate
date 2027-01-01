import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PluginSandbox } from '@mabelguide/sdk/host';
import {
    loadRigPlugins,
    newRigRoot,
    openRigOver,
    rigMemory,
    writeRigPlugin,
    type RigCode,
} from '../testing/open-rig.js';
import { sessionOn } from '@mabelguide/sources';
import { settle } from '../testing/fake-opener.js';
import type { LoadedPlugins } from './loader.js';
import { createHash } from 'node:crypto';
import { CLOSE_AFTER_MS } from './engine-opener.js';
import { RETRY_FAILED_OPEN_AFTER_MS } from './open-failures.js';
import { SessionDoor } from './plugin-opener.js';

/* The opener's states, its close and its collection, over real plugin folders and real engines, on a
 * clock the test steps (docs/specs/plugin-loading.md, step 2). */

const WHICH = { pluginId: 'demo', gameId: 'demo-game' };
const OTHER = { pluginId: 'other', gameId: 'other-game' };

async function started(code?: RigCode, second?: RigCode) {
    const root = newRigRoot();
    const dir = writeRigPlugin(root, code ? { code } : {});
    if (second) writeRigPlugin(root, { id: 'other', game: 'other-game', code: second });
    let loaded: LoadedPlugins = await loadRigPlugins(root);
    const rig = openRigOver(() => loaded);
    return {
        root,
        dir,
        rig,
        opener: rig.opener,
        clock: rig.clock,
        loaded: () => loaded,
        setLoaded: (next: LoadedPlugins) => {
            loaded = next;
        },
    };
}

async function attached(h: Awaited<ReturnType<typeof started>>, which = WHICH) {
    const opened = await h.opener.open(which.pluginId);
    expect(opened.success).toBe(true);
    const session = h.opener.createSession(which, rigMemory());
    if (!session) throw new Error('the plugin declined the session');
    return session;
}

afterEach(() => vi.restoreAllMocks());

/* the sandbox's own `dispose`, which a spy calls with the sandbox as `this` and then adds to */
function realDispose(): (this: PluginSandbox) => void {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with `this` by each spy
    return PluginSandbox.prototype.dispose;
}

describe('the states of a plugin (PLUGINLOAD-01)', () => {
    it('PLUGINLOAD-01: described with no sandbox, open once asked, described again after the wait', async () => {
        const h = await started();
        expect(h.opener.stateOf('demo')).toBe('described');
        expect(h.rig.engines).toHaveLength(0);
        expect((await h.opener.open('demo')).success).toBe(true);
        expect(h.opener.stateOf('demo')).toBe('open');
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('described');
    });

    it('PLUGINLOAD-01: open never goes to described without closing, and a plugin nobody has loaded has no state to open', async () => {
        const h = await started();
        await h.opener.open('demo');
        const seen: string[] = [];
        const real = realDispose();
        vi.spyOn(PluginSandbox.prototype, 'dispose').mockImplementation(function (
            this: PluginSandbox,
        ) {
            seen.push(h.opener.stateOf('demo'));
            real.call(this);
        });
        h.clock.advance(CLOSE_AFTER_MS);
        expect(seen).toEqual(['closing']);
        expect(await h.opener.open('nothing-here')).toMatchObject({
            success: false,
            kind: 'not-loaded',
        });
        expect(h.opener.stateOf('nothing-here')).toBe('described');
    });

    it('PLUGINLOAD-01: closing an attached plugin is refused', async () => {
        const h = await started();
        const session = await attached(h);
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('open');
        expect(session.poll()).not.toBeNull();
    });

    it('PLUGINLOAD-01, 12: opening a plugin that is closing asks the close to finish, then opens it again', async () => {
        const h = await started();
        await h.opener.open('demo');
        const real = realDispose();
        const again: Array<ReturnType<typeof h.opener.open>> = [];
        vi.spyOn(PluginSandbox.prototype, 'dispose').mockImplementationOnce(function (
            this: PluginSandbox,
        ) {
            again.push(h.opener.open('demo'));
            real.call(this);
        });
        h.clock.advance(CLOSE_AFTER_MS);
        expect(again).toHaveLength(1);
        expect(await Promise.all(again)).toMatchObject([{ success: true }]);
        expect(h.opener.stateOf('demo')).toBe('open');
        expect(h.rig.engines).toHaveLength(2);
    });
});

describe('the close after 30 seconds (PLUGINLOAD-11, 12)', () => {
    it('PLUGINLOAD-11: the time is the one constant, 30 seconds', () => {
        expect(CLOSE_AFTER_MS).toBe(30_000);
    });

    it('PLUGINLOAD-11: a plugin with a session for ten times the time stays open; the session ending starts the time', async () => {
        const h = await started();
        const session = await attached(h);
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('open');
        session.close();
        h.clock.advance(CLOSE_AFTER_MS - 1);
        expect(h.opener.stateOf('demo')).toBe('open');
        h.clock.advance(1);
        expect(h.opener.stateOf('demo')).toBe('described');
    });

    it('PLUGINLOAD-11: a new session one millisecond short of the time keeps the same sandbox', async () => {
        const h = await started();
        (await attached(h)).close();
        h.clock.advance(CLOSE_AFTER_MS - 1);
        const second = h.opener.createSession(WHICH, rigMemory());
        expect(second).not.toBeNull();
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('open');
        expect(h.rig.engines).toHaveLength(1);
    });

    it('PLUGINLOAD-11: an ask that makes no session counts as a reason to wait, from the ask', async () => {
        const h = await started();
        await h.opener.open('demo');
        h.clock.advance(20_000);
        await h.opener.open('demo');
        h.clock.advance(20_000);
        expect(h.opener.stateOf('demo')).toBe('open');
        h.clock.advance(10_000);
        expect(h.opener.stateOf('demo')).toBe('described');
    });

    it('PLUGINLOAD-11: a plugin held for a wrapped game stays open until it is let go', async () => {
        const h = await started();
        const opened = await h.opener.open('demo');
        if (!opened.success) throw new Error('not opened');
        const release = opened.value.hold();
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('open');
        release();
        release();
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('described');
    });

    it('PLUGINLOAD-12: a close that falls due while a session is being made waits for the call, and finds the session', async () => {
        let h: Awaited<ReturnType<typeof started>> | null = null;
        h = await started({ createSession: 'const b = __gsHost.read(h, "0", 1); return true;' });
        const rig = h;
        await rig.opener.open('demo');
        const session = rig.opener.createSession(
            WHICH,
            rigMemory({
                read: (_a, length) => {
                    rig.clock.fireAll();
                    return rigMemory().read(0n, length);
                },
            }),
        );
        expect(session).not.toBeNull();
        expect(rig.opener.stateOf('demo')).toBe('open');
        expect(session?.poll()).not.toBeNull();
    });

    it('PLUGINLOAD-12: a game that starts after the close is not refused: its session finds the plugin open again', async () => {
        const h = await started();
        await h.opener.open('demo');
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.createSession(WHICH, rigMemory())).toBeNull();
        await settle();
        await vi.waitFor(() => expect(h.opener.stateOf('demo')).toBe('open'));
        expect(h.opener.createSession(WHICH, rigMemory())).not.toBeNull();
        expect(h.rig.engines).toHaveLength(2);
    });

    it('PLUGINLOAD-12: two asks for one plugin make one engine', async () => {
        const h = await started();
        const [a, b] = await Promise.all([h.opener.open('demo'), h.opener.open('demo')]);
        expect(a.success && b.success).toBe(true);
        expect(h.rig.engines).toHaveLength(1);
    });
});

describe('an engine for each open (PLUGINLOAD-14)', () => {
    it('PLUGINLOAD-14: two open sandboxes have two WebAssembly memories, and an open after a close a third', async () => {
        const h = await started({}, {});
        await h.opener.open('demo');
        await h.opener.open('other');
        const [first, second] = h.rig.engines;
        expect(first?.getWasmMemory()).not.toBe(second?.getWasmMemory());
        h.clock.advance(CLOSE_AFTER_MS);
        await h.opener.open('demo');
        expect(h.rig.engines).toHaveLength(3);
        expect(h.rig.engines[2]?.getWasmMemory()).not.toBe(first?.getWasmMemory());
    });

    it('PLUGINLOAD-14: a close drops the sandbox, which the opener no longer reaches', async () => {
        const h = await started();
        const session = await attached(h);
        session.close();
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('described');
        expect(h.opener.createSession(WHICH, rigMemory())).toBeNull();
    });
});

describe('the collection after a close (PLUGINLOAD-13)', () => {
    it('PLUGINLOAD-13: a close with no game attached asks for one collection', async () => {
        const h = await started();
        await h.opener.open('demo');
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.rig.collected.count).toBe(1);
    });

    it('PLUGINLOAD-13: a close with a game attached collects nothing, until the game ends', async () => {
        const h = await started({}, {});
        const playing = await attached(h, OTHER);
        await h.opener.open('demo');
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('described');
        expect(h.rig.collected.count).toBe(0);
        playing.close();
        expect(h.rig.collected.count).toBe(1);
        /* one collection for the close, not another for the session's end */
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.rig.collected.count).toBe(2);
    });

    it('PLUGINLOAD-13: a collection that fails is logged and the daemon goes on', async () => {
        const h = await started();
        const { EnginePluginOpener } = await import('./engine-opener.js');
        const lines: string[] = [];
        const loaded = await loadRigPlugins(h.root);
        const opener = new EnginePluginOpener({
            loaded: () => loaded,
            log: line => lines.push(line),
            clock: h.clock,
            collect: () => {
                throw new Error('no gc');
            },
        });
        await opener.open('demo');
        expect(() => h.clock.advance(CLOSE_AFTER_MS)).not.toThrow();
        expect(lines.some(l => l.includes('no collection after a close: no gc'))).toBe(true);
    });
});

describe('a close that throws (PLUGINLOAD-09)', () => {
    it('PLUGINLOAD-09: the plugin is described again, with one problem and one line, and the caller is not thrown at', async () => {
        const h = await started();
        await h.opener.open('demo');
        const real = realDispose();
        vi.spyOn(PluginSandbox.prototype, 'dispose').mockImplementationOnce(function (
            this: PluginSandbox,
        ) {
            real.call(this);
            throw new Error('the engine would not stop');
        });
        expect(() => h.clock.advance(CLOSE_AFTER_MS)).not.toThrow();
        expect(h.opener.stateOf('demo')).toBe('described');
        expect(h.rig.problems).toEqual(['plugin:closeSession']);
        expect(h.rig.lines.filter(l => l.includes('closing failed'))).toHaveLength(1);
        expect((await h.opener.open('demo')).success).toBe(true);
    });
});

describe('what a close and an open never renew (PLUGINLOAD-10, 21)', () => {
    const BREACH = { poll: 'const a = []; for (;;) a.push(new Array(100000).fill(1));' };

    async function breachCycle(h: Awaited<ReturnType<typeof started>>) {
        const opened = await h.opener.open('demo');
        if (!opened.success) return opened;
        const session = h.opener.createSession(WHICH, rigMemory());
        session?.poll();
        session?.close();
        h.clock.advance(CLOSE_AFTER_MS);
        return opened;
    }

    it('PLUGINLOAD-10, 21: ten clean opens and closes spend no restart, and a plugin switched off before a close is still off after it', async () => {
        const h = await started(BREACH);
        for (let i = 0; i < 10; i++) {
            await h.opener.open('demo');
            h.clock.advance(CLOSE_AFTER_MS);
        }
        expect(h.opener.switchedOff('demo')).toBeNull();
        /* three breaches get a fresh runtime each; the fourth waits an hour, closed or not */
        for (let i = 0; i < 4; i++) expect((await breachCycle(h)).success).toBe(true);
        const enginesBefore = h.rig.engines.length;
        expect(await h.opener.open('demo')).toMatchObject({ success: false, kind: 'switched-off' });
        expect(h.rig.engines).toHaveLength(enginesBefore);
        expect(h.opener.stateOf('demo')).toBe('described');
        expect(h.opener.switchedOff('demo')?.retryInMs).toBeGreaterThan(0);
    });

    it('PLUGINLOAD-21: ten minutes of a plugin that opens and declines make one engine, not one for each look', async () => {
        const h = await started({ createSession: 'return false;' });
        for (let at = 0; at < 600_000; at += 200) {
            h.clock.advance(200);
            const opened = await h.opener.open('demo');
            expect(opened.success).toBe(true);
            expect(h.opener.createSession(WHICH, rigMemory())).toBeNull();
        }
        /* the bound: an ask keeps it open, so one engine; were it closed between asks, one in 30 s */
        expect(h.rig.engines.length).toBeLessThanOrEqual(1);
    });

    it('PLUGINLOAD-21: ten minutes of a plugin that fails to open make an engine in each 30 seconds at most', async () => {
        const h = await started();
        fs.appendFileSync(path.join(h.dir, 'live.js'), '// changed\n');
        for (let at = 0; at < 600_000; at += 200) {
            h.clock.advance(200);
            expect(await h.opener.open('demo')).toMatchObject({ success: false, kind: 'failed' });
        }
        expect(h.rig.engines.length).toBeLessThanOrEqual(600_000 / 30_000 + 1);
        expect(
            h.rig.lines.filter(l => l.includes('could not be opened')).length,
        ).toBeLessThanOrEqual(21);
    });
});

describe('what a reopen checks (PLUGINLOAD-23)', () => {
    it('PLUGINLOAD-23: an unchanged plugin is reopened on the same bytes', async () => {
        const h = await started();
        await h.opener.open('demo');
        h.clock.advance(CLOSE_AFTER_MS);
        expect((await h.opener.open('demo')).success).toBe(true);
    });

    it.each([
        ['code', (dir: string) => fs.appendFileSync(path.join(dir, 'live.js'), '// changed\n')],
        [
            'manifest, an update on disk',
            (dir: string) => {
                const file = path.join(dir, 'manifest.json');
                const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
                fs.writeFileSync(file, JSON.stringify({ ...manifest, version: '1.0.1' }));
            },
        ],
    ])(
        'PLUGINLOAD-23: a reopen after a changed %s is refused as a failed open',
        async (_what, change) => {
            const h = await started();
            await h.opener.open('demo');
            h.clock.advance(CLOSE_AFTER_MS);
            change(h.dir);
            expect(await h.opener.open('demo')).toMatchObject({ success: false, kind: 'failed' });
            expect(h.opener.stateOf('demo')).toBe('described');
        },
    );

    it('PLUGINLOAD-23: a reopen after a changed wasm module is refused', async () => {
        const root = newRigRoot();
        const dir = writeRigPlugin(root, { wasm: { 'm.wasm': ADD_WASM } });
        const loaded = await loadRigPlugins(root);
        const rig = openRigOver(() => loaded);
        await rig.opener.open('demo');
        rig.clock.advance(CLOSE_AFTER_MS);
        fs.writeFileSync(path.join(dir, 'm.wasm'), Uint8Array.from([...ADD_WASM, 0]));
        expect(await rig.opener.open('demo')).toMatchObject({ success: false, kind: 'failed' });
    });

    it('PLUGINLOAD-23: the failure says nothing of the plugin to the reader, only its kind, and the log names the plugin', async () => {
        const h = await started();
        await h.opener.open('demo');
        h.clock.advance(CLOSE_AFTER_MS);
        fs.appendFileSync(path.join(h.dir, 'live.js'), '// changed\n');
        const failed = await h.opener.open('demo');
        expect(Object.keys(failed).sort()).toEqual(['kind', 'success']);
        expect(h.rig.lines.some(l => l.startsWith('[plugins] demo could not be opened'))).toBe(
            true,
        );
    });
});

/* a module with no imports: (a, b) => a + b */
const ADD_WASM = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100,
    100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
]);

describe('a reload keeps a running game (PLUGINLOAD-01, 02)', () => {
    it('PLUGINLOAD-01: a reload that keeps the plugin keeps its open sandbox and its session', async () => {
        const h = await started();
        const session = await attached(h);
        const next = await loadRigPlugins(h.root, h.loaded());
        h.setLoaded(next);
        h.opener.reloaded(next);
        expect(h.opener.stateOf('demo')).toBe('open');
        expect(session.poll()).not.toBeNull();
        expect(h.rig.engines).toHaveLength(1);
    });

    it('PLUGINLOAD-01: a reload that replaces the plugin lets its game run on and closes it the moment the game ends', async () => {
        const h = await started();
        const session = await attached(h);
        const next = await loadRigPlugins(h.root);
        h.setLoaded(next);
        h.opener.reloaded(next);
        expect(session.poll()).not.toBeNull();
        expect(h.opener.stateOf('demo')).toBe('described');
        session.close();
        expect(h.rig.collected.count).toBe(1);
        expect((await h.opener.open('demo')).success).toBe(true);
        expect(h.rig.engines).toHaveLength(2);
    });

    it('PLUGINLOAD-39: each update of a plugin whose game is read elsewhere closes the one before it', async () => {
        const h = await started();
        /* as a wrapped game's first state does: held, and no session here */
        const release = h.opener.holdWhileRead('demo');
        await h.opener.open('demo');
        for (const version of ['1.0.1', '1.0.2', '1.0.3']) {
            writeRigPlugin(h.root, { version });
            const next = await loadRigPlugins(h.root, h.loaded());
            h.setLoaded(next);
            const closes = vi.spyOn(PluginSandbox.prototype, 'dispose');
            h.opener.reloaded(next);
            expect(closes, version).toHaveBeenCalledOnce();
            closes.mockRestore();
            expect((await h.opener.open('demo')).success).toBe(true);
        }
        expect(h.opener.stateOf('demo')).toBe('open');
        release();
    });

    it('PLUGINLOAD-01: a plugin the reload removed closes at once when nothing needs it', async () => {
        const h = await started();
        await h.opener.open('demo');
        const empty = await loadRigPlugins(newRigRoot());
        h.setLoaded(empty);
        h.opener.reloaded(empty);
        expect(h.opener.stateOf('demo')).toBe('described');
        expect(await h.opener.open('demo')).toMatchObject({ success: false, kind: 'not-loaded' });
    });
});

describe('a plugin that fails to open tells the player (PLUGINLOAD-08)', () => {
    async function failing() {
        const h = await started();
        const original = fs.readFileSync(path.join(h.dir, 'live.js'), 'utf8');
        fs.appendFileSync(path.join(h.dir, 'live.js'), '// changed\n');
        const tryOnce = async () => {
            h.clock.advance(RETRY_FAILED_OPEN_AFTER_MS);
            return h.opener.open('demo');
        };
        return { h, original, tryOnce };
    }

    it('PLUGINLOAD-08: nothing is said at two failures, one notice at the third, and one log line for a reason', async () => {
        const { h, tryOnce } = await failing();
        await tryOnce();
        await tryOnce();
        expect(h.rig.notices).toEqual([]);
        await tryOnce();
        expect(h.rig.notices).toEqual([expect.stringContaining('demo')]);
        await tryOnce();
        await tryOnce();
        expect(h.rig.lines.filter(l => l.includes('could not be opened'))).toHaveLength(1);
    });

    it('PLUGINLOAD-08: the notice is said again at each failure from the third, so a line that replaced it comes back', async () => {
        const { h, tryOnce } = await failing();
        for (let i = 0; i < 5; i++) await tryOnce();
        expect(h.rig.notices).toHaveLength(3);
        expect(new Set(h.rig.notices).size).toBe(1);
    });

    it('PLUGINLOAD-08: a good update takes back the notice its old file caused', async () => {
        const { h, original, tryOnce } = await failing();
        for (let i = 0; i < 3; i++) await tryOnce();
        const manifestFile = path.join(h.dir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        const updated = `${original}// updated\n`;
        fs.writeFileSync(path.join(h.dir, 'live.js'), updated);
        manifest.code.sha256 = createHash('sha256').update(updated).digest('hex');
        manifest.version = '1.0.1';
        fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        const next = await loadRigPlugins(h.root);
        h.setLoaded(next);
        expect((await h.opener.open('demo')).success).toBe(true);
        expect(h.rig.notices).toEqual([expect.stringContaining('demo'), null]);
    });

    it('PLUGINLOAD-08: a plugin removed after its failures takes its notice back', async () => {
        const { h, tryOnce } = await failing();
        for (let i = 0; i < 3; i++) await tryOnce();
        const empty = await loadRigPlugins(newRigRoot());
        h.setLoaded(empty);
        h.opener.reloaded(empty);
        expect(h.rig.notices).toEqual([expect.stringContaining('demo'), null]);
    });

    it('PLUGINLOAD-08: the notice is taken back when the plugin opens again', async () => {
        const { h, original, tryOnce } = await failing();
        for (let i = 0; i < 3; i++) await tryOnce();
        fs.writeFileSync(path.join(h.dir, 'live.js'), original);
        expect((await tryOnce()).success).toBe(true);
        expect(h.rig.notices).toEqual([expect.stringContaining('demo'), null]);
    });

    it('PLUGINLOAD-08: a failure of an old file does not hold up an update (the wait is by plugin and file)', async () => {
        const { h, tryOnce } = await failing();
        await tryOnce();
        const live = fs.readFileSync(path.join(h.dir, 'live.js'), 'utf8');
        const manifestFile = path.join(h.dir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        /* an update: new bytes under a manifest that names them, loaded again */
        const updated = `${live}// updated\n`;
        fs.writeFileSync(path.join(h.dir, 'live.js'), updated);
        manifest.code.sha256 = createHash('sha256').update(updated).digest('hex');
        manifest.version = '1.0.1';
        fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        const next = await loadRigPlugins(h.root);
        h.setLoaded(next);
        h.opener.reloaded(next);
        expect((await h.opener.open('demo')).success).toBe(true);
    });
});

describe('a reader holds the engine while it reads (PLUGINLOAD-12)', () => {
    it('PLUGINLOAD-12: a plugin that declines for 60 seconds after a restart is read again, on the one engine', async () => {
        const root = newRigRoot();
        writeRigPlugin(root);
        const door = new SessionDoor();
        const loaded = await loadRigPlugins(root, undefined, door);
        const rig = openRigOver(() => loaded);
        door.bind(rig.opener);
        const routed = loaded.sources[0];
        if (!routed) throw new Error('no source');
        /* the first session is real, then it dies and new ones are declined for 60 s, which outlasts
         * the 30 s close */
        let dead = false;
        let declineUntil = 0;
        const plugin = {
            ...routed,
            createSession: (m: Parameters<typeof routed.createSession>[0]) => {
                if (rig.clock.now() < declineUntil) {
                    /* the call still goes through the route, as a plugin's own decline does */
                    routed.createSession(m)?.close();
                    return null;
                }
                const made = routed.createSession(m);
                return made && { ...made, switchedOff: () => (dead ? { retryInMs: 0 } : null) };
            },
        };
        expect((await rig.opener.open('demo')).success).toBe(true);
        const session = sessionOn(plugin, { ...rigMemory(), isGone: () => false }, () =>
            rig.clock.now(),
        );
        if (!session) throw new Error('the first session was declined');
        dead = true;
        declineUntil = rig.clock.now() + 60_000;
        let read = false;
        for (let at = 0; at < 300_000 && !read; at += 200) {
            rig.clock.advance(200);
            await settle();
            if (rig.clock.now() >= declineUntil) dead = false;
            read = session.poll() !== null;
        }
        expect(read).toBe(true);
        expect(rig.engines).toHaveLength(1);
        session.close();
        rig.clock.advance(CLOSE_AFTER_MS);
        expect(rig.opener.stateOf('demo')).toBe('described');
    });
});
