import type { InputFile } from '@gameslate/sdk';
import { lusCrc64Halves } from './lus-crc64.js';
import { O2rArchive } from './o2r.js';
import { decodeOtex, readOtexSize, type RgbaImage } from './otex.js';
import { fitWithin } from './resample.js';
import type { ZeldaGame } from './icons.js';
import { ByteBoundedCache } from './byte-cache.js';

/* per cache: both together leave most of the sandbox's ~1 GB heap to the render itself */
const TEXTURE_CACHE_BYTES = 192 * 1024 * 1024;

/*
 * A port's resources as the game loads them, as tools/extract-zelda-local-assets.py's
 * discover_o2r_archives and _read_resource_prefer_mods find them: texture packs in mods/ first
 * (sorted by name), each preferring its alternate asset (`alt/<path>`), then the base archive.
 */

const CONFIG: Record<ZeldaGame, string> = {
    oot: 'shipofharkinian.json',
    mm: '2ship2harkinian.json',
};
const MOD_ARCHIVE = /^mods\/([^/]+)\.(o2r|otr)$/i;

/** What the port's settings file says about assets (both on when there's no file). */
interface PortSettings {
    useAlt: boolean;
    disabledMods: Set<string>;
}

const objectAt = (value: unknown, key: string): Record<string, unknown> | null => {
    if (typeof value !== 'object' || value === null || !(key in value)) return null;
    const inner: unknown = Reflect.get(value, key);
    return typeof inner === 'object' && inner !== null && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner))
        : null;
};

/* Bytes as text, in chunks (a spread of a whole file can pass the engine's argument limit). The
 * keys read here are ASCII, so UTF-8 elsewhere in the file doesn't matter. */
export function latin1(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x2000) {
        out += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
    }
    return out;
}

function portSettings(inputs: readonly InputFile[], game: ZeldaGame): PortSettings {
    const file = inputs.find(f => f.name === CONFIG[game]);
    const none = { useAlt: true, disabledMods: new Set<string>() };
    if (!file) return none;
    let json: unknown;
    try {
        json = JSON.parse(latin1(file.read(0, file.size)));
    } catch {
        /* the port rewrites its settings while running; the Python ignores an unreadable one too */
        return none;
    }
    const cvars = objectAt(json, 'CVars');
    /* SoH: CVAR_SETTING("AltAssets"), default on; 2Ship's is left as the Python leaves it */
    const useAlt = !(game === 'oot' && objectAt(cvars, 'gSettings')?.['AltAssets'] === 0);
    const mods = objectAt(objectAt(cvars, 'gEnhancements'), 'Mods') ?? {};
    const disabledMods = new Set(Object.keys(mods).filter(k => mods[k] === 0));
    return { useAlt, disabledMods };
}

export class ZeldaResources {
    private constructor(
        readonly base: O2rArchive,
        private readonly mods: readonly O2rArchive[],
        private readonly useAlt: boolean,
    ) {}

    static open(
        inputs: readonly InputFile[],
        game: ZeldaGame,
        baseFile: InputFile,
    ): ZeldaResources {
        const settings = portSettings(inputs, game);
        const mods = inputs
            .flatMap(f => {
                const m = MOD_ARCHIVE.exec(f.name);
                const file = f.name.slice('mods/'.length);
                const stem = m?.[1];
                if (
                    !m ||
                    !stem ||
                    settings.disabledMods.has(file) ||
                    settings.disabledMods.has(stem)
                ) {
                    return [];
                }
                return [f];
            })
            .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
            .flatMap(f => {
                try {
                    return [O2rArchive.open(f)];
                } catch {
                    /* legacy .otr packs are MPQ archives, which the Python renderer skips too */
                    return [];
                }
            });
        return new ZeldaResources(O2rArchive.open(baseFile), mods, settings.useAlt);
    }

    /** A resource's bytes and whether a texture pack supplied it; null when nothing has it. */
    read(path: string): { raw: Uint8Array; fromMod: boolean } | null {
        const alt = path.startsWith('alt/') ? path : `alt/${path}`;
        for (const [archive, fromMod] of [
            ...this.mods.map(m => [m, true] as const),
            [this.base, false] as const,
        ]) {
            const at = this.useAlt && archive.has(alt) ? alt : archive.has(path) ? path : null;
            const raw = at ? archive.read(at) : undefined;
            if (raw) return { raw, fromMod };
        }
        return null;
    }

    private crcIndex: Map<string, string> | null = null;
    private readonly textures = new ByteBoundedCache<Texture | null>(
        TEXTURE_CACHE_BYTES,
        t => t?.image.pixels.byteLength ?? 0,
    );
    /* decoded once (while it stays cached), whatever sizes it's then fitted to */
    private readonly decoded = new ByteBoundedCache<{
        image: RgbaImage;
        width: number;
        height: number;
    } | null>(TEXTURE_CACHE_BYTES, d => d?.image.pixels.byteLength ?? 0);

    /** A base resource path by its CRC64's halves (how display lists name textures, vertices
     * and calls). */
    pathOf(hi: number, lo: number): string | undefined {
        if (!this.crcIndex) {
            this.crcIndex = new Map();
            for (const p of this.base.paths()) this.crcIndex.set(lusCrc64Halves(p).join(':'), p);
        }
        return this.crcIndex.get(`${hi >>> 0}:${lo >>> 0}`);
    }

    /**
     * A texture as _get_texture returns it: decoded with its palette, an HD one fitted to
     * `maxDim`, and the vanilla size its UVs were authored for (a pack's texture keeps the base
     * archive's size for that). Null when there's no such texture.
     */
    texture(path: string | null, tlutPath: string | null, maxDim: number): Texture | null {
        if (!path) return null;
        const key = `${path}|${tlutPath ?? ''}|${maxDim}`;
        const known = this.textures.get(key);
        if (known !== undefined) return known;
        const d = this.decode(path, tlutPath);
        const tex = d
            ? { image: fitWithin(d.image, maxDim), width: d.width, height: d.height }
            : null;
        this.textures.set(key, tex);
        return tex;
    }

    /* the full-size texture and the size its UVs were authored for (a pack's keeps the vanilla size) */
    private decode(path: string, tlutPath: string | null) {
        const key = `${path}|${tlutPath ?? ''}`;
        const known = this.decoded.get(key);
        if (known !== undefined) return known;
        const found = this.read(path);
        let d: { image: RgbaImage; width: number; height: number } | null = null;
        if (found) {
            const vanilla = found.fromMod && this.base.has(path) ? this.base.read(path) : undefined;
            const size = vanilla ? readOtexSize(vanilla) : null;
            const image = decodeOtex(found.raw, this.palette(tlutPath));
            if (image)
                d = {
                    image,
                    width: size?.width ?? image.width,
                    height: size?.height ?? image.height,
                };
        }
        this.decoded.set(key, d);
        return d;
    }

    /* _get_tlut: a palette texture's colours, RGBA8 entries */
    private palette(path: string | null): Uint8Array | null {
        if (!path) return null;
        const found = this.read(path);
        return (found && decodeOtex(found.raw)?.pixels) ?? null;
    }
}

/** A decoded texture, and the size its UVs were authored for. */
export interface Texture {
    image: RgbaImage;
    width: number;
    height: number;
}
