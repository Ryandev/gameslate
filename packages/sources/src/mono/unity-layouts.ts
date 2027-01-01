import type { UnityNative, UnityNativeOffsets } from '@mabelguide/sdk';
import type { LoadedModule } from '../memory.js';
import { UNITY_PLAYERS } from './mono-layouts.js';
import { NotYet, type MonoProcess } from './mono-memory.js';

/*
 * Where each build of Unity itself keeps where an object stands, in its own (native) memory
 * (docs/specs/unity-mono.md, "Where an object stands"). One entry per exact engine: a build that
 * isn't here is refused, no nearby entry is tried. `unity-library.test.ts` checks an entry against
 * the engine's own code.
 */

export interface UnityLayout {
    /** the Unity version it was measured on */
    readonly unity: string;
    /** of the file that holds the engine: `UnityPlayer.so`, or the program where there is none */
    readonly buildId: string;
    /** what `seen`'s kinds count from: nothing, in a program linked to one address, or where the file
     * is loaded, which each run chooses */
    readonly kindsFrom: 'zero' | 'the file';
    readonly offsets: UnityNativeOffsets & Required<Pick<UnityNativeOffsets, 'seen'>>;
}

/*
 * Unity 2017.4.40f1's Linux player, from Blasphemous, read off the engine's own functions on
 * 2026-12-25 (each found by the name it is registered under for C#):
 * - `Component.get_transform`: the engine half, the GameObject, its components, the first of them;
 * - `Transform.get_position`: the tree and the number in it, the places, the parents, the size and
 *   the parts of a place, and how they add up;
 * - the function that gives every transform of a tree its tree and number: the tree's transforms.
 * Whether an object can be seen, the same way:
 * - `GameObject.get_activeInHierarchy`: the byte it answers from, 0xff until it is worked out;
 * - `Renderer.get_enabled` calls through the renderer's class: 11 class tables in the engine hold
 *   the one function it reaches, which loads the byte. A component's first word is its class's table,
 *   at a fixed address, since this engine is a program linked to one. Each is named by the fields its
 *   loader names (`m_FlipX` is a sprite's, whose constructor sets the colour below);
 * - `SpriteRenderer.get_color`: the four parts of the colour, alpha the last.
 * The `asr` crate (Apache-2.0 or MIT) measured the same GameObject and components for 2017.3.0f1.
 */
const SPRITE_2017_4 = 0x2460cf0;
const UNITY_2017_4: UnityLayout = {
    unity: '2017.4.40f1',
    buildId: 'c25a070b81b5c2cfe297457cf768cd9f8ee1862e',
    kindsFrom: 'zero',
    offsets: {
        cachedPointer: 0x10,
        gameObject: 0x30,
        components: 0x30,
        firstComponent: 0x08,
        tree: 0x38,
        index: 0x40,
        places: 0x08,
        parents: 0x10,
        transforms: 0x20,
        place: { bytes: 0x30, rotation: 0x10, scale: 0x20 },
        seen: {
            active: 0x5f,
            enabled: 0x178,
            renderers: [
                0x245e8b0, // LineRenderer
                0x245ead0, // BillboardRenderer
                0x245ef90, // TrailRenderer
                0x2460870, // SkinnedMeshRenderer
                0x2460a90, // MeshRenderer
                SPRITE_2017_4,
                0x2460fd0, // Renderer
                0x246b2b0, // ParticleSystemRenderer
                0x247cfd0, // ParticleRenderer
                0x24816f0, // SpriteMask
                0x2482810, // TilemapRenderer
            ],
            sprite: { kind: SPRITE_2017_4, alpha: 0x1c0 },
        },
    },
};

/*
 * Unity 2017.4.40f1's Windows player, `UnityPlayer.dll`, from Blasphemous, named by the GUID of its own
 * PDB. Read off the engine's own functions on 2026-12-29, the same ones as Linux's above, and every
 * place in an object is the same. The 11 class tables hold one function that says whether a renderer
 * is enabled, and are named by the fields their loaders name, the same 11 kinds.
 */
const SPRITE_2017_4_WINDOWS = 0x1130658;
const UNITY_2017_4_WINDOWS: UnityLayout = {
    unity: '2017.4.40f1',
    buildId: 'edbffdf116abea4389f39cd669cb3f9d',
    kindsFrom: 'the file',
    offsets: {
        ...UNITY_2017_4.offsets,
        seen: {
            active: 0x5f,
            enabled: 0x178,
            renderers: [
                0x10e7610, // Renderer
                0x10e77c0, // LineRenderer
                0x10e8038, // TrailRenderer
                0x10eba98, // ParticleSystemRenderer
                0x112e258, // BillboardRenderer
                0x112ff40, // MeshRenderer
                0x11303c8, // SkinnedMeshRenderer
                SPRITE_2017_4_WINDOWS,
                0x11b0798, // ParticleRenderer
                0x11b72d8, // SpriteMask
                0x11ba3a8, // TilemapRenderer
            ],
            sprite: { kind: SPRITE_2017_4_WINDOWS, alpha: 0x1c0 },
        },
    },
};

export const UNITY_LAYOUTS: readonly UnityLayout[] = [UNITY_2017_4, UNITY_2017_4_WINDOWS];

/** A layout's offsets in this run, whose engine is loaded at `base`. */
export function offsetsAt(
    { kindsFrom, offsets }: UnityLayout,
    base: bigint,
): UnityLayout['offsets'] {
    if (kindsFrom === 'zero') return offsets;
    const { seen } = offsets;
    const here = (kind: number) => kind + Number(base);
    return {
        ...offsets,
        seen: {
            ...seen,
            renderers: seen.renderers.map(here),
            sprite: { ...seen.sprite, kind: here(seen.sprite.kind) },
        },
    };
}

/* the id of the engine file's build, null when it has none to give */
function engineBuildId(build: LoadedModule['build']): string | null {
    return build.kind === 'id' ? build.id : null;
}

/** What is known of the engine the game runs on. */
export function unityNativeOf(
    game: Pick<MonoProcess, 'buildId' | 'findModule'>,
    layouts: readonly UnityLayout[] = UNITY_LAYOUTS,
): UnityNative {
    const loaded = UNITY_PLAYERS.map(name => ({ file: name, player: game.findModule(name) }));
    const { file, player } = loaded.find(l => l.player !== null) ?? {
        file: 'the program',
        player: null,
    };
    if (player?.build.kind === 'unreadable') throw new NotYet(`${file} to be readable`);
    const buildId = player ? engineBuildId(player.build) : game.buildId;
    const layout = layouts.find(l => l.buildId === buildId);
    if (layout) return { kind: 'known', offsets: offsetsAt(layout, player?.base ?? 0n) };
    const said = buildId === null ? 'no build id' : `build ${buildId}`;
    return {
        kind: 'refused',
        reason: `Mabel can't read where things are in this version of Unity (${file}: ${said})`,
    };
}
