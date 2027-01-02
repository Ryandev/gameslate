import fs from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import { guard } from '@mabelguide/sdk';
import { InstallStateSchema } from '../install/install-state.js';

/*
 * Logs, as they happen, the renames and deletes under an install folder and every write of its
 * `installed.json`: the order of an install is the claim, and a folder cleaned up afterwards would
 * look the same (PLUGINS-31). `failOn` throws at the matching step, before it is done. Call
 * `vi.restoreAllMocks()` after.
 */

export interface FsRecorder {
    /** one line per step: `rename a -> b`, `delete a`, `record mark=<id>:<next>|none <id>=<version>…` */
    log: string[];
}

/* the records beside installed.json, and the count of checks a stop cut off (PLUGINLOAD-51), are no step of an install's order */
const BESIDE: ReadonlySet<string> = new Set([
    'plugin-player-installs.json',
    'plugin-update-state.json',
    'check-stops.json',
]);

/* the unique folder a zip unpacks into is named by the OS */
const plain = (rel: string) =>
    rel
        .split(path.sep)
        .join('/')
        .replace(/^staging\/[^/]+\//, 'staging/');

function recordLine(file: string): string {
    const state = InstallStateSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    const mark = state.loading ? `${state.loading.id}:${state.loading.next}` : 'none';
    const versions = Object.entries(state.plugins).map(([id, p]) => `${id}=${p.version}`);
    return `record mark=${mark} ${versions.join(',')}`.trim();
}

export function recordFs(
    root: string,
    failOn: (line: string, log: string[]) => boolean = () => false,
): FsRecorder {
    const log: string[] = [];
    const rel = (p: unknown) => plain(path.relative(root, String(p)));
    const step = (line: string) => {
        const failing = failOn(line, log);
        log.push(line);
        guard(!failing, `injected failure at: ${line}`);
    };
    const realRename = fs.renameSync.bind(fs);
    const realRm = fs.rmSync.bind(fs);
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        const target = rel(to);
        if (target === 'installed.json') step(recordLine(String(from)));
        /* the update records beside installed.json are no step of an install's order */
        else if (!BESIDE.has(target)) step(`rename ${rel(from)} -> ${target}`);
        realRename(from, to);
    });
    vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        const where = rel(target);
        if (/^(plugins|working)\//.test(where)) step(`delete ${where}`);
        realRm(target, options);
    });
    return { log };
}
