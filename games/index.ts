import type { GamePack } from '@gameslate/sdk';
import twoShip from './2ship2harkinian/pack.js';
import perfectDark from './perfect-dark/pack.js';
import shipOfHarkinian from './ship-of-harkinian/pack.js';
import timeSplitters2 from './timesplitters-2/pack.js';

/** Every game pack. Shared code looks packs up here and never branches on a game id. */
export const packs: readonly GamePack[] = [shipOfHarkinian, twoShip, perfectDark, timeSplitters2];

export function findPack(gameId: string | null | undefined): GamePack | undefined {
    return gameId ? packs.find(p => p.id === gameId) : undefined;
}
