import type { MapLandmark } from '@gameslate/sdk';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { MapPinButton, pinNumber } from './MapPins.js';
import { pin } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* A map pin as a button: how it looks (the game's token, a glyph, or a plain dot), whether it says
 * it's done, and what a press opens. */

function pinButton(over: Partial<Parameters<typeof MapPinButton>[0]> = {}) {
    const onOpen = vi.fn<(lm: MapLandmark) => void>();
    const r = render(
        <MapPinButton
            lm={pin('blue_key')}
            label="blue key"
            kind="item"
            left="10%"
            top="20%"
            tokenUrl={null}
            isSpotlighted={false}
            done={{ done: false, auto: false, manual: false }}
            doneWord="Opened"
            onOpen={onOpen}
            {...over}
        />,
    );
    const button = r.container.querySelector('button');
    if (!button) throw new Error('no pin button');
    return { ...r, button, onOpen };
}

describe('a map pin', () => {
    it.each([
        [
            "the game's token, when the player's assets have one",
            { tokenUrl: '/local-assets/g/icons/key.webp' },
            '.landmark-token img',
        ],
        [
            'a glyph in its role ring, with no token',
            { glyph: { glyph: 'key', role: 'item' } },
            '.landmark-token.is-glyph.is-item-ring svg',
        ],
        ['a plain dot, with neither', {}, '.landmark-dot'],
    ] as const)('shows %s', (_name, over, selector) => {
        const { container } = pinButton(over);
        expect(container.querySelector(selector)).not.toBeNull();
        const dot = container.querySelector('.landmark-dot') !== null;
        expect(dot).toBe(selector === '.landmark-dot');
    });

    it.each([
        ["the game's token", { tokenUrl: '/local-assets/g/icons/key.webp' }],
        ['a glyph', { glyph: { glyph: 'key', role: 'item' } }],
    ] as const)('%s carries the done tick on the token', (_name, over) => {
        const { container } = pinButton({
            ...over,
            done: { done: true, auto: false, manual: true },
        });
        expect(container.querySelector('.token-done-pip svg')).not.toBeNull();
    });

    it.each([
        [
            'not done: it offers its options',
            { done: false, auto: false, manual: false },
            'Tap for options: blue key',
            false,
        ],
        [
            'ticked off by the player',
            { done: true, auto: false, manual: true },
            'blue key (Done)',
            true,
        ],
        [
            'done by the game itself',
            { done: true, auto: true, manual: false },
            'blue key (Opened)',
            true,
        ],
    ] as const)('%s', (_name, done, title, ticked) => {
        const { button } = pinButton({ done });
        expect(button.title).toBe(title);
        expect(button.classList.contains('is-done')).toBe(ticked);
        expect(button.querySelector('svg') !== null).toBe(ticked);
    });

    it('MAP-190: a pin ticked by hand and by the game says Done, as its card does', () => {
        const { button } = pinButton({ done: { done: true, auto: true, manual: true } });
        expect(button.title).toBe('blue key (Done)');
    });

    it("MAP-48: the game's tick reads as the pack's word for the pin", () => {
        const { button } = pinButton({
            done: { done: true, auto: true, manual: false },
            doneWord: 'Collected',
        });
        expect(button.title).toBe('blue key (Collected)');
    });

    it.each([
        [
            'ticked by the game, in a stillAPlace category',
            { auto: true, manual: false },
            true,
            true,
        ],
        ['ticked by the player by hand', { auto: false, manual: true }, true, false],
        [
            'ticked by the game and by hand (MAP-190: the hand wins)',
            { auto: true, manual: true },
            true,
            false,
        ],
        ['ticked by the game, in another category', { auto: true, manual: false }, false, false],
    ] as const)('MAP-180: %s: is-place is %s', (_name, ticks, stillAPlace, place) => {
        const { button } = pinButton({ done: { done: true, ...ticks }, stillAPlace });
        expect(button.classList.contains('is-place')).toBe(place);
    });

    it('MAP-180: a pin that is not done never carries is-place', () => {
        const { button } = pinButton({
            done: { done: false, auto: true, manual: false },
            stillAPlace: true,
        });
        expect(button.classList.contains('is-place')).toBe(false);
    });

    it('MAP-180: the stylesheet draws a place pin with no line through its label', () => {
        const css = readFileSync('packages/web/src/styles.css', 'utf8');
        const rule = /\.map-landmark\.is-done\.is-place \.landmark-tag\s*\{([^}]*)\}/.exec(css);
        expect(rule?.[1]).toMatch(/text-decoration:\s*none/);
    });

    it('opens its own landmark on a press with no pointer (a keyboard, or a tap handed on)', () => {
        const lm = pin('red_door');
        const { button, onOpen, click } = pinButton({ lm });
        click(button);
        expect(onOpen).toHaveBeenCalledWith(lm);
    });
});

describe('a pin whose objective has a number', () => {
    const objective = { number: '3', tag: 'Secret 3', row: 'Secret 3 of 4' };
    const numbered = (over: Parameters<typeof pinButton>[0] = {}) =>
        pinButton({ label: 'Secret 3 of 4', objective, doneWord: 'Found', ...over });

    it.each([
        ['a picture', { tokenUrl: '/local-assets/g/icons/key.webp' }],
        ['a glyph', { glyph: { glyph: 'secret', role: 'secret' } }],
        ['neither', {}],
    ] as const)('MAP-512: draws the square alone in place of %s', (_name, over) => {
        const { button } = numbered(over);
        expect(button.querySelector('.number-square')?.textContent).toBe('3');
        expect(button.querySelectorAll('.landmark-token, .landmark-dot')).toHaveLength(1);
        expect(button.querySelector('img, svg')).toBeNull();
    });

    it.each([
        ['not found', { done: false, auto: false, manual: false }, 'Found', {}, 'not found'],
        ['found', { done: true, auto: true, manual: false }, 'Found', {}, 'found'],
        ['ticked by hand', { done: true, auto: false, manual: true }, 'Found', {}, 'done'],
        ['no word', { done: false, auto: false, manual: false }, 'Opened', {}, 'not done'],
        ['no word, done', { done: true, auto: true, manual: false }, 'Opened', {}, 'done'],
    ] as const)(
        'MAP-515: %s: its tag is short, its name whole',
        (_n, done, doneWord, over, says) => {
            const { button } = numbered({ done, doneWord, ...over });
            expect(button.getAttribute('aria-label')).toBe(`Secret 3 of 4, ${says}`);
            expect(button.querySelector('.landmark-tag')?.textContent).toBe('Secret 3');
            expect(button.querySelector('.number-square')?.getAttribute('aria-hidden')).toBe(
                'true',
            );
        },
    );

    it('MAP-517: found has the tick every pin has, and Next its words and ring', () => {
        const found = numbered({ done: { done: true, auto: true, manual: false } }).button;
        expect(found.classList.contains('is-done')).toBe(true);
        expect(found.querySelector('.number-square .token-done-pip svg')).not.toBeNull();
        const next = numbered({ next: 'named' }).button;
        expect(next.classList.contains('is-next-pin')).toBe(true);
        expect(next.querySelector('.landmark-tag')?.textContent).toBe('Next: Secret 3');
        expect(next.getAttribute('aria-label')).toBe('Next: Secret 3 of 4, not found');
    });

    it('MAP-512: a pin without a number has no square and no name of its own', () => {
        const { button } = pinButton();
        expect(button.querySelector('.number-square')).toBeNull();
        expect(button.hasAttribute('aria-label')).toBe(false);
    });

    const tagOf = (kind: 'exit' | 'objective', label: string) =>
        pinNumber(pin('way_out', { kind, requiresObjective: 'o' }), [{ id: 'o', label }])?.tag;

    it('MAP-516: a way out says so where its words do not', () => {
        expect(tagOf('exit', '2. Meet the spy')).toBe('Exit: Meet the spy');
        expect(tagOf('exit', '5. Exit building')).toBe('Exit building');
        expect(tagOf('objective', '2. Meet the spy')).toBe('Meet the spy');
        const { button } = pinButton({
            kind: 'exit',
            label: '2. Meet the spy',
            objective: { number: '2', tag: 'Exit: Meet the spy', row: 'Meet the spy' },
            glyph: { glyph: 'exit', role: 'place' },
        });
        expect(button.querySelector('.is-place-ring > svg')).not.toBeNull();
        expect(button.querySelector('.is-place-ring > .number-square')?.textContent).toBe('2');
        expect(button.getAttribute('aria-label')).toBe('Exit: 2. Meet the spy, not done');
    });
});
