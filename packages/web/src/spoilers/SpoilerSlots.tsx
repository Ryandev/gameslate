import type { AppModel } from '../hooks/useAppModel.js';
import { SpoilerQuestion } from '../panels/SpoilerFirstOpen.js';
import type { SpoilerSettings } from '../panels/SpoilerSection.js';
import {
    gameToAskAbout,
    levelFor,
    revealsFor,
    withLevel,
    withoutReveals,
    withStartLevel,
} from './spoiler-prefs.js';

/* The shell's spoiler parts, out of App.tsx: Settings' section and the first-open question. */

/** Settings' Spoilers section for the game being played (SPOILERS-01, SPOILERS-14). */
export function spoilerSettingsOf(m: AppModel): SpoilerSettings {
    const { prefs, gameId } = m;
    const { spoilers, updateSpoilers } = prefs;
    return {
        gameTitle: gameId ? (m.manifest?.title ?? m.pack?.title ?? gameId) : null,
        level: gameId ? levelFor(spoilers, gameId) : spoilers.startLevel,
        revealed: gameId ? revealsFor(spoilers, gameId).length : 0,
        onLevel: level => {
            updateSpoilers(prev =>
                gameId ? withLevel(prev, gameId, level) : withStartLevel(prev, level),
            );
        },
        onHideRevealed: () => {
            if (gameId) updateSpoilers(prev => withoutReveals(prev, gameId));
        },
    };
}

export const spoilerQuestionFor = ({ gameId, pack, prefs }: AppModel): string | null =>
    gameToAskAbout(prefs.spoilers, gameId, pack !== undefined);

/** The first-open pop-up, over the whole app (SPOILERS-03). */
export function SpoilerQuestionSlot({ m }: { m: AppModel }) {
    return (
        <SpoilerQuestion
            spoilers={m.prefs.spoilers}
            gameId={m.gameId}
            packLoaded={m.pack !== undefined}
            titleOf={gameId => m.manifest?.title ?? m.pack?.title ?? gameId}
            onUpdate={m.prefs.updateSpoilers}
        />
    );
}
