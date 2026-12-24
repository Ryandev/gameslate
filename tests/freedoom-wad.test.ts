import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FREEDOOM_FOLDER, freedoom1Wad } from '../tools/freedoom-wad.mjs';

/* The cached Freedoom is written whole and checked again before it is trusted (#415, DEMO-57). */

const dirs: string[] = [];
const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-fwad-test-'));
    dirs.push(d);
    return d;
};
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const zip = Buffer.from('a pretend archive');
const pinned = createHash('sha256').update(zip).digest('hex');
const wadBytes = Buffer.from('a pretend wad');

describe('the cached Freedoom WAD', () => {
    const run = (root: string, calls: { fetched: number; unzipped: number }, env = {}) =>
        freedoom1Wad(
            root,
            env,
            () => {
                calls.fetched += 1;
                return Promise.resolve(zip);
            },
            {
                pinned,
                unzip: (_z: string, entry: string) => {
                    calls.unzipped += 1;
                    expect(entry).toBe(`${FREEDOOM_FOLDER}/freedoom1.wad`);
                    return wadBytes;
                },
            },
        );

    it('DEMO-57: the first use fetches and extracts, leaving the WAD, its sha and no temp file; a second use reads the cache and fetches nothing', async () => {
        const root = tmp();
        const calls = { fetched: 0, unzipped: 0 };
        const wad = await run(root, calls);
        expect(fs.readFileSync(wad)).toEqual(wadBytes);
        expect(fs.readdirSync(path.dirname(wad)).sort()).toEqual([
            `${pinned}.freedoom1.wad`,
            `${pinned}.freedoom1.wad.sha256`,
        ]);
        expect(await run(root, calls)).toBe(wad);
        expect(calls).toEqual({ fetched: 1, unzipped: 1 });
    });

    it('DEMO-57: a cached WAD that is not what was extracted is fetched again, not trusted', async () => {
        const root = tmp();
        const calls = { fetched: 0, unzipped: 0 };
        const wad = await run(root, calls);
        fs.writeFileSync(wad, 'truncated');
        expect(await run(root, calls)).toBe(wad);
        expect(fs.readFileSync(wad)).toEqual(wadBytes);
        expect(calls.fetched).toBe(2);
    });

    it('DEMO-57: a WAD with no recorded sha (a crash between the two writes) is fetched again', async () => {
        const root = tmp();
        const calls = { fetched: 0, unzipped: 0 };
        const wad = await run(root, calls);
        fs.rmSync(`${wad}.sha256`);
        await run(root, calls);
        expect(calls.fetched).toBe(2);
    });

    it('DEMO-57: each file is written whole under a temp name and renamed into place, the sha last', async () => {
        const root = tmp();
        const real = fs.renameSync.bind(fs);
        const seen: { to: string; targetExisted: boolean; tempBytes: string }[] = [];
        const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
            seen.push({
                to: path.basename(String(to)),
                targetExisted: fs.existsSync(to),
                tempBytes: fs.readFileSync(from, 'utf8'),
            });
            real(from, to);
        });
        try {
            await run(root, { fetched: 0, unzipped: 0 });
        } finally {
            spy.mockRestore();
        }
        expect(seen).toEqual([
            { to: `${pinned}.freedoom1.wad`, targetExisted: false, tempBytes: wadBytes.toString() },
            {
                to: `${pinned}.freedoom1.wad.sha256`,
                targetExisted: false,
                tempBytes: createHash('sha256').update(wadBytes).digest('hex'),
            },
        ]);
    });

    it('DEMO-57: a GAMESLATE_FREEDOOM_ZIP that is not the pinned release is refused: nothing is extracted or cached', async () => {
        const root = tmp();
        const file = path.join(tmp(), 'freedoom.zip');
        fs.writeFileSync(file, 'not freedoom');
        const calls = { fetched: 0, unzipped: 0 };
        await expect(run(root, calls, { GAMESLATE_FREEDOOM_ZIP: file })).rejects.toThrow(/sha256/);
        expect(calls).toEqual({ fetched: 0, unzipped: 0 });
        expect(fs.existsSync(path.join(root, '.cache/freedoom'))).toBe(false);
    });
});
