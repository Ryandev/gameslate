import { createHash } from 'node:crypto';
import { existsSync, opendirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { z } from 'zod';
import { pyCompareStrings, pyJsonDumps } from '../../shared/tools/py.js';
import { CHANNEL_TAG, CHANNEL_UPDATED_AT, INDEX_GAMES } from './data/index-games.js';
import { readPyJson } from '../../shared/tools/py-json.js';

const IndexSchema = z.object({ games: z.record(z.string(), z.unknown()).default({}) });

const writeJson = (path: string, value: unknown): void =>
    writeFileSync(path, `${pyJsonDumps(value, { indent: 2 })}\n`);

/** Rewrites index.json: this builder's games replace their entries in place, others are kept. */
export function updateIndex(registryDir: string): void {
    const path = join(registryDir, 'index.json');
    const existing = existsSync(path) ? IndexSchema.parse(readPyJson(path)) : { games: {} };
    const games: Record<string, unknown> = { ...existing.games, ...INDEX_GAMES };
    writeJson(path, { schemaVersion: 1, games });
}

/** Which registry files a channels.json writer hashes. */
export interface WalkRules {
    skippedFiles: ReadonlySet<string>;
    /* An unpruned os.walk also descends into dot directories, .git included. */
    walkDotDirs: boolean;
}

export interface Channel {
    tag: string;
    updatedAt: string;
}

const ZELDA_RULES: WalkRules = {
    skippedFiles: new Set(['channels.json', 'README.md', 'LICENSE']),
    walkDotDirs: false,
};

/*
 * os.walk order: each directory's files (sorted) before its subdirectories, which are visited in
 * raw readdir order. opendir gives that raw order; readdirSync would sort it.
 */
function walkFiles(dir: string, rules: WalkRules, out: string[]): void {
    const files: string[] = [];
    const dirs: string[] = [];
    const handle = opendirSync(dir);
    for (let entry = handle.readSync(); entry; entry = handle.readSync()) {
        const path = join(dir, entry.name);
        const isDir = entry.isSymbolicLink() ? statSync(path).isDirectory() : entry.isDirectory();
        if (isDir) {
            const hidden = entry.name.startsWith('.') && !rules.walkDotDirs;
            if (!hidden && !entry.isSymbolicLink()) dirs.push(path);
        } else {
            files.push(entry.name);
        }
    }
    handle.closeSync();
    for (const name of files.sort(pyCompareStrings)) {
        if (!rules.skippedFiles.has(name) && !name.startsWith('.')) out.push(join(dir, name));
    }
    for (const sub of dirs) walkFiles(sub, rules, out);
}

/** Rewrites channels.json with the SHA-256 of every published file; returns the file count. */
export function updateChannels(registryDir: string): number {
    return writeChannels(
        registryDir,
        { tag: CHANNEL_TAG, updatedAt: CHANNEL_UPDATED_AT },
        ZELDA_RULES,
    );
}

/** Rewrites channels.json with the SHA-256 of every file `rules` selects; returns the file count. */
export function writeChannels(registryDir: string, channel: Channel, rules: WalkRules): number {
    const paths: string[] = [];
    walkFiles(registryDir, rules, paths);
    const files = new Map<string, string>();
    for (const path of paths) {
        const rel = relative(registryDir, path).split(sep).join('/');
        files.set(rel, createHash('sha256').update(readFileSync(path)).digest('hex'));
    }
    writeJson(join(registryDir, 'channels.json'), {
        schemaVersion: 1,
        channels: { stable: { ...channel, files } },
    });
    return files.size;
}
