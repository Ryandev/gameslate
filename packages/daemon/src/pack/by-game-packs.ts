import {
    guard,
    guardNotNull,
    resolveNamedConditionsOf,
    type GamePack,
    type PackViewContext,
} from '@mabelguide/sdk';
import type { OpenGames } from '@mabelguide/sdk/host';
import type { PackAnswer, PackSource } from './pack-source.js';

/*
 * The packs of the plugins by game: a game's pack is asked for by opening its file (GAMECODE-09),
 * once for each load, and the answer is kept, a refusal too, so a page asking again never opens a
 * game twice (GAMECODE-14). The kept pack's code is not tied to the sandbox it came from: it asks
 * for the game open again, so a game closed for a third doesn't leave views that throw.
 */
export function byGamePacks(games: ReadonlyMap<string, OpenGames>): PackSource {
    const answers = new Map<string, PackAnswer>();
    const gameOf = (gameId: string) => {
        const open = games.get(gameId);
        guardNotNull(open, `no loaded plugin by game has a pack for ${gameId}`);
        return open;
    };
    return {
        lists: gameId => games.has(gameId),
        ask: gameId => {
            const kept = answers.get(gameId);
            if (kept) return kept;
            const answer = answerFor(gameId, gameOf(gameId));
            if (answer.kind !== 'passing') answers.set(gameId, answer);
            return answer;
        },
    };
}

function answerFor(gameId: string, open: OpenGames): PackAnswer {
    const opened = open.attempt(gameId);
    if ('reason' in opened)
        return { kind: opened.passing ? 'passing' : 'unreadable', reason: opened.reason };
    const [first] = opened.live.packs;
    guardNotNull(first, `${gameId}: an opened game has its pack`);
    const current = (): GamePack => {
        const again = open.open(gameId);
        guard(typeof again !== 'string', typeof again === 'string' ? again : '');
        const [pack] = again.live.packs;
        guardNotNull(pack, `${gameId}: an opened game has its pack`);
        return pack;
    };
    const written: GamePack = {
        ...first,
        describeState: (state, context?: PackViewContext) =>
            current().describeState?.(state, context) ?? [],
        ui: {
            statusStrip: (state, context) => current().ui?.statusStrip?.(state, context) ?? null,
            timelines: (state, context) => current().ui?.timelines?.(state, context) ?? [],
        },
    };
    const r = resolveNamedConditionsOf(written.catalogue);
    if (!r.ok) return { kind: 'unreadable', reason: `${gameId}: ${r.problems.join('; ')}` };
    return { kind: 'pack', written, resolved: { ...written, catalogue: r.catalogue } };
}
