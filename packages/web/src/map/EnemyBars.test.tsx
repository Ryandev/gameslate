import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { VitalsStrip } from '../widgets/VitalsStrip.js';
import { MapStatusBars } from './MapStatusBars.js';
import { MapTopBar } from './MapChrome.js';
import { levelProgressFor } from '../levelProgress.js';

/* MAP-123, ITEMS-55, MAP-300: the level bar, which stays where the pinned boss bar was. */

const catalogue = packData({
    levelProgress: { toNext: 'next', step: 'step', level: 'lv' },
}).catalogue;
/* the level bar is off until the player turns it on (MAP-360) */
const ON = { showLevelBar: true };

describe('the level bar (MAP-123, ITEMS-55)', () => {
    it('MAP-123: on the Map, with the amount and the level to come', () => {
        const s = state({ counters: { next: 320, step: 400, lv: 13 } });
        const r = render(<MapStatusBars p={{ catalogue, gameState: s, mapOptions: ON }} />);
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe('320 to level 14');
        expect(r.container.querySelector<HTMLElement>('.level-bar-fill')?.style.width).toBe('20%');
    });

    it('MAP-360: with no Map option given, nothing is drawn', () => {
        const s = state({ counters: { next: 320, step: 400, lv: 13 } });
        const r = render(<MapStatusBars p={{ catalogue, gameState: s }} />);
        expect(r.container.innerHTML).toBe('');
    });

    it('MAP-123: at the cap (step not reported), text and no bar; the Map draws nothing for a pack naming none', () => {
        const s = state({ counters: { next: 0, lv: 99 } });
        const r = render(<MapStatusBars p={{ catalogue, gameState: s, mapOptions: ON }} />);
        expect(r.container.querySelector('.level-bar-track')).toBeNull();
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe(
            'Level 99, top level',
        );
        const none = render(
            <MapStatusBars
                p={{
                    catalogue: packData().catalogue,
                    gameState: s,
                    mapOptions: ON,
                }}
            />,
        );
        expect(none.container.innerHTML).toBe('');
    });

    it('MAP-130: the level bar sits in the top bar, after the area name, not over it', () => {
        const s = state({ counters: { next: 320, step: 400, lv: 13 } });
        const r = render(
            underSpoilers(
                <MapTopBar
                    floors={[]}
                    activeFloorId="a"
                    onSelectFloor={() => undefined}
                    noteActive={false}
                    onNote={() => undefined}
                    nudgeActive={false}
                    onNudge={() => undefined}
                    place={{ title: 'Outer Wall' }}
                    optionsOpen={false}
                    onToggleOptions={() => undefined}
                >
                    <MapStatusBars
                        p={{
                            catalogue,
                            gameState: s,
                            mapOptions: ON,
                        }}
                    />
                </MapTopBar>,
                scopeAt('all'),
            ),
        );
        const bar = r.container.querySelector('.map-bar-top');
        const kids = [...(bar?.children ?? [])].map(c => c.className);
        expect(kids.at(-1)).toBe('map-status-bars');
        expect(bar?.querySelector('.map-place-caption')).not.toBeNull();
    });

    it('ITEMS-55: the vitals strip carries it after the meters', () => {
        const s = state({ counters: { next: 5, lv: 2 } });
        const r = render(
            <VitalsStrip
                vitals={[{ role: 'health', label: 'Health', pct: 50 }]}
                levelProgress={levelProgressFor(catalogue, s)}
            />,
        );
        const kids = [...r.container.querySelectorAll('.vitals-strip > *')].map(e => e.className);
        expect(kids.at(-1)).toContain('level-bar');
        expect(r.container.querySelector('.level-bar-text')?.textContent).toBe('5 to level 3');
    });

    it('ITEMS-55: a strip holding the level bar may wrap; one without it is as it was', () => {
        const s = state({ counters: { next: 5, lv: 2 } });
        const withBar = render(
            <VitalsStrip vitals={[]} levelProgress={levelProgressFor(catalogue, s)} />,
        );
        expect(withBar.container.querySelector('.vitals-strip')?.className).toContain('has-level');
        const without = render(<VitalsStrip vitals={[{ role: 'health', label: 'H', pct: 1 }]} />);
        expect(without.container.querySelector('.vitals-strip')?.className).not.toContain(
            'has-level',
        );
    });
});
