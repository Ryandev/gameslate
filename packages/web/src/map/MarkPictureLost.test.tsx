import { guardNotNull } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oneLayerMap, pin } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { LiveActorPin, MapPinButton } from './MapPins.js';

/* MAP-635: a mark whose one request for its picture was lost has its glyph until the picture comes. */

const URL = '/local-assets/g/actors/enemy-kraid.webp';
const layer = oneLayerMap([]).layers[0];
guardNotNull(layer, 'the fixture map has a layer');
const view = { layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 } };

/* each picture asked for again, and what the browser then says of it */
const asked: { src: string; onload?: () => void; onerror?: () => void }[] = [];
class FakeImage {
    src = '';
    onload?: () => void;
    onerror?: () => void;
    constructor() {
        asked.push(this);
    }
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
    asked.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('Image', FakeImage);
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const placed = (tokenUrl: string) => (
    <MapPinButton
        lm={pin('kraid', { label: 'Kraid', category: 'bosses' })}
        label="Kraid"
        kind="poi"
        left="10%"
        top="20%"
        tokenUrl={tokenUrl}
        isSpotlighted={false}
        done={{ done: false, auto: false, manual: false }}
        doneWord="Beaten"
        onOpen={() => undefined}
        glyph={{ glyph: 'enemy', role: 'boss' }}
    />
);
const live = (tokenUrl: string) => (
    <LiveActorPin
        actor={{ id: 'e1', label: 'Kraid', x: 10, y: 0, z: 10 }}
        kind="enemy"
        view={view}
        tokenUrl={tokenUrl}
        onOpen={() => undefined}
    />
);

describe.each([
    ['a placed pin', placed],
    ['a live enemy', live],
] as const)('MAP-635: the picture of %s, lost once', (_name, mark) => {
    const draw = (tokenUrl = URL) => {
        const r = render(mark(tokenUrl));
        const img = () => r.container.querySelector('img');
        return {
            ...r,
            img,
            glyph: () => r.container.querySelector('.landmark-token.is-glyph svg'),
            lose: () =>
                act(() => {
                    img()?.dispatchEvent(new Event('error'));
                }),
        };
    };

    it('has the glyph in its place, and is drawn when it comes', async () => {
        const m = draw();
        expect(m.img()?.getAttribute('src')).toBe(URL);
        expect(asked).toHaveLength(0);
        m.lose();
        expect(m.img()).toBeNull();
        expect(m.glyph()).not.toBeNull();
        await pass(1000);
        act(() => asked[0]?.onerror?.());
        expect(m.glyph()).not.toBeNull();
        await pass(2000);
        act(() => asked[1]?.onload?.());
        expect(asked.map(a => a.src)).toEqual([`${URL}?again=1`, `${URL}?again=2`]);
        expect(m.img()?.getAttribute('src')).toBe(`${URL}?again=2`);
        expect(m.glyph()).toBeNull();
        await pass(60_000);
        expect(asked).toHaveLength(2);
        /* lost again: asked for again under an address of its own */
        m.lose();
        expect(m.glyph()).not.toBeNull();
        await pass(60_000);
        expect(asked[2]?.src).toBe(`${URL}?again=3`);
        m.unmount();
    });

    it('is not asked for once the mark is gone, and another picture is drawn at once', async () => {
        const m = draw();
        m.lose();
        m.rerender(mark('/local-assets/g/actors/other.webp'));
        expect(m.img()?.getAttribute('src')).toBe('/local-assets/g/actors/other.webp');
        m.lose();
        m.unmount();
        await pass(60_000);
        expect(asked).toHaveLength(0);
    });
});
