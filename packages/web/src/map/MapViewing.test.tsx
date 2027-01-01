import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';

/* The Map opened on a place the player isn't in (MAP-310, MAP-311). */

describe('MapPanel viewing another place', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const viewing = (back: () => void) => ({ hereName: 'Save Room', onFollow: back });
    const place = (pick: (id: string) => void) => ({
        title: 'Alchemy Laboratory',
        viewed: { tabs: [{ id: 'f1', label: 'Save Room' }], onPick: pick },
    });

    it("MAP-310: the place's own tab is selected beside the player's, and picking the player's tab ends the visit", () => {
        const pick = vi.fn();
        const r = render(<MapPanel {...props({ place: place(pick) })} />);
        const tabs = [...r.container.querySelectorAll('[role=tab]')];
        expect(tabs.map(b => [b.textContent, b.getAttribute('aria-selected')])).toEqual([
            ['Save Room', 'false'],
            ['Alchemy Laboratory', 'true'],
        ]);
        r.click(tabs[0] as HTMLElement);
        expect(pick).toHaveBeenCalledWith('f1');
        expect(r.container.querySelector('.map-place-caption')).toBeNull();
    });

    it("MAP-310: a map of the player's own place has no such tabs", () => {
        const r = render(<MapPanel {...props()} />);
        expect(r.container.querySelector('.seg-viewed')).toBeNull();
    });

    it("MAP-311: Follow brings the player's own place back", () => {
        const back = vi.fn();
        const r = render(<MapPanel {...props({ viewing: viewing(back) })} />);
        r.click(r.button('Follow'));
        expect(back).toHaveBeenCalledTimes(1);
    });

    it("MAP-311: Follow on the player's own place only follows", () => {
        const r = render(<MapPanel {...props()} />);
        r.click(r.button('Follow'));
        expect(r.container.querySelector('.tool-btn.active')).not.toBeNull();
    });

    it("MAP-311: remembers whether Follow is on, while the player's own place is shown", () => {
        const now = { current: false };
        const r = render(
            <MapPanel
                {...props({
                    followMemo: {
                        now,
                        press: { current: null },
                        level: { current: null },
                        game: { current: null },
                        resume: { current: false },
                        layer: { current: null },
                    },
                })}
            />,
        );
        r.click(r.button('Follow'));
        expect(now.current).toBe(true);
    });

    it('MAP-311: coming back with Follow on before turns it on again, and once only', () => {
        const resume = { current: true };
        const r = render(
            <MapPanel
                {...props({
                    followMemo: {
                        now: { current: false },
                        press: { current: null },
                        level: { current: null },
                        game: { current: null },
                        resume,
                        layer: { current: null },
                    },
                })}
            />,
        );
        expect(r.container.querySelector('.tool-btn.active')).not.toBeNull();
        expect(resume.current).toBe(false);
    });

    it('MAP-311: coming back with Follow off before leaves it off', () => {
        const r = render(
            <MapPanel
                {...props({
                    followMemo: {
                        now: { current: false },
                        press: { current: null },
                        level: { current: null },
                        game: { current: null },
                        resume: { current: false },
                        layer: { current: null },
                    },
                })}
            />,
        );
        expect(r.container.querySelector('.tool-btn.active')).toBeNull();
    });

    it('MAP-311: a place opened while Follow is on is shown whole, with Follow off', () => {
        const r = render(<MapPanel {...props()} />);
        r.click(r.button('Follow'));
        expect(r.container.querySelector('.tool-btn.active')).not.toBeNull();
        r.rerender(
            <MapPanel
                {...props({
                    locationId: 'cave',
                    viewing: { hereName: 'Temple', onFollow: () => undefined },
                })}
            />,
        );
        expect(r.container.querySelector('.tool-btn.active')).toBeNull();
        expect(r.container.querySelector('[aria-label$="back to the whole map"]')).toBeNull();
    });
});
