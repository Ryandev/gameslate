import fs from 'node:fs';
import path from 'node:path';

/*
 * Where an extraction's files go. The writer (writer.ts) decides every name and checks every byte;
 * a store only keeps them, under paths relative to the game's folder with `/` separators
 * (`navs/e1m1.json`). The daemon's is a folder on disk; the browser demo's is memory
 * (docs/specs/demo-page.md, DEMO-07).
 */
export interface AssetStore {
    /** makes these folders if they aren't there */
    makeFolders(dirs: readonly string[]): void;
    /** the names of the files in a folder (not their paths); none for a folder not there */
    list(dir: string): string[];
    remove(file: string): void;
    /** a reader sees the old file or the new one, never half of one */
    writeAtomic(file: string, text: string): void;
    write(file: string, data: string | Uint8Array): void;
    /** the file's text, or undefined when there is no such file */
    readText(file: string): string | undefined;
    /** makes `to` another name for the file `from` (replacing `to`) */
    link(from: string, to: string): void;
}

export class FsAssetStore implements AssetStore {
    constructor(private readonly root: string) {}

    private at(file: string): string {
        return path.join(this.root, ...file.split('/'));
    }

    makeFolders(dirs: readonly string[]): void {
        for (const dir of dirs) fs.mkdirSync(this.at(dir), { recursive: true });
    }

    list(dir: string): string[] {
        return fs.existsSync(this.at(dir)) ? fs.readdirSync(this.at(dir)) : [];
    }

    remove(file: string): void {
        fs.rmSync(this.at(file), { force: true });
    }

    writeAtomic(file: string, text: string): void {
        const temp = `${this.at(file)}.${process.pid}.tmp`;
        fs.writeFileSync(temp, text);
        fs.renameSync(temp, this.at(file));
    }

    write(file: string, data: string | Uint8Array): void {
        fs.writeFileSync(this.at(file), data);
    }

    readText(file: string): string | undefined {
        return fs.existsSync(this.at(file)) ? fs.readFileSync(this.at(file), 'utf8') : undefined;
    }

    link(from: string, to: string): void {
        this.remove(to);
        fs.linkSync(this.at(from), this.at(to));
    }
}

/** Files kept in memory, for a run that has no disk. */
export class MemoryAssetStore implements AssetStore {
    private readonly files = new Map<string, Uint8Array>();
    private readonly folders = new Set<string>();

    makeFolders(dirs: readonly string[]): void {
        for (const dir of dirs) this.folders.add(dir);
    }

    list(dir: string): string[] {
        const prefix = `${dir}/`;
        return [...this.files.keys()]
            .filter(f => f.startsWith(prefix) && !f.slice(prefix.length).includes('/'))
            .map(f => f.slice(prefix.length));
    }

    remove(file: string): void {
        this.files.delete(file);
    }

    writeAtomic(file: string, text: string): void {
        this.write(file, text);
    }

    write(file: string, data: string | Uint8Array): void {
        this.files.set(
            file,
            typeof data === 'string' ? new TextEncoder().encode(data) : data.slice(),
        );
    }

    readText(file: string): string | undefined {
        const bytes = this.files.get(file);
        return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
    }

    link(from: string, to: string): void {
        const bytes = this.files.get(from);
        if (bytes === undefined) throw new Error(`no file ${from} to link`);
        this.files.set(to, bytes);
    }

    /** every file by path, for the page to serve */
    entries(): ReadonlyMap<string, Uint8Array> {
        return this.files;
    }
}
