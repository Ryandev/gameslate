import type { GameState, ObjectiveMeta } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { state } from '../testing/fixtures.js';
import { ObjectiveRow } from './MissionsPanel.js';

const lamp: ObjectiveMeta = { id: 'light', label: 'Light the cave', completedByItems: ['lamp'] };

function renderRow(gameState: GameState, shuffled = false) {
    return render(
        <ObjectiveRow
            obj={lamp}
            gameState={gameState}
            locationTitle="Cave"
            canPinBase
            isPinned={false}
            shuffled={shuffled}
            sendSpotlight={() => undefined}
            askCompanion={() => Promise.resolve()}
        />,
    );
}

/* the row's words, with its marks' spoken labels (Done is a tick) */
const said = (r: { text: () => string; container: HTMLElement }) =>
    [
        r.text(),
        ...[...r.container.querySelectorAll('[role="img"]')].map(m => m.getAttribute('aria-label')),
    ].join(' ');

describe('ObjectiveRow', () => {
    it.each<[string, GameState, string]>([
        ['done by its item', state({ inventory: ['lamp'] }), 'Done'],
        ['open: a pin to chase', state({ inventory: [] }), 'On Map'],
    ])('%s', (_name, gameState, shown) => {
        expect(said(renderRow(gameState))).toContain(shown);
    });

    /* fail-loud: unknown is not false. An unread inventory can't say the item isn't held */
    it("says Not tracked, not Active or On Map, while the inventory isn't read", () => {
        const { inventory: _read, ...unread } = state();
        const r = renderRow(unread);
        expect(r.text()).toContain('Not tracked');
        expect(r.text()).not.toContain('On Map');
        expect(r.text()).not.toContain('Active');
    });

    /* Regression: in a shuffled run (or one not known to be plain) an objective its item decides
     * showed Active with a pin to chase, though holding or lacking the item proves nothing */
    it.each([
        ['not held', state({ inventory: [] })],
        ['held', state({ inventory: ['lamp'] })],
    ])('says Not tracked where items may be shuffled, the item %s', (_name, gameState) => {
        const r = renderRow(gameState, true);
        expect(r.text()).toContain('Not tracked');
        expect(r.text()).not.toContain('On Map');
    });

    it('shows what the game reports where items may be shuffled', () => {
        const r = renderRow(state({ inventory: [], objectives: { light: 'complete' } }), true);
        expect(r.container.querySelector('.guide-mark.is-done')?.getAttribute('aria-label')).toBe(
            'Done',
        );
    });
});
