import fs from 'node:fs';
import path from 'node:path';
import { CheckedInputs, type CountedFile } from './asset-sandbox-core.js';
import './wasm-host.js';

export * from './asset-sandbox-core.js';

/* The Node half of the asset sandbox: the player's files opened from disk, with the checks that
 * guard against a folder swapped for a link (SETTINGS-42, WINDOWS-09). The sandbox itself and the
 * read checks are in asset-sandbox-core.ts, which a page can import. */

/** The player's files for one run, opened by the core and read by range. */
/** An input's name as the plugin sees it: relative to the folder the player picked (`mods/x.o2r`),
 * or just the file's name when files were picked one by one. */
export const inputName = (file: string, root: string | undefined): string =>
    root ? path.relative(root, file).split(path.sep).join('/') : path.basename(file);

function openInput(file: string, name: string, flags: number): number {
    try {
        return fs.openSync(file, flags);
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ELOOP')
            throw new Error(
                `${name} is a link now: a picked folder's files are read only as themselves`,
                { cause: e },
            );
        throw e;
    }
}

/* Where a folder leads, as the core resolved it when it checked it: on Windows by Windows' own
 * resolution (the daemon's windows-folders.ts), whose letter case and long names the JS walk
 * doesn't give, so a folder checked there isn't taken to lead elsewhere (WINDOWS-09). */
export const realpathAsChecked = (
    dir: string,
    platform: NodeJS.Platform = process.platform,
): string => (platform === 'win32' ? fs.realpathSync.native(dir) : fs.realpathSync(dir));

/* A file's device and file id, whole: an NTFS file id is 64 bits, more than a number holds, and
 * on Windows (no O_NOFOLLOW) this check is the only guard against a swap (WINDOWS-09). */
interface FileId {
    dev: bigint;
    ino: bigint;
}

/* The folder `file` was listed from must still lead where the core checked it (a folder
 * swapped for a link since would lead out of it); returns the file's device and inode there.
 * Messages name only the last part: they reach the screens as the job's error. */
function checkStillLeads(file: string, checkedDirs: Readonly<Record<string, string>>): FileId {
    const dir = path.dirname(file);
    const checked = Object.hasOwn(checkedDirs, dir) ? checkedDirs[dir] : undefined;
    if (checked === undefined)
        throw new Error(`${path.basename(file)} isn't in a folder the core checked`);
    let real: string;
    try {
        real = realpathAsChecked(dir);
    } catch (e) {
        const code = e instanceof Error && 'code' in e ? String(e.code) : 'unreadable';
        throw new Error(`${path.basename(dir)} can't be read since it was checked (${code})`, {
            cause: e,
        });
    }
    if (real !== checked)
        throw new Error(`${path.basename(dir)} leads elsewhere since it was checked`);
    const there = fs.lstatSync(path.join(real, path.basename(file)), {
        throwIfNoEntry: false,
        bigint: true,
    });
    if (!there) throw new Error(`${path.basename(file)} is gone since it was checked`);
    return { dev: there.dev, ino: there.ino };
}

/* The opened file must be the one found in the checked folder: a parent swapped between that
 * check and the open gives another file, whose device and inode differ. */
function checkOpened(fd: number, file: string, was: FileId): void {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (opened.dev !== was.dev || opened.ino !== was.ino)
        throw new Error(`${path.basename(file)} changed while it was opened`);
}

export class InputSet extends CheckedInputs<CountedFile & { fd: number }> {
    /** `named`: files from outside the picked folder, under the name the plugin sees (the core's
     * registry data for the game, `registry/manifest.json`, and its `downloads/<id>`); a picked
     * file may not share one's name. `checkedDirs`: each folder the files were listed from, and
     * where it really led when the core checked it; a file whose folder leads elsewhere now is
     * refused */
    constructor(
        paths: readonly string[],
        root?: string,
        named: ReadonlyArray<{ path: string; name: string }> = [],
        checkedDirs?: Readonly<Record<string, string>>,
    ) {
        super();
        const checkedAt = new Map(
            checkedDirs ? paths.map(p => [p, checkStillLeads(p, checkedDirs)]) : [],
        );
        const picked = paths.map(p => ({ path: p, name: inputName(p, root) }));
        const clash = picked.find(f => named.some(n => n.name === f.name));
        if (clash)
            throw new Error(`a picked file is named ${clash.name}, one of the core's own inputs`);
        /* a folder's files were listed as plain files (not links); one swapped for a link since
         * would lead out of the checked folder, so it's opened only as itself (O_NOFOLLOW) */
        const flags = root
            ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
            : fs.constants.O_RDONLY;
        const all = [
            ...picked.map(f => ({ ...f, flags })),
            ...named.map(f => ({ ...f, flags: fs.constants.O_RDONLY })),
        ];
        try {
            for (const { path: p, name, flags: how } of all) {
                const fd = openInput(p, name, how);
                this.files.push({ fd, name, size: fs.fstatSync(fd).size, readBytes: 0 });
                const was = checkedAt.get(p);
                if (was !== undefined) checkOpened(fd, p, was);
            }
        } catch (e) {
            /* the daemon runs for days: close what was opened before the one that failed */
            this.close();
            throw e;
        }
    }

    /** Reads `target.length` bytes from `offset` into `target` (a WebAssembly module's memory). */
    readInto(handle: number, offset: number, target: Uint8Array): void {
        const file = this.checkedFile(handle, offset, target.length);
        fs.readSync(file.fd, target, 0, target.length, offset);
    }

    close(): void {
        for (const f of this.files) fs.closeSync(f.fd);
        this.files.length = 0;
    }
}
