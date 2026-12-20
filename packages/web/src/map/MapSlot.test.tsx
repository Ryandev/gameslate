import { describe, expect, it } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { NoMap } from './MapSlot.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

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
    it('MAP-35: a game on its title screen says the map shows once you are playing', () => {
        const t = render(<NoMap m={model()} />);
        expect(t.text()).toContain(
            "On the game's title screen: the map shows once you're playing.",
        );
    });
});
