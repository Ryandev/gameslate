import { guardNotNull, type EnemyActor } from '@mabelguide/sdk';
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
            modes={[]}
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
                    mapOptions,
                }}
            />,
            scopeAt('all'),
        ),
    ).container;
}

describe('MAP-194, MAP-195: the switches', () => {
    it('MAP-194: health bars are on for a device that never saved them, and saved as given', () => {
        expect(mapOptionsFromSaved({}).showHealthBars).toBe(true);
        expect(mapOptionsFromSaved({ showHealthBars: false }).showHealthBars).toBe(false);
        expect(mapOptionsFromSaved({ showHealthBars: 'no' }).showHealthBars).toBe(true);
    });

    it('MAP-195, MAP-360: the level bar is off for a device that never saved it', () => {
        expect(mapOptionsFromSaved({}).showLevelBar).toBe(false);
        const junk = mapOptionsFromSaved({ showLevelBar: 'yes', levelBarChosen: 'yes' });
        expect(junk.showLevelBar).toBe(false);
    });

    it.each([
        [
            'a saved "on" with no choice recorded (a default another switch saved)',
            { showLevelBar: true },
        ],
        ['a choice recorded as not made', { showLevelBar: true, levelBarChosen: false }],
        ['a choice of off', { showLevelBar: false, levelBarChosen: true }],
    ])('MAP-361: %s reads as off', (_why, saved) => {
        expect(mapOptionsFromSaved(saved).showLevelBar).toBe(false);
    });

    it('MAP-361: an "on" the player chose is kept', () => {
        const on = mapOptionsFromSaved({ showLevelBar: true, levelBarChosen: true });
        expect([on.showLevelBar, on.levelBarChosen]).toEqual([true, true]);
    });

    it('MAP-194, MAP-195, MAP-360: health bars start on, the level bar off, and a tap flips each', () => {
        const { ui, changes } = popover();
        const row = (label: string) => {
            const found = ui.button(label);
            if (!found) throw new Error(`no "${label}" row`);
            return found;
        };
        expect(row('Health bars').querySelector('.switch.on')).not.toBeNull();
        expect(row('Level bar').querySelector('.switch.on')).toBeNull();
        ui.click(row('Health bars'));
        ui.click(row('Level bar'));
        expect(changes.map(c => [c.showHealthBars, c.showLevelBar])).toEqual([
            [false, false],
            [true, true],
        ]);
    });

    it('MAP-361: a tap on "Level bar" records the choice, and a tap on another row keeps it', () => {
        const { ui, changes } = popover();
        const row = ui.button('Level bar');
        if (!row) throw new Error('no "Level bar" row');
        ui.click(row);
        expect(changes[0]?.levelBarChosen).toBe(true);
        const chosen = popover({
            options: mapOptionsFromSaved({ showLevelBar: true, levelBarChosen: true }),
        });
        const health = chosen.ui.button('Health bars');
        if (!health) throw new Error('no "Health bars" row');
        chosen.ui.click(health);
        expect([chosen.changes[0]?.showLevelBar, chosen.changes[0]?.levelBarChosen]).toEqual([
            true,
            true,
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

    it('MAP-194: off, the level bar stays; a boss has no pinned bar either way (MAP-300)', () => {
        const c = bars({ ...mapOptionsFromSaved({}), showHealthBars: false, showLevelBar: true });
        expect(c.querySelector('.boss-bar')).toBeNull();
        expect(c.querySelector('.level-bar-text')).not.toBeNull();
        expect(bars(mapOptionsFromSaved({})).querySelector('.boss-bar')).toBeNull();
    });

    it('MAP-195: off, no level bar', () => {
        const c = bars({ ...mapOptionsFromSaved({}), showLevelBar: false });
        expect(c.querySelector('.level-bar-text')).toBeNull();
        expect(c.innerHTML).toBe('');
    });

    it('MAP-360: a device that never chose it draws no level bar', () => {
        expect(bars(mapOptionsFromSaved({})).querySelector('.level-bar-text')).toBeNull();
    });

    it('MAP-195: on, the level bar is drawn', () => {
        const on = mapOptionsFromSaved({ showLevelBar: true, levelBarChosen: true });
        expect(bars(on).querySelector('.level-bar-text')).not.toBeNull();
    });
});
