import { useEffect } from 'react';
import type { GameState } from '@gameslate/sdk';

/* MAP-344: the games that have given an enemy's health this session, learned where the state
 * arrives (the Map panel), whether or not a card is open. Written in an effect, never in a render. */
const gaveHealth = new Set<string>();

/**
 * Whether the game's live enemies carry health: true now, or once any did this session. Kept per
 * game, so another game starts afresh; a state with no game id knows only the present.
 */
export function useGameGaveHealth(
    gameId: string | null | undefined,
    gameState: GameState | null,
): boolean {
    const now = gameState?.enemies?.some(e => e.health) ?? false;
    useEffect(() => {
        if (now && gameId != null) gaveHealth.add(gameId);
    }, [now, gameId]);
    return now || (gameId != null && gaveHealth.has(gameId));
}
