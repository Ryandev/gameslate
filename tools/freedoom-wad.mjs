/*
 * Freedoom 0.13.0 (BSD), the game file the demo page and the real-Doom-extractor check (DEMO-07)
 * run on: fetched, checked by the sha256 of its release archive, never committed. A failed fetch
 * throws: the check that needs the file must fail, never skip (DEMO-57, #288).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const FREEDOOM_URL =
    'https://github.com/freedoom/freedoom/releases/download/v0.13.0/freedoom-0.13.0.zip';
export const FREEDOOM_SHA256 = '3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59';
export const FREEDOOM_FOLDER = 'freedoom-0.13.0';

/** The archive's bytes if they are the pinned release; throws naming both hashes if not. */
export function checkedFreedomZip(zip) {
    const sha = createHash('sha256').update(zip).digest('hex');
    if (sha !== FREEDOOM_SHA256)
        throw new Error(`the Freedoom archive's sha256 is ${sha}, expected ${FREEDOOM_SHA256}`);
    return zip;
}

/**
 * Where freedoom1.wad is, fetching it on first use into `<root>/.cache/freedoom/`.
 * `GAMESLATE_FREEDOOM_ZIP` names a copy of the archive already downloaded (still checked).
 * `fetchZip` is injected by tests.
 */
export async function freedoom1Wad(
    root,
    env = process.env,
    fetchZip = async () => {
        const res = await fetch(FREEDOOM_URL);
        if (!res.ok) throw new Error(`${FREEDOOM_URL} answered ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
    },
) {
    const dir = path.join(root, '.cache/freedoom');
    const wad = path.join(dir, `${FREEDOOM_SHA256}.freedoom1.wad`);
    if (fs.existsSync(wad)) return wad;
    const file = env.GAMESLATE_FREEDOOM_ZIP;
    const zip = checkedFreedomZip(file ? fs.readFileSync(file) : await fetchZip());
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-freedoom-wad-'));
    try {
        fs.writeFileSync(path.join(scratch, 'freedoom.zip'), zip);
        const bytes = execFileSync(
            'unzip',
            ['-p', path.join(scratch, 'freedoom.zip'), `${FREEDOOM_FOLDER}/freedoom1.wad`],
            { maxBuffer: 64 * 1024 * 1024 },
        );
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(wad, bytes);
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
    }
    return wad;
}
