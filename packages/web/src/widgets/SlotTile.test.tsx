import type { CollectibleStatus } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { Slot } from './SlotTile.js';

const catalogue = packData({
    items: [
        { id: 'bottle', label: 'Empty Bottle', short: 'Btl', icon: 'bottle-empty' },
        { id: 'charm', label: 'Charm', short: 'Chm' },
    ],
}).catalogue;

function slot(id: string, status: CollectibleStatus, built: ReadonlySet<string>, pick = false) {
    const r = render(
        <Slot
            id={id}
            status={status}
            pick={pick}
            catalogue={catalogue}
            state={state()}
            iconUrl={icon => (icon && built.has(icon) ? `/icons/${icon}.webp` : null)}
            selected={false}
            onToggle={() => undefined}
        />,
    );
    return {
        img: r.container.querySelector('img')?.getAttribute('src') ?? null,
        alt: r.container.querySelector('img')?.getAttribute('alt') ?? null,
        words: r.container.querySelector('.mm-mask-fallback')?.textContent ?? null,
    };
}

describe('ITEMS-114: the item in use', () => {
    const inUse = (id: string, equipped: string | null | undefined) => {
        const drawn = render(
            <Slot
                id={id}
                status="collected"
                pick={false}
                catalogue={catalogue}
                state={state({ equipped })}
                iconUrl={() => null}
                selected={false}
                onToggle={() => undefined}
            />,
        );
        const button = drawn.container.querySelector('button');
        return {
            rimmed: button?.classList.contains('is-in-use') ?? null,
            text: button?.textContent ?? null,
            spoken: drawn.container.querySelector('.visually-hidden')?.textContent ?? null,
        };
    };

    it('rims the slot of the equipped item and says "in use" to a screen reader, no visible word', () => {
        expect(inUse('charm', 'charm')).toEqual({
            rimmed: true,
            text: 'Chm in use',
            spoken: 'in use',
        });
    });

    it('rims no other slot, and none when nothing is equipped or the pack leaves it out', () => {
        for (const equipped of ['bottle', null, undefined])
            expect(inUse('charm', equipped)).toEqual({ rimmed: false, text: 'Chm', spoken: null });
    });
});

describe('ITEMS-31: a slot with a picture never falls back to its short label', () => {
    const BUILT = new Set(['bottle-empty']);

    it.each(['collected', 'missing', 'untracked'] as const)(
        'draws the picture while %s, never "Btl"',
        status => {
            expect(slot('bottle', status, BUILT)).toEqual({
                img: '/icons/bottle-empty.webp',
                alt: 'Empty Bottle',
                words: null,
            });
        },
    );

    it("draws the picture in a pick-one grid's slot, chosen or not", () => {
        expect(slot('bottle', 'missing', BUILT, true).img).toBe('/icons/bottle-empty.webp');
        expect(slot('bottle', 'collected', BUILT, true).img).toBe('/icons/bottle-empty.webp');
    });

    it('writes the short label only while the item has no picture, or it is not built yet', () => {
        expect(slot('charm', 'collected', BUILT)).toEqual({ img: null, alt: null, words: 'Chm' });
        expect(slot('bottle', 'collected', new Set())).toEqual({
            img: null,
            alt: null,
            words: 'Btl',
        });
    });
});
