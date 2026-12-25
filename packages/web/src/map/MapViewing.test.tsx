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

    const viewing = (back: () => void) => ({ hereName: 'Save Room', onBack: back });
    const place = (back: () => void) => ({
        title: 'Alchemy Laboratory',
        back: { label: 'Back to Save Room', onClick: back },
    });

    it("MAP-310: offers one way back, named for the player's place, beside the place's own name", () => {
        const back = vi.fn();
        const r = render(<MapPanel {...props({ place: place(back), viewing: viewing(back) })} />);
        expect(r.text()).toContain('Alchemy Laboratory');
        expect(r.text()).not.toContain("You're in");
        expect(r.container.querySelectorAll('.map-viewing')).toHaveLength(1);
        const button = r.container.querySelector<HTMLButtonElement>('.map-viewing');
        expect(button?.getAttribute('aria-label')).toBe('Back to Save Room');
        r.click(button ?? undefined);
        expect(back).toHaveBeenCalledTimes(1);
    });

    it("MAP-310: a map of the player's own place has no such button", () => {
        const r = render(<MapPanel {...props()} />);
        expect(r.container.querySelector('.map-viewing')).toBeNull();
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
            <MapPanel {...props({ followMemo: { now, resume: { current: false } } })} />,
        );
        r.click(r.button('Follow'));
        expect(now.current).toBe(true);
    });

    it('MAP-311: coming back with Follow on before turns it on again, and once only', () => {
        const resume = { current: true };
        const r = render(
            <MapPanel {...props({ followMemo: { now: { current: false }, resume } })} />,
        );
        expect(r.container.querySelector('.tool-btn.active')).not.toBeNull();
        expect(resume.current).toBe(false);
    });

    it('MAP-311: coming back with Follow off before leaves it off', () => {
        const r = render(
            <MapPanel
                {...props({ followMemo: { now: { current: false }, resume: { current: false } } })}
            />,
        );
        expect(r.container.querySelector('.tool-btn.active')).toBeNull();
    });
});
