import { describe, expect, it } from 'vitest';
import type { GameManifest, PlaceName, SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { placeNamesToDraw } from './MapPlaceNames.js';
import { playerPlaceOf } from '../spoilers/spoiler-scope.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-31: a layer's place names are text over the map, drawn as the spoiler level allows. */

const here = state({ position: null, locationId: 'temple' });
const NAMES: PlaceName[] = [
    { label: 'Courtyard', world: [20, 0, 20], area: 'courtyard' },
    { label: 'Great Hall', world: [60, 0, 60], area: 'temple' },
    { label: 'Old Well', world: [40, 0, 80], area: 'well' },
    { label: 'Rampart', world: [80, 0, 20] },
];

function mountAt(level: SpoilerLevel, visited: string[] = [], showPlaceNames?: boolean) {
    const config = oneLayerMap([]);
    const [layer] = config.layers;
    if (!layer) throw new Error('no layer');
    return render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState: here,
                    mapConfig: { ...config, layers: [{ ...layer, placeNames: NAMES }] },
                    mapOptions: { ...props().mapOptions, showPlaceNames },
                })}
            />,
            scopeAt(level, { state: here, visited }),
        ),
    ).container;
}

const namesDrawn = (level: SpoilerLevel, visited: string[] = []) =>
    [...mountAt(level, visited).querySelectorAll('.map-place-name')].map(el => el.textContent);

describe('MAP-31: place names on the map', () => {
    it.each<[SpoilerLevel, string[], string[]]>([
        /* the player's own area first, so it is placed first */
        ['all', [], ['Great Hall', 'Courtyard', 'Old Well', 'Rampart']],
        ['left', [], ['Great Hall', 'Rampart']],
        ['left', ['well'], ['Great Hall', 'Old Well', 'Rampart']],
        ['found', [], ['Great Hall', 'Rampart']],
        ['found', ['courtyard'], ['Great Hall', 'Courtyard', 'Rampart']],
    ])('at level %s, areas visited %j, draws %j', (level, visited, names) => {
        expect(namesDrawn(level, visited)).toEqual(names);
    });

    it('draws a name as text, not as a pin, a group or a button', () => {
        const container = mountAt('all');
        const names = [...container.querySelectorAll('.map-place-name')];
        expect(names).toHaveLength(4);
        for (const el of names) {
            expect(el.closest('button')).toBeNull();
            expect(el.querySelector('button')).toBeNull();
        }
        const pinTexts = [...container.querySelectorAll('.map-landmark, .map-cluster')].map(
            el => el.textContent,
        );
        for (const n of NAMES) expect(pinTexts.join('|')).not.toContain(n.label);
    });

    it("SPOILERS-30: the area an attract demo plays before play isn't the player's own", () => {
        const demo = { ...here, phase: 'title' as const };
        const before = scopeAt('left', { state: demo, here: playerPlaceOf(demo, false) });
        expect(placeNamesToDraw(NAMES, before).map(n => n.label)).not.toContain('Great Hall');
        const played = scopeAt('left', { state: here, here: playerPlaceOf(here, true) });
        expect(placeNamesToDraw(NAMES, played).map(n => n.label)).toContain('Great Hall');
    });

    it('below level 3, keeps back a name with no area that names an area not visited', () => {
        const manifest = {
            locations: { temple: { name: 'Temple' }, rampart: { name: 'Rampart' } },
        } as unknown as GameManifest;
        const scope = scopeAt('left', { state: null, manifest });
        expect(placeNamesToDraw(NAMES, scope).map(n => n.label)).toEqual([]);
        const all = scopeAt('all', { state: null, manifest });
        expect(placeNamesToDraw(NAMES, all)).toHaveLength(4);
    });
});

describe('MAP-33: Map Options\' "Area names"', () => {
    it.each<[boolean | undefined, number]>([
        [undefined, 4],
        [true, 4],
        [false, 0],
    ])('with the switch %s, draws %i names', (showPlaceNames, count) => {
        const drawn = mountAt('all', [], showPlaceNames).querySelectorAll('.map-place-name');
        expect(drawn).toHaveLength(count);
    });
});

describe('MAP-33: "Area names" is offered where names are drawn', () => {
    it.each<[string, PlaceName[], SpoilerLevel, boolean]>([
        ['a floor naming its places', NAMES, 'all', true],
        ['a floor with no names', [], 'all', false],
        ['a floor whose names the level keeps back', NAMES.slice(0, 1), 'found', false],
    ])('MAP-33: on %s, offered: %s', (_, names, level, offered) => {
        const config = oneLayerMap([]);
        const [layer] = config.layers;
        if (!layer) throw new Error('no layer');
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        optionsOpen: true,
                        mapConfig: { ...config, layers: [{ ...layer, placeNames: names }] },
                    })}
                />,
                scopeAt(level, { state: here }),
            ),
        );
        expect(r.button('Area names') !== undefined).toBe(offered);
    });
});
