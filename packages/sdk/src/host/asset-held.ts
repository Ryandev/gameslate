import { floorplanFile, type AssetDescriptor, type AssetOutputWire } from '../index.js';
import type { BuiltAsset } from './asset-sandbox-core.js';
import type { AssetWriter } from './asset-writer.js';

/*
 * An asset can link to an atlas, or draw a floorplan, that another asset writes. Assets are built
 * in any order (builder threads finish in any order), so one whose part isn't written yet is held
 * and written when the part is: the daemon's job (job.ts) and the extraction with no disk
 * (extract-to-store.ts) hold the same way, from here.
 */

/** What a held asset waits for: an atlas by its image's id, a floorplan by its file. */
export interface Part {
    kind: 'atlas' | 'floorplan';
    name: string;
}

export interface Held {
    asset: AssetDescriptor;
    built: BuiltAsset;
    /** what it was missing when it was held */
    waitsFor: Part[];
}

/** What `built` needs that `writer` has not written yet (empty: it can be written now). */
export function waitsForParts(writer: AssetWriter, built: BuiltAsset): Part[] {
    const outputs: readonly AssetOutputWire[] = built.outputs;
    return [
        ...writer.missingAtlases(outputs).map(name => ({ kind: 'atlas' as const, name })),
        ...writer.missingFloorplans(outputs).map(name => ({ kind: 'floorplan' as const, name })),
    ];
}

/* whether a held asset's own outputs would build the part */
const builds = (h: Held, part: Part) =>
    h.built.outputs.some(o =>
        part.kind === 'atlas'
            ? o.kind === 'image' && o.id === part.name
            : o.kind === 'floorplan' && floorplanFile(o.id) === part.name,
    );

/**
 * Why a held asset was never written: its atlas or floorplan the run never wrote (its asset
 * failed, isn't listed, or waits itself: two assets each drawing the other's floorplan, or the
 * run was cancelled first). `reasons` are the run-wide ones; `held` is everything still held.
 */
export function heldFailure(h: Held, held: readonly Held[], reasons: readonly string[]): string {
    const waiting = held
        .filter(o => o.asset.id !== h.asset.id && h.waitsFor.some(part => builds(o, part)))
        .map(o => o.asset.id);
    const all = [
        ...reasons,
        ...(waiting.length ? [`built by ${waiting.join(', ')}, which waits too`] : []),
    ];
    const why = all.length ? all.join('; ') : 'no asset of this run wrote it';
    const parts = h.waitsFor.map(p => `its ${p.kind} ${p.name}`).join(' and ');
    const verb = h.waitsFor.length > 1 ? 'were' : 'was';
    return `${h.asset.id}: ${parts} ${verb} never written (${why})`;
}
