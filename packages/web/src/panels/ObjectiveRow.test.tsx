import type { GameState, ObjectiveMeta } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { state } from '../testing/fixtures.js';
import { ObjectiveRow } from './MissionsPanel.js';

const lamp: ObjectiveMeta = { id: 'light', label: 'Light the cave', completedByItems: ['lamp'] };

function renderRow(gameState: GameState) {
    return render(
        <ObjectiveRow
            obj={lamp}
            gameState={gameState}
            locationTitle="Cave"
            canPinBase
            isPinned={false}
            shuffled={false}
            sendSpotlight={() => undefined}
            askCompanion={() => Promise.resolve()}
        />,
    );
}

describe('ObjectiveRow', () => {
    it.each<[string, GameState, string]>([
        ['done by its item', state({ inventory: ['lamp'] }), 'Done'],
        ['open: a pin to chase', state({ inventory: [] }), 'On Map'],
    ])('%s', (_name, gameState, shown) => {
        expect(renderRow(gameState).text()).toContain(shown);
    });

    /* fail-loud: unknown is not false. An unread inventory can't say the item isn't held */
    it("says Not tracked, not Active or On Map, while the inventory isn't read", () => {
        const { inventory: _read, ...unread } = state();
        const r = renderRow(unread);
        expect(r.text()).toContain('Not tracked');
        expect(r.text()).not.toContain('On Map');
        expect(r.text()).not.toContain('Active');
    });
});
