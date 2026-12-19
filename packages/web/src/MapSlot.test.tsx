import { describe, expect, it } from 'vitest';
import type { AppModel } from './hooks/useAppModel.js';
import { NoMap } from './MapSlot.js';
import { state } from './testing/fixtures.js';
import { render } from './testing/render.js';

/* The Map with no map for the place, from the app model: what NoMap hands the placeholder. */
function model(): Parameters<typeof NoMap>[0]['m'] {
    return {
        gameState: state({ phase: 'title', locationId: 'menus' }),
        pack: undefined,
        localAssets: { extraction: 'built' },
        loc: { locationTitle: 'Menus', locMeta: undefined },
        nudge: { nudgeCard: null, runMapNudge: () => Promise.resolve() },
        registryStatus: 'ready',
    } as unknown as Pick<
        AppModel,
        'gameState' | 'pack' | 'localAssets' | 'loc' | 'nudge' | 'registryStatus'
    >;
}

describe('NoMap', () => {
    it.each([
        [false, "On the game's title screen: the map shows once you're playing."],
        [true, "No game is live: the map shows once you're playing."],
    ])(
        'MAP-35: the place shown as last played (%s) decides whether the title screen is said',
        (lastPlayed, said) => {
            const t = render(<NoMap m={model()} place={{ title: 'Menus', lastPlayed }} />);
            expect(t.text()).toContain(said);
        },
    );
});
