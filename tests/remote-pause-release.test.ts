import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { HOLDER_ENV, QUIET_DIR_ENV, procStartOf } from '../tools/wait-for-quiet.mjs';
import type { Marker, Markers } from '../tools/wait-for-quiet.mjs';
import {
    PAUSED as PAUSED_RE,
    RESUMED as RESUMED_RE,
    pauseRelease,
    releasingSpawn,
    runTee,
} from '../tools/remote-pause-release.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOLDER = 4242;
const held = (): Marker => ({
    pid: HOLDER,
    procStart: null,
    startedAt: 1000,
    command: 'node tools/verify.mjs',
    cwd: '/home/user/repo',
});
const envOf = (pid: number) => ({ [HOLDER_ENV]: String(pid) });

function fakeMarkers(...initial: Marker[]) {
    const files = new Map(initial.map(m => [m.pid, m]));
    const markers: Markers = {
        list: () => [...files.values()],
        write: m => void files.set(m.pid, m),
        remove: pid => void files.delete(pid),
    };
    return { files, markers };
}

function release(markers: Markers, env: Record<string, string | undefined> = envOf(HOLDER)) {
    let clock = 5000;
    return pauseRelease({ env, markers, isLive: () => true, wallClock: () => (clock += 1000) });
}

const PAUSED = 'remote check: paused, Zelda is running';
const STILL = 'remote check: still paused (1 min), Zelda is running';
const RESUMED = 'remote check: resumed after 61 s paused';

describe('a paused remote check gives the laptop its marker back', () => {
    it('REMOTE-20: removes the holder marker on "paused" and writes it again on "resumed"', () => {
        const { files, markers } = fakeMarkers(held());
        const r = release(markers);
        r.onLine(PAUSED);
        expect(files.has(HOLDER)).toBe(false);
        r.onLine(RESUMED);
        expect(files.get(HOLDER)).toEqual({ ...held(), startedAt: 6000 });
    });

    it('REMOTE-20: leaves other checks markers alone', () => {
        const other = { ...held(), pid: 77 };
        const { files, markers } = fakeMarkers(held(), other);
        release(markers).onLine(PAUSED);
        expect([...files.keys()]).toEqual([77]);
    });

    it('REMOTE-20: changes nothing with no holder above, or a holder with no marker', () => {
        const none = fakeMarkers(held());
        release(none.markers, {}).onLine(PAUSED);
        expect(none.files.has(HOLDER)).toBe(true);

        const gone = fakeMarkers();
        const r = release(gone.markers);
        r.onLine(PAUSED);
        r.onLine(RESUMED);
        expect(gone.files.size).toBe(0);
    });

    it('REMOTE-20: a holder that is no longer live is not written back', () => {
        const { files, markers } = fakeMarkers(held());
        let live = true;
        const r = pauseRelease({
            env: envOf(HOLDER),
            markers,
            isLive: () => live,
            wallClock: () => 9,
        });
        r.onLine(PAUSED);
        live = false;
        r.onLine(RESUMED);
        expect(files.size).toBe(0);
    });

    it('REMOTE-21: repeated "still paused" lines and a second "paused" give it up once', () => {
        const { files, markers } = fakeMarkers(held());
        const write = vi.spyOn(markers, 'write');
        const r = release(markers);
        r.onLine(PAUSED);
        r.onLine(STILL);
        r.onLine(PAUSED);
        expect(files.size).toBe(0);
        r.onLine(RESUMED);
        r.onLine(RESUMED);
        expect(write).toHaveBeenCalledTimes(1);
    });

    it('REMOTE-21: a run that ends while paused takes the marker again, once', () => {
        const { files, markers } = fakeMarkers(held());
        const r = release(markers);
        r.onLine(PAUSED);
        r.finish();
        r.finish();
        expect([...files.keys()]).toEqual([HOLDER]);
    });

    it('REMOTE-21: a run never paused is not given a marker by finishing', () => {
        const { files, markers } = fakeMarkers();
        release(markers).finish();
        expect(files.size).toBe(0);
    });
});

describe('the lines the release reads are the runner own', () => {
    /* the runner has no seam for its log text, so this reads its source for the literals */
    const runner = fs.readFileSync(path.join(root, 'tools/remote-check-games.mjs'), 'utf8');
    const literal = (start: string) => {
        const found = [...runner.matchAll(/`(remote (?:check|demo): [^`]*)`/g)]
            .map(m => (m[1] ?? '').replace(/\$\{[^}]*(\{[^}]*\}[^}]*)*\}/g, 'X'))
            .filter(s => s.startsWith(start));
        expect(found.length).toBeGreaterThan(0);
        return found;
    };

    it('REMOTE-20: every "paused" line the runner logs is read as paused, none as resumed', () => {
        for (const line of literal('remote check: paused, ')) {
            expect(PAUSED_RE.test(line)).toBe(true);
            expect(RESUMED_RE.test(line)).toBe(false);
        }
    });

    it('REMOTE-20: every "resumed" line the runner logs is read as resumed, none as paused', () => {
        for (const line of literal('remote check: resumed after ')) {
            expect(RESUMED_RE.test(line)).toBe(true);
            expect(PAUSED_RE.test(line)).toBe(false);
        }
    });
});

function fakeChild() {
    return Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill: vi.fn() });
}

describe('the stream helper', () => {
    it('REMOTE-20: passes every line on, split across chunks, and feeds each to the release', async () => {
        const child = fakeChild();
        const out: string[] = [];
        const seen: string[] = [];
        const onLine = vi.fn((line: string) => void seen.push(line));
        const done = runTee({
            command: ['ssh', 'pc'],
            spawnChild: () => child,
            out: s => out.push(s),
            release: { onLine, finish: vi.fn() },
        });
        child.stdout.emit('data', Buffer.from('one\nremote check: pau'));
        child.stdout.emit('data', Buffer.from('sed, X is running\nlast'));
        child.emit('close', 0, null);
        expect(await done).toBe(0);
        expect(out.join('')).toBe('one\nremote check: paused, X is running\nlast');
        expect(seen).toEqual(['one', 'remote check: paused, X is running', 'last']);
    });

    it('REMOTE-20: output that arrives after exit, before close, is still passed on', async () => {
        const child = fakeChild();
        const out: string[] = [];
        const seen: string[] = [];
        const finish = vi.fn();
        const done = runTee({
            command: ['ssh'],
            spawnChild: () => child,
            out: s => out.push(s),
            release: { onLine: line => void seen.push(line), finish },
        });
        child.emit('exit', 7, null);
        child.stdout.emit('data', Buffer.from('check failed: late line\n'));
        expect(finish).not.toHaveBeenCalled();
        child.emit('close', 7, null);
        expect(await done).toBe(7);
        expect(out.join('')).toBe('check failed: late line\n');
        expect(seen).toEqual(['check failed: late line']);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    it('REMOTE-20: gives the ssh status back, and finishes the release', async () => {
        const child = fakeChild();
        const finish = vi.fn();
        const done = runTee({
            command: ['ssh'],
            spawnChild: () => child,
            out: () => {},
            release: { onLine: () => {}, finish },
        });
        child.emit('close', 255, null);
        expect(await done).toBe(255);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    it('REMOTE-20: a child ended by a signal has the shell status', async () => {
        const child = fakeChild();
        const done = runTee({
            command: ['ssh'],
            spawnChild: () => child,
            out: () => {},
            release: { onLine: () => {}, finish: () => {} },
        });
        child.emit('close', null, 'SIGTERM');
        expect(await done).toBe(143);
    });

    it('REMOTE-20: a child that cannot start is status 1, with the release finished', async () => {
        const child = fakeChild();
        const finish = vi.fn();
        const done = runTee({
            command: ['nope'],
            spawnChild: () => child,
            out: () => {},
            release: { onLine: () => {}, finish },
        });
        child.emit('error', new Error('ENOENT'));
        expect(await done).toBe(1);
        expect(finish).toHaveBeenCalled();
    });
});

describe('the helper as a process', () => {
    /* spawns node: may fail with a temp-dir ENOENT in a sandbox without one */
    it('REMOTE-20: the marker is gone while the child is paused, back after, and the status is the child own', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pause-tee-'));
        try {
            const file = path.join(dir, `${process.pid}.json`);
            fs.writeFileSync(
                file,
                JSON.stringify({
                    pid: process.pid,
                    procStart: procStartOf(process.pid),
                    startedAt: 1,
                    command: 'node tools/verify.mjs',
                    cwd: '/home/user/repo',
                }),
            );
            const child = [
                'console.log("remote check: paused, Zelda is running");',
                'setTimeout(() => {',
                `console.log("while paused: " + require("node:fs").existsSync(${JSON.stringify(file)}));`,
                'process.exit(3);',
                '}, 300);',
            ].join('');
            const run = spawnSync(
                process.execPath,
                [path.join(root, 'tools/remote-pause-tee.mjs'), process.execPath, '-e', child],
                {
                    encoding: 'utf8',
                    env: {
                        ...process.env,
                        [HOLDER_ENV]: String(process.pid),
                        [QUIET_DIR_ENV]: dir,
                    },
                },
            );
            expect(run.stdout).toContain('remote check: paused, Zelda is running');
            expect(run.stdout).toContain('while paused: false');
            expect(run.status).toBe(3);
            expect(JSON.parse(fs.readFileSync(file, 'utf8')).pid).toBe(process.pid);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('REMOTE-20: verify --remote check step runs its ssh through the helper', () => {
        const source = fs.readFileSync(path.join(root, 'tools/check-remote.mjs'), 'utf8');
        expect(source).toContain('releasingSpawn(spawnSync, TEE)');
        expect(source).toContain("'remote-pause-tee.mjs'");
    });
});

describe('the check step spawn', () => {
    const spawnSync = vi.fn(() => ({ status: 0 }));
    const wrapped = releasingSpawn(spawnSync, '/x/tee.mjs');

    it('REMOTE-20: sends a streamed ssh through the helper, with the same options', () => {
        const options = { stdio: ['ignore', 'inherit', 'inherit'] };
        wrapped('ssh', ['-a', 'pc', 'run'], options);
        expect(spawnSync).toHaveBeenLastCalledWith(
            process.execPath,
            ['/x/tee.mjs', 'ssh', '-a', 'pc', 'run'],
            options,
        );
    });

    it('REMOTE-20: leaves what is not a streamed ssh as it was', () => {
        const piped = { stdio: ['ignore', 'pipe', 'inherit'] };
        wrapped('ssh', ['pc', 'prepare'], piped);
        expect(spawnSync).toHaveBeenLastCalledWith('ssh', ['pc', 'prepare'], piped);
        wrapped('git', ['status'], { stdio: ['ignore', 'inherit', 'inherit'] });
        expect(spawnSync).toHaveBeenLastCalledWith('git', ['status'], expect.anything());
    });
});
