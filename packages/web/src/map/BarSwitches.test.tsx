import { guardNotNull, type EnemyActor } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import type { MapOptions } from './map-types.js';
import { MapOptionsPopover } from './MapOptions.js';
import { useLiveActors } from '../hooks/useLiveActors.js';
import { MapStatusBars } from './MapStatusBars.js';

/* MAP-194, MAP-195: Map Options' "Health bars" and "Level bar" switches. */

const first = oneLayerMap([]).layers[0];
guardNotNull(first, 'the fixture map has a layer');
const layer = first;
const hurt: EnemyActor = {
    id: 'e1',
    label: 'Dracula',
    x: 10,
    y: 0,
    z: 10,
    health: { left: 3, full: 9 },
};
const boss: EnemyActor = { ...hurt, boss: true };
const catalogue = packData({
    levelProgress: { toNext: 'next', step: 'step', level: 'lv' },
}).catalogue;

function popover(over: Partial<Parameters<typeof MapOptionsPopover>[0]> = {}) {
    const changes: MapOptions[] = [];
    const ui = render(
        <MapOptionsPopover
            options={mapOptionsFromSaved({})}
            onChange={next => changes.push(next)}
            hasLocalMaps={false}
            hasPlaceNames={false}
            hasHealthBars
            hasLevelBar
            markedPinCount={0}
            onResetMarkedPins={() => {}}
            onClose={() => {}}
            categories={[]}
            onToggleCategory={() => {}}
            cellLists={[]}
            onToggleCellList={() => {}}
            {...over}
        />,
    );
    return { ui, changes };
}

function enemiesDrawn(mapOptions: Pick<MapOptions, 'showHealthBars'>) {
    const map = oneLayerMap([]);
    const gameState = state({ position: null, enemies: [hurt] });
    let seen: EnemyActor[] = [];
    const Probe = () => {
        seen = useLiveActors(
            gameState,
            { showEnemies: true, showNpcs: true, ...mapOptions },
            layer,
            map.layers,
        ).enemies;
        return null;
    };
    render(underSpoilers(<Probe />, scopeAt('all', { state: gameState })));
    return seen;
}

function bars(mapOptions: MapOptions) {
    const s = state({ counters: { next: 320, step: 400, lv: 13 }, enemies: [boss] });
    return render(
        underSpoilers(
            <MapStatusBars
                p={{
                    catalogue,
                    gameState: s,
                    actorNotes: null,
                    mapConfig: oneLayerMap([]),
                    mapOptions,
                }}
            />,
            scopeAt('all'),
        ),
    ).container;
}

describe('MAP-194, MAP-195: the switches', () => {
    it('MAP-194: both are on for a device that never saved them, and saved as given', () => {
        const fresh = mapOptionsFromSaved({});
        expect([fresh.showHealthBars, fresh.showLevelBar]).toEqual([true, true]);
        const off = mapOptionsFromSaved({ showHealthBars: false, showLevelBar: false });
        expect([off.showHealthBars, off.showLevelBar]).toEqual([false, false]);
        expect(mapOptionsFromSaved({ showHealthBars: 'no' }).showHealthBars).toBe(true);
    });

    it('MAP-194, MAP-195: the rows sit under "Map view", on, and a tap saves each off', () => {
        const { ui, changes } = popover();
        for (const label of ['Health bars', 'Level bar']) {
            const row = ui.button(label);
            if (!row) throw new Error(`no "${label}" row`);
            expect(row.querySelector('.chk.on')).not.toBeNull();
            ui.click(row);
        }
        expect(changes.map(c => [c.showHealthBars, c.showLevelBar])).toEqual([
            [false, true],
            [true, false],
        ]);
    });

    it('MAP-194, MAP-195: each row is offered only where the game or pack has its bar', () => {
        const none = popover({ hasHealthBars: false, hasLevelBar: false }).ui;
        expect(none.text()).not.toMatch(/Health bars|Level bar/);
        expect(popover({ hasLevelBar: false }).ui.button('Level bar')).toBeUndefined();
        expect(popover({ hasHealthBars: false }).ui.button('Health bars')).toBeUndefined();
    });

    it('MAP-194: off, a hurt enemy keeps its pin but not its health, so no bar; on or unset, it has', () => {
        const kept = (o: Pick<MapOptions, 'showHealthBars'>) =>
            enemiesDrawn(o).map(e => [e.id, e.health?.left]);
        expect(kept({ showHealthBars: false })).toEqual([['e1', undefined]]);
        expect(kept({ showHealthBars: true })).toEqual([['e1', 3]]);
        expect(kept({})).toEqual([['e1', 3]]);
    });

    it('MAP-194: off, no boss bar; the level bar stays', () => {
        const c = bars({ ...mapOptionsFromSaved({}), showHealthBars: false });
        expect(c.querySelector('.boss-bar')).toBeNull();
        expect(c.querySelector('.level-bar-text')).not.toBeNull();
    });

    it('MAP-195: off, no level bar; the boss bar stays', () => {
        const c = bars({ ...mapOptionsFromSaved({}), showLevelBar: false });
        expect(c.querySelector('.level-bar-text')).toBeNull();
        expect(c.querySelector('.boss-bar')).not.toBeNull();
    });

    it('MAP-194, MAP-195: on, both are drawn; both off, nothing is', () => {
        const on = bars(mapOptionsFromSaved({}));
        expect(on.querySelector('.boss-bar')).not.toBeNull();
        expect(on.querySelector('.level-bar-text')).not.toBeNull();
        const off = bars({
            ...mapOptionsFromSaved({}),
            showHealthBars: false,
            showLevelBar: false,
        });
        expect(off.innerHTML).toBe('');
    });
});
