import fs from 'node:fs';
import path from 'node:path';
import {
    navGraphFaults,
    navGraphFaultText,
    NavGraphSchema,
    type LocalManifest,
    type NavGraph,
} from '@mabelguide/sdk';
import { z } from 'zod';

/*
 * After a run, a place's walk graphs taken together (MAP-14): a link to a floor or an area that
 * isn't there fails the build, naming the floor, rather than reaching the app, which would turn
 * that place's routes off. Each graph was checked on its own when it was written; only the place
 * shows whether its floors' links meet.
 */

/** A floor whose walk graph has links that lead nowhere, and what's wrong, by id. */
export interface UnjoinedNav {
    layer: string;
    location: string;
    problems: string[];
}

const readGraph = (outDir: string, id: string): NavGraph =>
    NavGraphSchema.parse(
        JSON.parse(fs.readFileSync(path.join(outDir, 'navs', `${id}.json`), 'utf8')),
    );

/** The floors of the written locations whose listed walk graphs lead nowhere. */
export function unjoinedNavs(
    outDir: string,
    manifest: LocalManifest,
    listed: ReadonlySet<string>,
): UnjoinedNav[] {
    const out: UnjoinedNav[] = [];
    for (const [location, meta] of Object.entries(manifest.locations)) {
        const floors = (meta.map?.layers ?? []).map(l => l.id).filter(id => listed.has(id));
        if (floors.length === 0) continue;
        const graphs = Object.fromEntries(floors.map(id => [id, readGraph(outDir, id)]));
        const byLayer = new Map<string, string[]>();
        for (const f of navGraphFaults(graphs))
            byLayer.set(f.layer, [...(byLayer.get(f.layer) ?? []), navGraphFaultText(f)]);
        for (const [layer, problems] of byLayer) out.push({ layer, location, problems });
    }
    return out;
}

const IndexNavsSchema = z.object({ navs: z.array(z.string()).default([]) });

/** The walk graphs the index files just written list. */
export function listedNavs(outDir: string): Set<string> {
    const raw: unknown = JSON.parse(
        fs.readFileSync(path.join(outDir, 'assets-manifest.json'), 'utf8'),
    );
    return new Set(IndexNavsSchema.parse(raw).navs);
}
