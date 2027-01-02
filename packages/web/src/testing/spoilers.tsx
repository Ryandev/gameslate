import type { ReactElement } from 'react';
import type { Catalogue, GameManifest, GameState, NextGoal, SpoilerLevel } from '@mabelguide/sdk';
import type { DrawnPinContext } from '../prompt/drawn-pin.js';
import { buildSpoilerScope, type SpoilerScope } from '../spoilers/spoiler-scope.js';
import { SpoilersProvider } from '../widgets/Spoilers.js';

/* A game's spoiler scope for a test, and a widget rendered under it (docs/specs/spoilers.md). */

export function scopeAt(
    level: SpoilerLevel,
    over: {
        catalogue?: Catalogue;
        state?: GameState | null;
        manifest?: GameManifest | null;
        reveals?: string[];
        visited?: string[];
        /** the player's place now; the state's when not given */
        here?: string;
        /** what Next names for the goal pins (MAP-440); none: Next shows nothing */
        nextGoal?: NextGoal | null;
    } = {},
): SpoilerScope {
    const scope = buildSpoilerScope({
        level,
        reveals: over.reveals ?? [],
        catalogue: over.catalogue,
        state: over.state ?? null,
        manifest: over.manifest ?? null,
        visited: new Set(over.visited ?? []),
        here: 'here' in over ? over.here : over.state?.locationId,
    });
    return 'nextGoal' in over ? { ...scope, nextGoal: over.nextGoal ?? null } : scope;
}

/** What the Map draws at a level, for a step's picture. */
export const drawnAt = (level: SpoilerLevel, state: GameState | null = null): DrawnPinContext => ({
    scope: scopeAt(level, { state }),
    state,
    pinRules: [],
    pinCategories: undefined,
    manualDoneForGame: undefined,
    ctx: {},
});

/** `ui` under `scope`; `onReveal` hears each Reveal pressed. */
export function underSpoilers(
    ui: ReactElement,
    scope: SpoilerScope,
    onReveal: (key: string) => void = () => {},
): ReactElement {
    return <SpoilersProvider value={{ scope, reveal: onReveal }}>{ui}</SpoilersProvider>;
}
