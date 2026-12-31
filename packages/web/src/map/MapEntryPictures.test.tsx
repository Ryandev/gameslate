import { describe, expect, it } from 'vitest';
import type { MapLandmark, SpoilerLevel } from '@mabelguide/sdk';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { MapPanel } from './MapPanel.js';

/* MAP-632 on the whole Map: each mark is drawn with the picture its entry gives, as its card is. */

const at = (id: string, label: string) => ({ id, label, x: 10, y: 0, z: 10 });
const boss = pin('ridley', {
    label: 'Ridley',
    category: 'bosses',
    world: [80, 0, 80],
    collectedBy: { flag: 'ridley_beaten' },
});

/** Each mark's name and the picture it is drawn with, in the order drawn. */
function pictures(level: SpoilerLevel, landmarks: MapLandmark[] = [boss]) {
    const gameState = state({
        position: null,
        locationId: 'temple',
        flags: { ridley_beaten: false },
        enemies: [
            { ...at('live', 'Zoomer'), notes: 'zoomer' },
            { ...at('fight', 'Kraid'), notes: 'kraid', boss: true },
            { ...at('unknown', '?'), notes: 'kraid' },
        ],
        npcs: [{ ...at('someone', 'Etecoon'), notes: 'etecoon' }],
    });
    const named = ['zoomer', 'kraid', 'ridley', 'etecoon'];
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState,
                    mapConfig: oneLayerMap(landmarks),
                    mapOptions: {
                        ...props().mapOptions,
                        showNpcs: true,
                        showEnemies: true,
                        groupPinsBelowZoom: 0,
                    },
                    localActors: new Set(named.map(n => `pic-${n}`)),
                    actorNotes: Object.fromEntries(
                        named.map(n => [n, { tip: 'A tip.', picture: `pic-${n}` }]),
                    ),
                })}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
    return [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].map(b => [
        b.querySelector('.landmark-tag')?.textContent,
        b.querySelector('img')?.getAttribute('src') ?? null,
    ]);
}
const url = (name: string) => `/local-assets/game/actors/pic-${name}.webp`;

describe('the picture an entry gives, on the Map (MAP-632)', () => {
    it('MAP-632: a live enemy, a live boss, a person and a boss’s pin each have theirs; a "?" enemy none', () => {
        const marks = pictures('all');
        expect(marks).toHaveLength(5);
        expect(marks).toEqual(
            expect.arrayContaining([
                ['Zoomer', url('zoomer')],
                ['Kraid', url('kraid')],
                ['Etecoon', url('etecoon')],
                ['Ridley', url('ridley')],
                ['?', null],
            ]),
        );
    });
    it('MAP-632: SPOILERS-12: a boss’s pin the level draws as "?" shows no picture of it', () => {
        const marks = pictures('left', [{ ...boss, area: 'lair' }]);
        /* the unknown enemy's mark, and the pin's */
        expect(marks.filter(([name]) => name === '?')).toEqual([
            ['?', null],
            ['?', null],
        ]);
        expect(marks.map(([, picture]) => picture)).not.toContain(url('ridley'));
    });
});
