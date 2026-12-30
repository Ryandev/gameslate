import { z } from 'zod';
import type { GameManifest, HintGraph, LocalManifest, LocalMerge } from '@gameslate/sdk';
import {
    MAPS_BUILDER_UNLOADED,
    olderMapsPlugin,
    olderMapsProblem,
    olderMapsVersion,
} from '../map/mapsCode.js';
import {
    GameManifestSchema,
    HintGraphSchema,
    LocalManifestSchema,
    MapsBuiltResponseSchema,
    mergeLocalAssets,
    usesRetiredPinFields,
} from '@gameslate/sdk';

/** What the player has extracted from their own game files (local-assets/<id>/assets-manifest.json). */
export interface LocalAssets {
    icons: Set<string>;
    actors: Set<string>;
    maps: Set<string>;
    meshes: Set<string>;
    /** map floors with a navigation graph (navs/<id>.json) for routing */
    navs: Set<string>;
    sources: string[];
    /** The format of extracted images (renders, mesh atlases): WebP unless the extractor says. */
    imageExt: 'webp' | 'png';
    /** changes whenever an extraction rewrites the manifest, to bust cached images */
    rev: string;
    /** whether an extraction has run (its assets-manifest.json is there), or unknown when the
     * file couldn't be fetched */
    extraction: Extraction;
}

export type Extraction = 'built' | 'not-built' | 'unknown';

/** No local assets: none extracted yet (`not-built`), or none known (loading, a failed fetch). */
export const emptyLocalAssets = (extraction: Exclude<Extraction, 'built'>): LocalAssets => ({
    icons: new Set(),
    actors: new Set(),
    maps: new Set(),
    meshes: new Set(),
    navs: new Set(),
    sources: [],
    imageExt: 'webp',
    rev: '',
    extraction,
});

const names = z.array(z.string()).catch([]);
const AssetsManifestSchema = z.object({
    icons: names.optional(),
    actors: names.optional(),
    maps: names.optional(),
    meshes: names.optional(),
    navs: names.optional(),
    sources: names.optional(),
    imageExt: z.enum(['webp', 'png']).optional(),
});

/** null when the file isn't an object at all (then whatever was loaded before stays). */
export function parseAssetsManifest(raw: unknown, etag: string | null): LocalAssets | null {
    const parsed = AssetsManifestSchema.safeParse(raw);
    if (!parsed.success) return null;
    const a = parsed.data;
    return {
        icons: new Set(a.icons ?? []),
        actors: new Set(a.actors ?? []),
        maps: new Set(a.maps ?? []),
        meshes: new Set(a.meshes ?? []),
        navs: new Set(a.navs ?? []),
        sources: a.sources ?? [],
        imageExt: a.imageExt ?? 'webp',
        rev: (etag ?? '').replace(/[^a-zA-Z0-9]/g, ''),
        extraction: 'built',
    };
}

/** Where loaded data goes; each is called only if the load is still wanted. */
export interface RegistrySink {
    isCancelled: () => boolean;
    setManifest: (m: GameManifest) => void;
    setHintGraph: (h: HintGraph) => void;
    setLocalAssets: (a: LocalAssets) => void;
    /** what's wrong with the extracted maps, for the player (null: nothing) */
    setMapsProblem: (problem: string | null) => void;
    /** that other asset code than the installed plugin's built them, or that the PC can't say
     * which did, for the Map (MAP-17; null: they're current, or none are built). `olderBy`: the
     * plugin whose asset code is newer than what built the game's maps (MAP-101), `olderVersion`
     * its installed version (SHELL-55) */
    setMapsBuild: (
        notice: string | null,
        olderBy: string | null,
        olderVersion: string | null,
    ) => void;
}

const NO_CACHE: RequestInit = { cache: 'no-cache' };
const NO_STORE: RequestInit = { cache: 'no-store' };

/** What the player hears of built maps that can't be read, or couldn't be fetched. */
export const MAPS_OLDER =
    "This game's maps were built by an older GameSlate: rebuild them in the cog (⚙) to see them.";
export const MAPS_UNREADABLE = "This game's built maps can't be read: rebuild them in the cog (⚙).";
export const MAPS_UNLOADED =
    "This game's built maps couldn't be loaded from the PC: they show once it answers.";

/* The extracted locations, or none with what the player should hear: a 404 is nothing built yet,
 * which is normal; any other failure, or a file that fails its schema, isn't silently mapless. */
async function readLocalManifest(
    lResp: Response | null,
): Promise<{ local: LocalManifest } | { local: null; problem: string | null }> {
    if (!lResp) return { local: null, problem: MAPS_UNLOADED };
    if (!lResp.ok)
        return { local: null, problem: lResp.status === HTTP_NOT_FOUND ? null : MAPS_UNLOADED };
    const raw: unknown = await lResp.json().catch(() => undefined);
    if (usesRetiredPinFields(raw)) return { local: null, problem: MAPS_OLDER };
    const parsed = LocalManifestSchema.safeParse(raw);
    if (parsed.success) return { local: parsed.data };
    console.error('local-assets manifest.json is invalid', parsed.error);
    return { local: null, problem: MAPS_UNREADABLE };
}

async function applyManifest(
    mResp: Response,
    lResp: Response | null,
    localBase: string,
    sink: RegistrySink,
) {
    const parsedM = GameManifestSchema.safeParse(await mResp.json());
    if (sink.isCancelled() || !parsedM.success) return;
    const read = await readLocalManifest(lResp);
    if (sink.isCancelled()) return;
    if (!read.local) {
        sink.setManifest(parsedM.data);
        sink.setMapsProblem(read.problem);
        return;
    }
    const merged = mergeLocalAssets(parsedM.data, read.local, localBase);
    if (merged.conflicts.length > 0)
        console.error('local-assets manifest.json disagrees with itself', merged.conflicts);
    sink.setManifest(merged.manifest);
    sink.setMapsProblem(mapsProblemOf(merged));
}

/** The player's word on maps that the registry overrides or sets aside: rebuilding fixes both. */
export function mapsProblemOf(
    merged: Pick<LocalMerge, 'staleObjectives' | 'conflicts'>,
): string | null {
    if (merged.conflicts.length > 0)
        return "This game's built maps don't agree with themselves and aren't shown: rebuild them in the cog (⚙).";
    if (merged.staleObjectives.length > 0)
        return "This game's maps were built by an older plugin: rebuild them in the cog (⚙) to bring them up to date.";
    return null;
}

/* Which asset code built the maps, as the Map says it: any failure to tell is said too, never
 * read as current. A 404 is the PC's answer that no loaded plugin provides the game: no plugin,
 * so no maps it could rebuild. */
async function readMapsBuild(
    resp: Response | null,
): Promise<{ notice: string | null; olderBy: string | null; olderVersion: string | null }> {
    if (resp?.status === HTTP_NOT_FOUND) return NO_OLDER;
    if (!resp?.ok) return { ...NO_OLDER, notice: MAPS_BUILDER_UNLOADED };
    const parsed = MapsBuiltResponseSchema.safeParse(await resp.json().catch(() => undefined));
    if (parsed.success)
        return {
            notice: olderMapsProblem(parsed.data),
            olderBy: olderMapsPlugin(parsed.data),
            olderVersion: olderMapsVersion(parsed.data),
        };
    console.error('/api/maps-built answer is invalid', parsed.error);
    return { ...NO_OLDER, notice: MAPS_BUILDER_UNLOADED };
}

const NO_OLDER = { notice: null, olderBy: null, olderVersion: null };

/** 404: nothing extracted yet, which is normal. No answer or another failure: unknown. */
const HTTP_NOT_FOUND = 404;

/* whether the PC answered: a file, or its word that there is none */
const answered = (resp: Response | null): boolean =>
    resp !== null && (resp.ok || resp.status === HTTP_NOT_FOUND);

async function applyLocalAssets(aResp: Response | null, sink: RegistrySink) {
    if (!aResp?.ok) {
        if (sink.isCancelled()) return;
        const known = answered(aResp);
        sink.setLocalAssets(emptyLocalAssets(known ? 'not-built' : 'unknown'));
        /* the maps may be here without the list of their pictures: said, not drawn blank */
        if (!known) sink.setMapsProblem(MAPS_UNLOADED);
        return;
    }
    const raw: unknown = await aResp.json().catch(() => null);
    const assets = parseAssetsManifest(raw, aResp.headers.get('etag'));
    if (!sink.isCancelled() && assets) sink.setLocalAssets(assets);
}

/**
 * Loads a game's registry manifest and hints, merged with the maps and assets extracted on the
 * player's PC (both absent until extracted, which is normal). False when the PC didn't answer for
 * one of them, so it is worth asking again (MAP-589); a throw is no answer for the registry's own.
 */
export async function loadRegistryData(
    registryUrl: string,
    gameId: string,
    sink: RegistrySink,
): Promise<boolean> {
    const base = registryUrl.replace(/\/+$/, '');
    const localBase = `/local-assets/${gameId}`;
    const [mResp, hResp, aResp, lResp, bResp] = await Promise.all([
        fetch(`${base}/games/${gameId}/manifest.json`, NO_CACHE),
        fetch(`${base}/games/${gameId}/hints.json`, NO_CACHE),
        fetch(`${localBase}/assets-manifest.json`, NO_CACHE).catch(() => null),
        fetch(`${localBase}/manifest.json`, NO_CACHE).catch(() => null),
        fetch(`/api/maps-built/${encodeURIComponent(gameId)}`, NO_STORE).catch(() => null),
    ]);
    const build = await readMapsBuild(bResp);
    if (!sink.isCancelled()) sink.setMapsBuild(build.notice, build.olderBy, build.olderVersion);
    if (mResp.ok) await applyManifest(mResp, lResp, localBase, sink);
    if (hResp.ok) {
        const parsedH = HintGraphSchema.safeParse(await hResp.json());
        if (!sink.isCancelled() && parsedH.success) sink.setHintGraph(parsedH.data);
    }
    await applyLocalAssets(aResp, sink);
    return [mResp, hResp, aResp, lResp, bResp].every(answered);
}
