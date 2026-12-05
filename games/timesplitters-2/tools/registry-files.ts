import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { z } from 'zod';
import { pyCompareStrings, pyJsonDumps } from '../../shared/tools/py.js';
import { pyJsonLoads } from '../../shared/tools/py-json.js';
import type { PyJsonMap } from '../../shared/tools/py-json.js';

/* Refines without copying, so edits to the parsed Maps reach the document that is dumped back. */
const PyObjectSchema = z.custom<Map<string, PyJsonMap>>(
    v => v instanceof Map,
    'expected a JSON object',
);

const child = (parent: Map<string, PyJsonMap>, key: string): Map<string, PyJsonMap> =>
    PyObjectSchema.parse(parent.get(key), { path: [key] });

function readPyObject(file: string): Map<string, PyJsonMap> {
    return PyObjectSchema.parse(pyJsonLoads(readFileSync(file, 'utf-8')));
}

export function writeJson(file: string, value: unknown): void {
    writeFileSync(file, `${pyJsonDumps(value, { indent: 2 })}\n`, 'utf-8');
}

/** Sets index.json games[gameId], keeping its position if it already exists. */
export function updateIndexEntry(registryDir: string, gameId: string, entry: unknown): void {
    const indexPath = join(registryDir, 'index.json');
    const index = readPyObject(indexPath);
    /* The entry is our own literal, typed loosely; dumping only needs it to be JSON-shaped. */
    const games = new Map<string, unknown>(child(index, 'games'));
    games.set(gameId, entry);
    writeJson(indexPath, new Map<string, unknown>(index).set('games', games));
}

const UPDATED_AT = '2026-11-26T14:45:00Z';
const UNHASHED = new Set(['channels.json', 'README.md']);

/*
 * os.walk(top) without followlinks: a symlinked directory is listed but not entered, a symlinked
 * file is hashed. Directories with a ".git" path component are skipped, as the original did.
 */
function walkFiles(dir: string, out: string[]): void {
    const entries = readdirSync(dir, { withFileTypes: true });
    const isDir = (name: string): boolean =>
        statSync(join(dir, name), { throwIfNoEntry: false })?.isDirectory() ?? false;
    const skip = dir.split(sep).includes('.git');
    for (const e of entries) {
        if (isDir(e.name)) {
            /* Below a ".git" directory every path has a ".git" component, so nothing is hashed. */
            if (!e.isSymbolicLink() && e.name !== '.git') walkFiles(join(dir, e.name), out);
        } else if (!skip) {
            out.push(join(dir, e.name));
        }
    }
}

function hashRegistryFiles(registryDir: string): Map<string, string> {
    const files: string[] = [];
    walkFiles(registryDir, files);
    const hashes: Array<[string, string]> = [];
    for (const full of files) {
        const name = full.slice(full.lastIndexOf(sep) + 1);
        if (UNHASHED.has(name) || name.startsWith('.')) continue;
        const rel = full
            .slice(registryDir.length + 1)
            .split(sep)
            .join('/');
        if (rel !== 'index.json' && !rel.startsWith('games/')) continue;
        hashes.push([rel, createHash('sha256').update(readFileSync(full)).digest('hex')]);
    }
    return new Map(hashes.sort(([a], [b]) => pyCompareStrings(a, b)));
}

function defaultChannels(): Map<string, PyJsonMap> {
    const stable = new Map<string, PyJsonMap>([
        ['updatedAt', UPDATED_AT],
        ['files', new Map()],
    ]);
    return new Map<string, PyJsonMap>([
        ['schemaVersion', 1],
        ['channels', new Map([['stable', stable]])],
    ]);
}

/** Rewrites channels.json's stable file list with the SHA-256 of every hashed registry file. */
export function refreshChannels(registryDir: string): number {
    const channelsPath = join(registryDir, 'channels.json');
    const doc = existsSync(channelsPath) ? readPyObject(channelsPath) : defaultChannels();
    const stable = child(child(doc, 'channels'), 'stable');
    const hashes = hashRegistryFiles(registryDir);
    stable.set('updatedAt', UPDATED_AT);
    stable.set('files', hashes);
    writeJson(channelsPath, doc);
    return hashes.size;
}
