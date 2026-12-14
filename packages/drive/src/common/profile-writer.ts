import fs from 'node:fs';
import path from 'node:path';

/*
 * Every write a headless profile makes goes through here, and nothing here writes outside the
 * profile's folder: a path that leaves it, by `..` or through a symlink, throws before anything is
 * written. Nothing copied in may hold a link either: the emulator would later write through it,
 * out of the profile (a shared save could point one at the player's own saves). The player's emulator
 * settings and saves are read from, never written (docs/emulator-driving.md, "Headless runs on
 * the gaming PC").
 */

/** Whether `child` is `parent` or inside it (both resolved, no symlinks followed). */
export function inside(child: string, parent: string): boolean {
    const rel = path.relative(path.resolve(parent), path.resolve(child));
    return (
        rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
    );
}

/** The nearest part of `p` that exists, with its symlinks resolved, and the rest appended. */
export function realPathSoFar(p: string): string {
    const missing: string[] = [];
    let at = path.resolve(p);
    while (!fs.existsSync(at)) {
        const parent = path.dirname(at);
        if (parent === at) break;
        missing.unshift(path.basename(at));
        at = parent;
    }
    return path.join(fs.realpathSync(at), ...missing);
}

/** Throws naming the first link at or under `p`: only plain files and folders are copied. */
export function refuseLinks(p: string): void {
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink())
        throw new Error(
            `refusing to copy ${p}: it's a link, and the emulator would write through it`,
        );
    if (st.isDirectory()) for (const name of fs.readdirSync(p)) refuseLinks(path.join(p, name));
    else if (!st.isFile()) throw new Error(`refusing to copy ${p}: not a file or a folder`);
}

/** Writes under one folder only. */
export class ProfileWriter {
    private readonly root: string;

    constructor(root: string) {
        this.root = path.resolve(root);
    }

    /** The absolute path of `rel` in the profile; throws when it would land outside, or (unless
     * it's being removed) when it is a link itself. */
    private target(rel: string, removing = false): string {
        const abs = path.resolve(this.root, rel);
        if (abs === this.root || !inside(abs, this.root))
            throw new Error(`refusing to write ${abs}: outside the headless profile ${this.root}`);
        fs.mkdirSync(this.root, { recursive: true });
        const parentReal = realPathSoFar(path.dirname(abs));
        if (!inside(parentReal, fs.realpathSync(this.root)))
            throw new Error(
                `refusing to write ${abs}: a symlink takes it outside the headless profile ${this.root}`,
            );
        if (!removing && fs.lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink())
            throw new Error(`refusing to write ${abs}: it's a link`);
        return abs;
    }

    exists(rel: string): boolean {
        return fs.existsSync(this.target(rel));
    }

    mkdir(rel: string): void {
        fs.mkdirSync(this.target(rel), { recursive: true });
    }

    write(rel: string, text: string | Uint8Array, mode?: number): void {
        const abs = this.target(rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, text, mode === undefined ? undefined : { mode });
        if (mode !== undefined) fs.chmodSync(abs, mode);
    }

    /** Copies a file or folder in (reflinked where the filesystem can); throws on a link in it. */
    copy(from: string, rel: string): void {
        refuseLinks(from);
        const abs = this.target(rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.cpSync(from, abs, {
            recursive: true,
            preserveTimestamps: true,
            mode: fs.constants.COPYFILE_FICLONE,
        });
    }

    /** As copy, when `from` exists (an emulator that never made that folder). */
    copyIfThere(from: string, rel: string): void {
        if (fs.existsSync(from)) this.copy(from, rel);
    }

    /** Removes `rel` (a link itself, never what it points at). */
    remove(rel: string): void {
        fs.rmSync(this.target(rel, true), { recursive: true, force: true });
    }

    /** Empties the profile's folder (everything in it, nothing outside). */
    removeAll(): void {
        if (!fs.existsSync(this.root)) return;
        for (const name of fs.readdirSync(this.root)) this.remove(name);
    }
}
