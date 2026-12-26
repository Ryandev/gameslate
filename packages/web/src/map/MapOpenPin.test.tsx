import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { MapPinButton } from './MapPins.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin } from '../testing/fixtures.js';

/* MAP-372: the pin whose card is open is ringed (its own `is-open-pin` mark, not the spotlight's),
 * and only that one: a chest, a live enemy, a person (#647). */

function openPinsMap() {
    const map = oneLayerMap([
        pin('chest_a', { label: 'Small Key Chest' }),
        pin('chest_b', { label: 'Small Key Chest' }),
        pin('chest_c', { label: 'Other Chest' }),
    ]);
    return render(
        <MapPanel
            {...props({
                mapConfig: map,
                mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
            })}
        />,
    );
}

const pinButtons = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('button.map-landmark')];
const ringed = (c: HTMLElement) => pinButtons(c).filter(b => b.classList.contains('is-open-pin'));

describe('MAP-372: the open pin is ringed', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rings no pin before a card is open', () => {
        const r = openPinsMap();
        expect(pinButtons(r.container)).toHaveLength(3);
        expect(ringed(r.container)).toHaveLength(0);
    });

    it('rings only the tapped pin when two share a name, and clears it on close', () => {
        const r = openPinsMap();
        const [first, second] = pinButtons(r.container);
        r.click(second);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(ringed(r.container)).toEqual([second]);
        expect(first?.classList.contains('is-spotlight')).toBe(false);

        r.click(
            r.container.querySelector<HTMLElement>('[aria-label="Close hint card"]') ?? undefined,
        );
        expect(r.container.querySelector('.spot-popover')).toBeNull();
        expect(ringed(r.container)).toHaveLength(0);
    });

    it('keeps the spotlight class for Show on map only, not for an open card', () => {
        const r = openPinsMap();
        const [first] = pinButtons(r.container);
        r.click(first);
        expect(pinButtons(r.container).some(b => b.classList.contains('is-spotlight'))).toBe(false);
    });

    it('moves the ring to another pin when it is tapped', () => {
        const r = openPinsMap();
        const [first, , third] = pinButtons(r.container);
        r.click(first);
        r.click(third);
        expect(ringed(r.container)).toEqual([third]);
    });
});

describe('MAP-372: the open mark has its own style, a solid white ring', () => {
    const css = readFileSync('packages/web/src/styles.css', 'utf8');
    const rule = /\.map-landmark\.is-open-pin :is\([^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';

    it('is a solid white outline clear of the pin, with a dark edge, not the spotlight red', () => {
        expect(rule).toMatch(/outline:\s*3px solid #fff/);
        expect(rule).toMatch(/outline-offset:\s*[2-9]px/);
        expect(rule).toMatch(/box-shadow:[^;]*rgba\(\s*24,\s*23,\s*21/);
        expect(rule).not.toMatch(/200,\s*62,\s*43/);
    });
});

describe('MAP-372: a boss pin is ringed when its card is open', () => {
    const boss = (isOpen: boolean) =>
        render(
            <MapPinButton
                lm={pin('slogra', { category: 'bosses', label: 'Slogra and Gaibon' })}
                label="Slogra and Gaibon"
                kind="poi"
                left="1%"
                top="1%"
                tokenUrl={null}
                isSpotlighted={false}
                isOpen={isOpen}
                done={{ done: false, auto: false, manual: false }}
                doneWord="Beaten"
                onOpen={() => undefined}
                glyph={{ glyph: 'enemy', role: 'boss' }}
            />,
        ).container.querySelector('button.map-landmark');

    it('carries is-open-pin beside role-boss when open, and not when closed', () => {
        expect(boss(true)?.classList.contains('role-boss')).toBe(true);
        expect(boss(true)?.classList.contains('is-open-pin')).toBe(true);
        expect(boss(false)?.classList.contains('is-open-pin')).toBe(false);
    });
});
