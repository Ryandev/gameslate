import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Condition, SpoilerLevel } from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import { floorsDrawn } from '../spoilers/floorSpoilers.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* SPOILERS-36: a floor's reveal keeps its button off the Map's floor list below level 3. */

const UNLOCKED: Condition = { flag: 'unlocked' };

/* three floors: the first and last have no reveal, the middle one waits for the flag */
function floorsWith(reveal: Condition | undefined) {
    const map = oneLayerMap([]);
    const [base] = map.layers;
    if (!base) throw new Error('no layer');
    return {
        ...map,
        layers: [
            { ...base, id: 'main', name: 'Main stage' },
            { ...base, id: 'bonus', name: 'Secret stage', revealWhen: reveal },
            { ...base, id: 'last', name: 'Last stage' },
        ],
    };
}

function buttons(level: SpoilerLevel, flags: Record<string, boolean>, reveal = UNLOCKED) {
    const gameState = state({ position: null, flags });
    const r = render(
        underSpoilers(
            <MapPanel {...props({ gameState, mapConfig: floorsWith(reveal) })} />,
            scopeAt(level, { state: gameState }),
        ),
    );
    return [...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent);
}

describe('SPOILERS-36: the Map draws a floor by its reveal', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each<[SpoilerLevel, Record<string, boolean>, string[]]>([
        ['found', {}, ['Main stage', 'Last stage']],
        ['left', {}, ['Main stage', 'Last stage']],
        ['left', { unlocked: false }, ['Main stage', 'Last stage']],
        ['left', { unlocked: true }, ['Main stage', 'Secret stage', 'Last stage']],
        ['found', { unlocked: true }, ['Main stage', 'Secret stage', 'Last stage']],
        ['all', {}, ['Main stage', 'Secret stage', 'Last stage']],
    ])('at level %s with flags %j, the buttons are %j', (level, flags, names) => {
        expect(buttons(level, flags)).toEqual(names);
    });

    it('leaves a floor out of the dropdown too, so no option names it', () => {
        const gameState = state({ position: null });
        const r = render(
            underSpoilers(
                <MapPanel {...props({ gameState, mapConfig: floorsWith(UNLOCKED) })} />,
                scopeAt('left', { state: gameState }),
            ),
        );
        expect(r.container.textContent).not.toContain('Secret stage');
    });
});

describe('SPOILERS-36: floorsDrawn', () => {
    const floors = floorsWith(UNLOCKED).layers;
    const ids = (level: SpoilerLevel, shown: string, flags = {}) =>
        floorsDrawn(floors, shown, level, state({ flags })).map(f => f.id);

    it('keeps the floor that is shown, since the player has seen it', () => {
        expect(ids('left', 'bonus')).toEqual(['main', 'bonus', 'last']);
        expect(ids('left', 'main')).toEqual(['main', 'last']);
    });

    it('draws no gated floor when the state is not read', () => {
        expect(floorsDrawn(floors, 'main', 'left', null).map(f => f.id)).toEqual(['main', 'last']);
    });
});
