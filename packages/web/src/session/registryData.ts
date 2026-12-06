import { z } from 'zod';
import type { GameManifest, HintGraph, LocalManifest } from '@gameslate/sdk';
import {
    GameManifestSchema,
    HintGraphSchema,
    LocalManifestSchema,
    mergeLocalOrRegistry,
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
}

const NO_CACHE: RequestInit = { cache: 'no-cache' };

async function applyManifest(
    mResp: Response,
    lResp: Response | null,
    localBase: string,
    sink: RegistrySink,
) {
    const parsedM = GameManifestSchema.safeParse(await mResp.json());
    if (sink.isCancelled() || !parsedM.success) return;
    const parsedL = lResp?.ok ? LocalManifestSchema.safeParse(await lResp.json()) : null;
    /* a broken extraction must be visible, not silently mapless */
    if (parsedL && !parsedL.success)
        console.error('local-assets manifest.json is invalid', parsedL.error);
    sink.setManifest(
        parsedL?.success ? mergedOrRegistry(parsedM.data, parsedL.data, localBase) : parsedM.data,
    );
}

/* the registry with the local maps over it; local objectives that disagree with the registry on
 * what completes one are refused loudly, and the registry stands alone */
function mergedOrRegistry(registry: GameManifest, local: LocalManifest, localBase: string) {
    const { manifest, problems } = mergeLocalOrRegistry(registry, local, localBase);
    if (problems.length > 0)
        console.error('local-assets manifest.json disagrees with the registry', problems);
    return manifest;
}

/** 404: nothing extracted yet, which is normal. No answer or another failure: unknown. */
const HTTP_NOT_FOUND = 404;

async function applyLocalAssets(aResp: Response | null, sink: RegistrySink) {
    if (!aResp?.ok) {
        const known = aResp?.status === HTTP_NOT_FOUND;
        if (!sink.isCancelled())
            sink.setLocalAssets(emptyLocalAssets(known ? 'not-built' : 'unknown'));
        return;
    }
    const raw: unknown = await aResp.json().catch(() => null);
    const assets = parseAssetsManifest(raw, aResp.headers.get('etag'));
    if (!sink.isCancelled() && assets) sink.setLocalAssets(assets);
}

/**
 * Loads a game's registry manifest and hints, merged with the maps and assets extracted on the
 * player's PC (both absent until extracted, which is normal).
 */
export async function loadRegistryData(registryUrl: string, gameId: string, sink: RegistrySink) {
    const base = registryUrl.replace(/\/+$/, '');
    const localBase = `/local-assets/${gameId}`;
    const [mResp, hResp, aResp, lResp] = await Promise.all([
        fetch(`${base}/games/${gameId}/manifest.json`, NO_CACHE),
        fetch(`${base}/games/${gameId}/hints.json`, NO_CACHE),
        fetch(`${localBase}/assets-manifest.json`, NO_CACHE).catch(() => null),
        fetch(`${localBase}/manifest.json`, NO_CACHE).catch(() => null),
    ]);
    if (mResp.ok) await applyManifest(mResp, lResp, localBase, sink);
    if (hResp.ok) {
        const parsedH = HintGraphSchema.safeParse(await hResp.json());
        if (!sink.isCancelled() && parsedH.success) sink.setHintGraph(parsedH.data);
    }
    await applyLocalAssets(aResp, sink);
}
