/*
 * A GameCube disc's header (the first bytes of an `.iso`/`.gcm` image, as Dolphin reads it): the
 * game id (`GZLE01`: game code and maker), the disc number and the revision, and the magic word
 * that says it is a GameCube disc (a Wii disc has another, at 0x18, and isn't read here).
 */

import { guard } from '@mabelguide/sdk';

/** How much of the header identifying a disc reads. */
export const GAMECUBE_HEADER_BYTES = 0x20;
/** The game id's length: four characters of game code, two of maker. */
export const GAMECUBE_GAME_ID_BYTES = 6;

const DISC_NUMBER_OFFSET = 0x06;
const REVISION_OFFSET = 0x07;
const MAGIC_OFFSET = 0x1c;
const GAMECUBE_MAGIC = 0xc2339f3d;
/* what Nintendo's ids are made of; anything else is a header that isn't one */
const GAME_ID = /^[A-Z0-9]{6}$/;

/** What a GameCube disc's header says about it. */
export interface GameCubeDisc {
    /** game code and maker, `GZLE01` */
    gameId: string;
    /** 0 for the first disc of a game on two */
    discNumber: number;
    revision: number;
}

/** A GameCube build id: the game id and its revision (`GZLE01.00`), and the disc after the
 * first of a game on two (`GXXE01.00.d2`): each disc is its own image, pinned by its own sha1. */
export const GAMECUBE_BUILD_ID = /^[A-Z0-9]{6}\.\d{2,3}(?:\.d\d{1,3})?$/;

export function gameCubeBuildId(disc: GameCubeDisc): string {
    const id = `${disc.gameId}.${String(disc.revision).padStart(2, '0')}`;
    return disc.discNumber === 0 ? id : `${id}.d${disc.discNumber + 1}`;
}

/**
 * The disc a header describes; null when it isn't a GameCube disc's (too short, or without the
 * magic word). Throws when it carries the magic word but no game id: a GameCube disc that can't be
 * named is said, not taken for another console's.
 */
export function readGameCubeDisc(head: Uint8Array): GameCubeDisc | null {
    if (head.length < GAMECUBE_HEADER_BYTES) return null;
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (view.getUint32(MAGIC_OFFSET, false) !== GAMECUBE_MAGIC) return null;
    const gameId = String.fromCharCode(...head.subarray(0, GAMECUBE_GAME_ID_BYTES));
    guard(
        GAME_ID.test(gameId),
        `a GameCube disc header whose game id isn't six letters and digits (${JSON.stringify(gameId)})`,
    );
    return {
        gameId,
        discNumber: view.getUint8(DISC_NUMBER_OFFSET),
        revision: view.getUint8(REVISION_OFFSET),
    };
}
