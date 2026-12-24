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

const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');

/** The archive's bytes if they are the pinned release; throws naming both hashes if not. */
export function checkedFreedomZip(zip, pinned = FREEDOOM_SHA256) {
    const sha = sha256Of(zip);
    if (sha !== pinned)
        throw new Error(`the Freedoom archive's sha256 is ${sha}, expected ${pinned}`);
    return zip;
}

const unzipWad = (zipFile, entry) =>
    execFileSync('unzip', ['-p', zipFile, entry], { maxBuffer: 64 * 1024 * 1024 });

/* a temp name in the same folder, then a rename: a reader never sees half a file */
function writeAtomically(file, bytes) {
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, bytes);
    fs.renameSync(temp, file);
}

/**
 * Where freedoom1.wad is, fetching it on first use into `<root>/.cache/freedoom/`.
 * `GAMESLATE_FREEDOOM_ZIP` names a copy of the archive already downloaded (still checked).
 * The release pins the archive's sha256, not the WAD's, so the extracted WAD's own sha256 is
 * recorded beside it (from the checked archive) and a cached file is trusted only while it matches.
 * `fetchZip`, `pinned` and `unzip` are injected by tests.
 */
export async function freedoom1Wad(
    root,
    env = process.env,
    fetchZip = async () => {
        const res = await fetch(FREEDOOM_URL);
        if (!res.ok) throw new Error(`${FREEDOOM_URL} answered ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
    },
    { pinned = FREEDOOM_SHA256, unzip = unzipWad } = {},
) {
    const dir = path.join(root, '.cache/freedoom');
    const wad = path.join(dir, `${pinned}.freedoom1.wad`);
    const sidecar = `${wad}.sha256`;
    if (fs.existsSync(wad) && fs.existsSync(sidecar)) {
        if (sha256Of(fs.readFileSync(wad)) === fs.readFileSync(sidecar, 'utf8').trim()) return wad;
        /* a cache that is not what was extracted is fetched again, never used */
        console.error(`ui:demo: ${wad} does not match its recorded sha256: fetching it again`);
    }
    const file = env.GAMESLATE_FREEDOOM_ZIP;
    const zip = checkedFreedomZip(file ? fs.readFileSync(file) : await fetchZip(), pinned);
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-freedoom-wad-'));
    try {
        fs.writeFileSync(path.join(scratch, 'freedoom.zip'), zip);
        const bytes = unzip(path.join(scratch, 'freedoom.zip'), `${FREEDOOM_FOLDER}/freedoom1.wad`);
        fs.mkdirSync(dir, { recursive: true });
        /* the sidecar last: a crash between leaves a WAD with none, which is fetched again */
        writeAtomically(wad, bytes);
        writeAtomically(sidecar, sha256Of(bytes));
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
    }
    return wad;
}
