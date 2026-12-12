import {
    type Alterations as AlterationsOf,
    type Poke,
    type PokeRules,
    isPokedIn,
    markPokedSnapshotsIn,
    parsePokeFileIn,
    parsePokeIn,
    pokeLuaIn,
    pokeProblem as pokeProblemIn,
    pokedFramesIn,
    pokesFromIn,
    readAlterationsIn,
} from '../common/poke.js';
import { N64_LUA_RAM } from './n64-lua-ram.js';
import { isPadInput, type PadInput } from './boot-steps.js';

/*
 * `--poke` on an N64 run (common/poke.ts has how pokes are read, filed and scripted): writes go
 * into RDRAM, big-endian as the dumps read it, and a press holds an N64 pad input.
 */

export {
    POKE_AFTER_FRAMES,
    POKE_TYPES,
    type Poke,
    type PokeType,
    type PokedRun,
    holdEnd,
    markPoked,
    planPokedRun,
    pokeBits,
    pokeSnapshotFrames,
    pokesKey,
    writePokes,
} from '../common/poke.js';

const N64_POKES: PokeRules<PadInput> = { ram: N64_LUA_RAM, isButton: isPadInput };

/** What a run does besides play its movie: RAM it writes and buttons it presses. */
export type Alterations = AlterationsOf<PadInput>;

export const pokeProblem = (p: Pick<Poke, 'type' | 'address' | 'value'>) =>
    pokeProblemIn(N64_LUA_RAM, p);
/** `1500:u16@0x801cab3a=1234[:hold]`: one poke, checked against RDRAM and its width. */
export const parsePoke = (spec: string, reason?: string) => parsePokeIn(N64_LUA_RAM, spec, reason);
export const parsePokeFile = (text: string, file: string) =>
    parsePokeFileIn(N64_LUA_RAM, text, file);
export const pokesFrom = (
    flags: ReadonlyMap<string, string>,
    length: number,
    read: (file: string) => string,
) => pokesFromIn(N64_LUA_RAM, flags, length, read);
export const readAlterations = (snapshotDir: string) => readAlterationsIn(N64_POKES, snapshotDir);
/** The pokes filed beside the snapshots in `snapshotDir`, or null for a run that altered nothing. */
export const readPokes = (snapshotDir: string): readonly Poke[] | null =>
    readAlterations(snapshotDir)?.pokes ?? null;
export const markPokedSnapshots = (snapshotDir: string, snapshots: ReadonlyMap<number, string>) =>
    markPokedSnapshotsIn(N64_POKES, snapshotDir, snapshots);
export const isPoked = (dir: string) => isPokedIn(N64_POKES, dir);
export const pokedFrames = (snapshotDir: string, frames: readonly number[]) =>
    pokedFramesIn(N64_POKES, snapshotDir, frames);
/** The Lua `poke(n)` of an N64 run: RDRAM, big-endian. */
export const pokeLua = (pokes: readonly Poke[]) => pokeLuaIn(N64_LUA_RAM, pokes);
