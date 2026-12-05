/*
 * Fetches the few Ship of Harkinian source files the check notes are parsed from, pinned to
 * SOH_SHA and cached. SoH has no licence, so this runs on the player's PC and the files never
 * leave the cache (data-licensing.md).
 */
import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline, Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { SOH_REPO, SOH_SHA, SOH_TAG } from './build.js';
import { readTar } from './tar.js';

export const NEEDED_PREFIXES = [
    'soh/include/tables/scene_table.h',
    'soh/soh/Enhancements/randomizer/location_list.cpp',
    'soh/soh/Enhancements/randomizer/location_access/',
];
const MIN_FILES = 3;

/** The path inside the repo for a tarball member, or undefined if it isn't needed. */
export function neededPath(memberName: string): string | undefined {
    /* strip the "Shipwright-<sha>/" top-level folder */
    const slash = memberName.indexOf('/');
    const rel = slash < 0 ? '' : memberName.slice(slash + 1);
    if (!NEEDED_PREFIXES.some(p => rel.startsWith(p)) || rel.split('/').includes('..')) {
        return undefined;
    }
    return rel;
}

/* Readable.fromWeb's types reject the DOM ReadableStream that fetch is typed with */
async function* webChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
    const reader = body.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
    }
}

async function extractNeeded(tarGz: Readable, dest: string): Promise<number> {
    const tar = createGunzip();
    /* pipeline destroys `tar` with any download error, which the loop below then throws */
    pipeline(tarGz, tar, () => undefined);
    let kept = 0;
    for await (const entry of readTar(tar)) {
        const rel = entry.isFile ? neededPath(entry.name) : undefined;
        if (rel === undefined) continue;
        const out = path.join(dest, rel);
        await mkdir(path.dirname(out), { recursive: true });
        await writeFile(out, await entry.read());
        kept++;
    }
    return kept;
}

/**
 * A dir containing the needed SoH files at SOH_SHA, downloading them once if allowed.
 * undefined = not cached and fetching was not allowed.
 */
export async function ensureSohSource(
    cacheRoot: string,
    allowFetch = true,
): Promise<string | undefined> {
    const dest = path.join(cacheRoot, `soh-${SOH_SHA.slice(0, 12)}`);
    const marker = path.join(dest, '.complete');
    if (existsSync(marker) && statSync(marker).isFile()) return dest;
    if (!allowFetch) return undefined;
    const url = `https://codeload.github.com/${SOH_REPO}/tar.gz/${SOH_SHA}`;
    console.log(
        `[check-notes] Fetching SoH ${SOH_TAG} source data (${SOH_SHA.slice(0, 7)}) from GitHub (one-time)...`,
    );
    await mkdir(dest, { recursive: true });
    /* fetch's own header/body timeouts stand in for urllib's per-read 120 s timeout */
    const res = await fetch(url, { headers: { 'User-Agent': 'gameslate-check-notes' } });
    if (!res.ok || res.body === null) throw new Error(`HTTP ${res.status} fetching ${url}`);
    const kept = await extractNeeded(Readable.from(webChunks(res.body)), dest);
    if (kept < MIN_FILES) throw new Error(`SoH source download incomplete (${kept} files)`);
    await writeFile(marker, '');
    return dest;
}
