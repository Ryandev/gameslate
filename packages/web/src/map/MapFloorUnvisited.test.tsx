import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpoilerLevel } from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import { floorUnvisited } from './floorUnvisited.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { cellMap, oneLayerMap, pos, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-377, MAP-378: a floor nobody has been on says so */

const NONE = { a: false, b: false };
const LINE = "You haven't been on this floor yet.";

function layerOf(cells: string[]) {
    const [layer] = cellMap([], cells).layers;
    if (!layer) throw new Error('no layer');
    return layer;
}

describe('MAP-377: floorUnvisited', () => {
    const at = (level: SpoilerLevel, flags: Record<string, boolean>, here = false) =>
        floorUnvisited({
            layer: layerOf(['a', 'b']),
            level,
            state: state({ flags }),
            playerHere: here,
        });

    it.each<[SpoilerLevel, Record<string, boolean>, boolean, boolean]>([
        ['found', NONE, false, true],
        /* a flag the state doesn't hold is unknown, not "not found" */
        ['found', {}, false, false],
        ['found', { a: true, b: false }, false, false],
        ['found', NONE, true, false],
        ['all', NONE, false, false],
    ])('at %s with flags %j, player here %s: %s', (level, flags, here, said) => {
        expect(at(level, flags, here)).toBe(said);
    });

    it('is not said with no state read, or for a floor that holds no cells back', () => {
        expect(
            floorUnvisited({
                layer: layerOf(['a']),
                level: 'found',
                state: null,
                playerHere: false,
            }),
        ).toBe(false);
        const [plain] = oneLayerMap([]).layers;
        if (!plain) throw new Error('no layer');
        expect(
            floorUnvisited({ layer: plain, level: 'found', state: state(), playerHere: false }),
        ).toBe(false);
    });
});

describe('MAP-377: the Map says it', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const draw = (
        level: SpoilerLevel,
        flags: Record<string, boolean>,
        at = null as null | ReturnType<typeof pos>,
    ) => {
        const gameState = state({ position: at, flags });
        return render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState,
                        mapConfig: cellMap([], ['a', 'b']),
                        positionRef: { current: at },
                    })}
                />,
                scopeAt(level, { state: gameState }),
            ),
        ).container.textContent;
    };

    it('says it for a floor with nothing found and nobody on it', () => {
        expect(draw('found', NONE)).toContain(LINE);
    });
    it('does not once a cell is found, at level 3, or with the player on the floor', () => {
        expect(draw('found', { a: true, b: false })).not.toContain(LINE);
        expect(draw('all', NONE)).not.toContain(LINE);
        expect(draw('found', NONE, pos(0, 0, 0))).not.toContain(LINE);
    });
});
