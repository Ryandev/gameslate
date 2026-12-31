import type {
    CollectibleEntry,
    CollectibleSet,
    Walkthrough as WalkthroughData,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { LocationMap } from '../chat/nudge.js';
import { guideContext, type GuideContextDeps } from '../prompt/guide-context.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ChecklistSheet } from './ChecklistSheet.js';
import { Walkthrough } from './Walkthrough.js';

/*
 * ITEMS-102: a step's pin may stand on another map, as a pin whose `goal` names the step's place and
 * pin (MAP-420): the castle's entrance, drawn on the era's world map while Next is the castle step.
 */

const GOAL = { locationId: 'castle', pinId: 'gate' };
const ring = pin('castle_entrance', { goal: GOAL });
const worldMap: LocationMap = oneLayerMap([ring], 'w1');
const fieldMap: LocationMap = oneLayerMap([pin('castle_entrance', { goal: GOAL })], 'g1');

const walkthrough: WalkthroughData = {
    chapters: [
        {
            id: 'castle_ch',
            title: 'The castle',
            locationId: 'castle',
            steps: [
                {
                    id: 'enter',
                    title: 'Enter the castle',
                    text: 'Go in.',
                    done: { flag: 'entered' },
                    pinId: 'gate',
                },
            ],
        },
    ],
};

const set: CollectibleSet = { id: 'gates', title: 'Gates', noun: 'gate' };
const row: CollectibleEntry = {
    id: 'g1',
    name: 'Castle gate',
    where: 'At the castle.',
    collectedBy: { flag: 'g1' },
    pinId: 'gate',
    locationId: 'castle',
    locationName: 'Guardia Castle',
};

const names = {
    castle: { name: 'Guardia Castle' },
    world: { name: 'The world', map: worldMap },
    field: { name: 'Truce Field', map: fieldMap },
};

interface Log {
    routed: string[];
    opened: string[];
}

function guideFor(over: Partial<GuideContextDeps>, log: Log) {
    return guideContext({
        catalogue: undefined,
        gameId: null,
        localIcons: new Set(),
        imageExt: 'png',
        gameState: state({ locationId: 'world' }),
        level: 'left',
        locMap: worldMap,
        locationNames: names,
        nextGoal: GOAL,
        routeTo: lm => log.routed.push(lm.id),
        showInArea: (id, lm, layerId) => log.opened.push(`${id}:${lm.id}:${layerId}`),
        ask: () => undefined,
        ...over,
    });
}

function step(over: Partial<GuideContextDeps>, log: Log) {
    const s = state({ locationId: 'world', flags: { entered: false } });
    const r = render(
        underSpoilers(
            <Walkthrough
                walkthrough={walkthrough}
                state={s}
                ctx={{}}
                guide={guideFor(over, log)}
                shuffling="plain"
            />,
            scopeAt('found', { state: s }),
        ),
    );
    r.click(r.button('Hint'));
    return r;
}

function checklist(over: Partial<GuideContextDeps>, log: Log) {
    const s = state({ locationId: 'world' });
    const r = render(
        underSpoilers(
            <ChecklistSheet
                set={set}
                entries={[row]}
                state={s}
                locationName={e => e.locationName ?? e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                iconUrl={() => null}
                needItems={() => null}
                onShowCells={() => undefined}
                guide={guideFor(over, log)}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
            scopeAt('all'),
        ),
    );
    r.click(r.container.querySelector<HTMLElement>('.collect-row-head') ?? undefined);
    return r;
}

const fresh = (): Log => ({ routed: [], opened: [] });
const OFF_WORLD = { locMap: undefined, gameState: state({ locationId: 'elsewhere' }) };

describe.each([
    ['a Walkthrough step', step],
    ['a checklist row', checklist],
])('ITEMS-102: %s whose ring is on another map than its place', (_, draw) => {
    it('on the map being shown: "Show on map" routes to the ring', () => {
        const log = fresh();
        const r = draw({}, log);
        expect(r.text()).not.toContain('On the map in');
        r.click(r.button(/Show on map/));
        expect(log.routed).toEqual(['castle_entrance']);
    });

    it('on another place the player may open: the button opens that map on the ring', () => {
        const log = fresh();
        const r = draw(
            { ...OFF_WORLD, locationNames: { ...names, world: { name: 'The world' } } },
            log,
        );
        expect(r.text()).not.toContain('On the map in');
        r.click(r.button(/Show on map/));
        expect(log.opened).toEqual(['field:castle_entrance:g1']);
        expect(log.routed).toEqual([]);
    });

    it('on a place it may not open: the words name the map the ring is on, not the castle', () => {
        const log = fresh();
        const r = draw(
            {
                ...OFF_WORLD,
                locationNames: { ...names, world: { name: 'The world' } },
                showInArea: undefined,
            },
            log,
        );
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(r.container.querySelector('.guide-where')?.textContent).toBe(
            'On the map in Truce Field',
        );
        expect(r.text()).not.toContain('On the map in Guardia Castle');
    });

    it('MAP-421: a ring drawn only while Next is the goal is not pointed at when Next is another', () => {
        const log = fresh();
        const r = draw({ nextGoal: { locationId: 'castle', pinId: 'other' } }, log);
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(r.container.querySelector('.guide-where')?.textContent).toBe(
            'On the map in Guardia Castle',
        );
    });
});

describe('ITEMS-102: a step with its own pin on its own place map is unchanged', () => {
    it('opens its place map on the pin, not the ring', () => {
        const log = fresh();
        const own = oneLayerMap([pin('gate')], 'c1');
        const r = step(
            { locationNames: { ...names, castle: { name: 'Guardia Castle', map: own } } },
            log,
        );
        r.click(r.button(/Show on map/));
        expect(log.opened).toEqual(['castle:gate:c1']);
    });
});
