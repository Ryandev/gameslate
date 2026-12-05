/*
 * OoT per-check notes (local only), built on the player's PC from Ship of Harkinian's own source:
 * reads the pinned SoH files, parses them and writes check-notes.json for the LAN-only web UI.
 * Ported from the retired tools/oot_check_notes.py, byte-identical to its output (the soh-tiny golden).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { pyJsonDumps } from '../../shared/tools/py.js';
import type { CheckNotes, LocMap, SohParsed } from './build.js';
import { buildCheckNotes } from './build.js';
import { parseLocations, parseLogic, parseSceneTable } from './parse.js';
import { ensureSohSource } from './soh-source.js';

const SCENE_TABLE = 'soh/include/tables/scene_table.h';
const LOCATION_LIST = 'soh/soh/Enhancements/randomizer/location_list.cpp';
const LOCATION_ACCESS = 'soh/soh/Enhancements/randomizer/location_access';

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** open(path, encoding="utf-8").read(): strict UTF-8, BOM kept, universal newlines. */
export function readPyText(file: string): string {
    return UTF8.decode(readFileSync(file)).replace(/\r\n?/g, '\n');
}

/* os.walk order differs by filesystem; the output does not depend on it, so walk sorted. */
function logicFiles(dir: string): string[] {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(d => !d.isDirectory() && d.name.endsWith('.cpp'))
        .map(d => path.join(d.parentPath, d.name))
        .sort();
}

export function readSohSource(sohDir: string): SohParsed {
    return {
        scenes: parseSceneTable(readPyText(path.join(sohDir, SCENE_TABLE))),
        locs: parseLocations(readPyText(path.join(sohDir, LOCATION_LIST))),
        logic: parseLogic(logicFiles(path.join(sohDir, LOCATION_ACCESS)).map(readPyText)),
    };
}

const LocMapSchema = z.record(z.string(), z.string());

/*
 * JSON.parse moves integer-like keys first, which would reorder Python's dict; location ids are
 * slugs, so refuse rather than silently reorder.
 */
function toLocMap(record: Record<string, string>): LocMap {
    const entries = Object.entries(record);
    const numeric = entries.find(([k]) => /^(?:0|[1-9][0-9]*)$/.test(k));
    if (numeric) throw new Error(`loc-map key "${numeric[0]}" is integer-like; order would differ`);
    return new Map(entries);
}

/** A loc-map JSON file: {locationId: scene_key}. */
export function readLocMapJson(file: string): LocMap {
    return toLocMap(LocMapSchema.parse(JSON.parse(readPyText(file))));
}

function summarize(notes: CheckNotes): string {
    let n = 0;
    for (const bucket of notes.locations.values()) n += bucket.chests.size + bucket.gs.size;
    const col = notes.collectibleSets;
    return (
        `[check-notes] Wrote ${n} chest/Gold Skulltula notes across ${notes.locations.size} locations; ` +
        `${col.gs.length} Gold Skulltulas, ${col.hearts.length} Pieces of Heart, ${col.chests.length} chests.`
    );
}

export interface WriteCheckNotesOptions {
    outDir: string;
    locMap: LocMap;
    cacheRoot: string;
    /** An existing SoH checkout (skips the download). */
    sohSrc?: string;
    allowFetch?: boolean;
}

/** Writes check-notes.json and returns its path, or undefined when no source is available. */
export async function writeCheckNotes(opts: WriteCheckNotesOptions): Promise<string | undefined> {
    const src = opts.sohSrc || (await ensureSohSource(opts.cacheRoot, opts.allowFetch ?? true));
    if (!src) return undefined;
    const notes = buildCheckNotes(readSohSource(src), opts.locMap);
    const file = path.join(opts.outDir, 'check-notes.json');
    await writeFile(file, `${pyJsonDumps(notes, { indent: 1, ensureAscii: false })}\n`, 'utf8');
    console.log(summarize(notes));
    return file;
}
