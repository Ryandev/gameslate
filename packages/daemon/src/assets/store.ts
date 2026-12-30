import fs from 'node:fs';
import path from 'node:path';
import type { AssetStore } from '@mabelguide/sdk/assets-core';
import { guard } from '@mabelguide/sdk';
import {
    MAP_IN_USE_TEXT,
    replaceFile,
    WORKER_REPLACE_WAITS_MS,
    type ReplaceIo,
} from '../config/replace-file.js';

export { MemoryAssetStore, type AssetStore } from '@mabelguide/sdk/assets-core';

/* The daemon's store: a folder on disk (the interface and the memory store are the sdk's,
 * node-free, so the browser demo writes the same way). */
export class FsAssetStore implements AssetStore {
    constructor(
        private readonly root: string,
        private readonly replaceIo: ReplaceIo = {},
    ) {}

    /* the writes run in a build's own worker, so they may wait longer than the server's thread can */
    private get io(): ReplaceIo {
        return {
            waitsMs: WORKER_REPLACE_WAITS_MS,
            inUseText: MAP_IN_USE_TEXT,
            ...this.replaceIo,
        };
    }

    /* the writer only ever names a file by ids the schema has checked; this refuses anything that
     * is not a plain relative path all the same, so a caller that forgot to check can't leave the
     * folder */
    private at(file: string): string {
        const parts = file.split('/');
        guard(
            !parts.some(p => p === '' || p === '.' || p === '..' || p.includes('\\')),
            `not a file inside the folder: ${file}`,
        );
        return path.join(this.root, ...parts);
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
        replaceFile(temp, this.at(file), this.io);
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
