import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    ASK_AGAIN_MS,
    askHealth,
    confirmStart,
    FAILED_DIR,
    PUT_BACK_FILE,
    TRIAL_FILE,
    type HealthAnswer,
} from './put-back.js';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const LAUNCHER = fs.readFileSync(path.join(ROOT, 'deploy/windows/GameSlate.cmd'), 'utf8');

let updateDir = '';
beforeEach(() => {
    updateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-put-back-'));
});
afterEach(() => fs.rmSync(updateDir, { recursive: true, force: true }));

const trial = () => path.join(updateDir, TRIAL_FILE);

/* answers in turn from `answers`; records each wait and log line */
function world(answers: HealthAnswer[]) {
    const waits: number[] = [];
    const lines: string[] = [];
    let asked = 0;
    return {
        waits,
        lines,
        asked: () => asked,
        opts: {
            updateDir,
            ask: () => {
                asked += 1;
                const next = answers.shift();
                if (!next) throw new Error('asked more often than the test answers');
                return Promise.resolve(next);
            },
            wait: (ms: number) => {
                waits.push(ms);
                return Promise.resolve();
            },
            log: (line: string) => lines.push(line),
        },
    };
}

describe('confirmStart (UPDATES-24)', () => {
    it('UPDATES-24: an ordinary start, with no trial, asks nothing', async () => {
        const w = world([]);
        expect(await confirmStart(w.opts)).toBe('no-trial');
        expect(w.asked()).toBe(0);
    });

    it('UPDATES-24: removes the trial once /healthz answers', async () => {
        fs.writeFileSync(trial(), '');
        const w = world([{ ok: true }]);
        expect(await confirmStart(w.opts)).toBe('confirmed');
        expect(fs.existsSync(trial())).toBe(false);
        expect(w.waits).toEqual([]);
    });

    it('UPDATES-24: asks again every 5 seconds while it doesn’t answer, logging the first miss once, and keeps the trial till then', async () => {
        fs.writeFileSync(trial(), '');
        const answers: HealthAnswer[] = [
            { ok: false, why: 'ECONNREFUSED' },
            { ok: false, why: 'HTTP 503' },
            { ok: true },
        ];
        const w = world(answers);
        const seen: boolean[] = [];
        const wait = w.opts.wait;
        w.opts.wait = ms => {
            seen.push(fs.existsSync(trial()));
            return wait(ms);
        };
        expect(await confirmStart(w.opts)).toBe('confirmed');
        expect(ASK_AGAIN_MS).toBe(5000);
        expect(w.waits).toEqual([5000, 5000]);
        expect(seen).toEqual([true, true]);
        expect(w.lines.filter(l => l.includes("isn't confirmed yet"))).toEqual([
            expect.stringContaining('ECONNREFUSED'),
        ]);
    });

    it('UPDATES-24: a trial the disk won’t remove is said, and the start goes on', async () => {
        fs.mkdirSync(trial());
        fs.writeFileSync(path.join(trial(), 'held'), '');
        const w = world([{ ok: true }]);
        expect(await confirmStart(w.opts)).toBe('not-removed');
        expect(w.lines).toEqual([
            expect.stringContaining(
                "update\\trial couldn't be removed: GameSlate will put the build before it back when it stops",
            ),
        ]);
    });
});

describe('askHealth', () => {
    function server(status: number): Promise<{ port: number; close: () => void }> {
        const s = http.createServer((req, res) => {
            res.writeHead(req.url === '/healthz' ? status : 404);
            res.end();
        });
        return new Promise(resolve =>
            s.listen(0, '127.0.0.1', () => {
                const a = s.address();
                resolve({
                    port: typeof a === 'object' && a ? a.port : 0,
                    close: () => s.close(),
                });
            }),
        );
    }

    it('UPDATES-24: 200 from /healthz on 127.0.0.1 is an answer; another status or no listener is not', async () => {
        const ok = await server(200);
        const bad = await server(503);
        try {
            expect(await askHealth(ok.port)).toEqual({ ok: true });
            expect(await askHealth(bad.port)).toEqual({ ok: false, why: 'HTTP 503' });
        } finally {
            ok.close();
            bad.close();
        }
        const closed = await askHealth(bad.port);
        expect(closed.ok).toBe(false);
    });

    it('UPDATES-24: a listener that never answers is no answer once its time is up', async () => {
        const silent = http.createServer(() => {});
        await new Promise<void>(resolve => silent.listen(0, '127.0.0.1', resolve));
        const a = silent.address();
        try {
            const answer = await askHealth(typeof a === 'object' && a ? a.port : 0, 200);
            expect(answer).toEqual({ ok: false, why: 'no answer in 0.2 s' });
        } finally {
            silent.closeAllConnections();
            silent.close();
        }
    });
});

it('UPDATES-21: the launcher writes and moves the names the daemon reads', () => {
    for (const name of [TRIAL_FILE, PUT_BACK_FILE, FAILED_DIR])
        expect(LAUNCHER).toContain(`update\\${name}"`);
});
