import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ASSET_LIMITS } from '@gameslate/sdk/host';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILD_DEADLINE_MS, spawnBuilder } from './builder-worker.js';
import type { AssetBuilder, AssetJob } from './job.js';

/* Stand-in builder threads: the real entry is the daemon's bundle, so each test writes its own. */
function entry(body: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-builder-'));
    const file = path.join(dir, 'entry.mjs');
    fs.writeFileSync(file, `import { parentPort } from 'node:worker_threads';\n${body}\n`);
    return file;
}

const HANGS = entry(`parentPort.on('message', () => {}); setInterval(() => {}, 1000);`);
const ANSWERS = entry(
    `parentPort.on('message', id => parentPort.postMessage({ type: 'built', id, outputs: [], binaries: [] }));`,
);
const job = { gameId: 'g' } as unknown as AssetJob;

describe('builder thread deadline', () => {
    const started: AssetBuilder[] = [];
    afterEach(() => started.splice(0).forEach(b => b.close()));
    const spawn = (file: string, deadlineMs: number) => {
        const b = spawnBuilder(file, job, () => {}, deadlineMs);
        started.push(b);
        return b;
    };

    it('stops a thread whose asset never finishes, naming the asset', async () => {
        const b = spawn(HANGS, 300);
        await expect(b.build('map.e1m1')).rejects.toThrow(
            /asset map\.e1m1 didn't finish within 0 s: its builder thread was stopped/,
        );
        expect(b.isAlive()).toBe(false);
        await expect(b.build('map.e1m2')).rejects.toThrow(/didn't finish/);
    });

    it('leaves a thread that answers in time alone, after the deadline too', async () => {
        const b = spawn(ANSWERS, 300);
        await expect(b.build('a')).resolves.toEqual({ outputs: [], binaries: [] });
        await new Promise(r => setTimeout(r, 500));
        expect(b.isAlive()).toBe(true);
        await expect(b.build('b')).resolves.toEqual({ outputs: [], binaries: [] });
    });

    it("gives the sandbox's own budget the first say", () => {
        expect(BUILD_DEADLINE_MS).toBeGreaterThan(ASSET_LIMITS.loadMs + ASSET_LIMITS.callMs);
    });
});
