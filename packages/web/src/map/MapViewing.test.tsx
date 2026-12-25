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

    it("MAP-310: says where the player is and offers the way back, under the place's own name", () => {
        const back = vi.fn();
        const r = render(
            <MapPanel
                {...props({ place: { title: 'Alchemy Laboratory' }, viewing: viewing(back) })}
            />,
        );
        expect(r.text()).toContain('Alchemy Laboratory');
        expect(r.text()).toContain("You're in Save Room");
        r.click(r.button('Back to Save Room'));
        expect(back).toHaveBeenCalledTimes(1);
    });

    it("MAP-310: a map of the player's own place has no such line", () => {
        const r = render(<MapPanel {...props()} />);
        expect(r.text()).not.toContain("You're in");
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
});
