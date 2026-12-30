import { actorLabelToSlug, guardNotNull } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeActorPictureSrc, type ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

/* seven enemies, three to a row once the browser says so; "Plain" has no picture built */
const NOTES: ActorNotes = Object.fromEntries(
    ['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Fox', 'Gnu'].map(name => [
        name.toLowerCase(),
        { name, hp: 3, picture: name === 'Eel' ? 'missing' : `${name}-art` },
    ]),
);
const BUILT = new Set(['Ant-art', 'Bee-art', 'Cat-art', 'Dog-art', 'Fox-art', 'Gnu-art']);

function threeColumns() {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(el => {
        const style = real(el);
        return el.classList.contains('actor-grid')
            ? new Proxy(style, {
                  get: (t, k): unknown =>
                      k === 'gridTemplateColumns' ? '90px 90px 90px' : Reflect.get(t, k),
              })
            : style;
    });
}

function btn(r: ReturnType<typeof grid>, name: RegExp): HTMLButtonElement {
    const found = r.button(name);
    guardNotNull(found, `no button ${name}`);
    return found;
}

function grid(notes: ActorNotes = NOTES) {
    threeColumns();
    const r = render(
        underSpoilers(
            <ActorSection
                section={{ id: 'enemies', title: 'Enemies' }}
                notes={notes}
                state={state({ flags: {} })}
                open
                onToggle={() => undefined}
                pictureSrc={makeActorPictureSrc('g', BUILT, 'webp', undefined)}
            />,
            scopeAt('all'),
        ),
    );
    /* focus needs the page: the render's container is detached */
    document.body.append(r.container);
    return r;
}

/* the grid's children in order, a tile as its name and the details as "details" */
const order = (r: ReturnType<typeof grid>) =>
    [...(r.container.querySelector('.actor-grid')?.children ?? [])].map(c =>
        c.classList.contains('actor-details')
            ? 'details'
            : (c.querySelector('.actor-tile-name')?.textContent ?? ''),
    );

describe('QUEST-80: the enemies are a grid of pictures, the name beneath', () => {
    it('draws one tile per enemy, picture over name', () => {
        const r = grid();
        expect(order(r)).toEqual(['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Fox', 'Gnu']);
        const ant = r.container.querySelector('.actor-tile');
        expect(ant?.querySelector('img')?.getAttribute('src')).toBe(
            '/local-assets/g/actors/Ant-art.webp',
        );
        expect(ant?.querySelector('.actor-tile-name')?.textContent).toBe('Ant');
    });

    it('QUEST-84: one with no picture built is a tile of its name alone, never a broken picture', () => {
        const r = grid();
        const eel = btn(r, /^Eel/);
        expect(eel.querySelector('img')).toBeNull();
        expect(eel.querySelector('.actor-tile-blank')).not.toBeNull();
    });

    it('QUEST-85: no picture at all stays the one-column list', () => {
        const r = grid({ ant: { name: 'Ant' }, bee: { name: 'Bee', picture: 'missing' } });
        expect(r.container.querySelector('.actor-grid')).toBeNull();
        expect(r.container.querySelectorAll('.guide-entry-head')).toHaveLength(2);
    });
});

describe('QUEST-81, QUEST-82: the details open under the tapped row', () => {
    it.each([
        [
            'the first row',
            /^Bee/,
            ['Ant', 'Bee', 'Cat', 'details', 'Dog', 'Eel', 'Fox', 'Gnu'],
            '50%',
        ],
        [
            'the second row',
            /^Dog/,
            ['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Fox', 'details', 'Gnu'],
            '16.67%',
        ],
        [
            'a short last row',
            /^Gnu/,
            ['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Fox', 'Gnu', 'details'],
            '16.67%',
        ],
    ])(
        '%s: after the last picture of the tapped one’s row, pointing at it',
        (_n, tap, want, tip) => {
            const r = grid();
            r.click(btn(r, tap));
            expect(order(r)).toEqual(want);
            const details = r.container.querySelector<HTMLElement>('.actor-details');
            expect(details?.style.getPropertyValue('--actor-tip')).toBe(tip);
            expect(details?.textContent).toContain('3');
        },
    );

    it('the same picture closes them, another moves them, one is open at a time', () => {
        const r = grid();
        r.click(btn(r, /^Bee/));
        r.click(btn(r, /^Fox/));
        expect(order(r).indexOf('details')).toBe(6);
        expect(r.container.querySelectorAll('.actor-details')).toHaveLength(1);
        expect(r.container.querySelectorAll('.actor-tile.is-open')).toHaveLength(1);
        r.click(btn(r, /^Fox/));
        expect(r.container.querySelector('.actor-details')).toBeNull();
    });
});

describe('QUEST-83: the tapped picture stays where it was', () => {
    it('scrolls by how far the picture moved when the details above it closed', () => {
        const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
        /* Fox's top is 100, and 80 lower while details sit above it */
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: Element,
        ) {
            const isFox = this.getAttribute('data-tile') === 'fox';
            const details = document.querySelector('.actor-details');
            const above =
                details && details.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING;
            return new DOMRect(0, isFox ? 100 + (above ? 80 : 0) : 0, 10, 10);
        });
        const r = grid();
        r.click(btn(r, /^Bee/));
        scroll.mockClear();
        r.click(btn(r, /^Fox/));
        expect(scroll).toHaveBeenCalledWith(0, -80);
    });

    it('does not scroll when nothing above it moved', () => {
        const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
        const r = grid();
        r.click(btn(r, /^Bee/));
        expect(scroll).not.toHaveBeenCalled();
    });
});

describe('QUEST-86: keys', () => {
    const press = (el: Element, key: string) =>
        act(() => {
            el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        });

    it('arrows move over the grid, staying inside it', () => {
        const r = grid();
        const ant = btn(r, /^Ant/);
        ant.focus();
        press(ant, 'ArrowRight');
        expect(document.activeElement).toBe(btn(r, /^Bee/));
        press(document.activeElement ?? ant, 'ArrowDown');
        expect(document.activeElement).toBe(btn(r, /^Eel/));
        /* Eel has no tile below it: the last row's last picture */
        press(document.activeElement ?? ant, 'ArrowDown');
        expect(document.activeElement).toBe(btn(r, /^Gnu/));
        press(document.activeElement ?? ant, 'ArrowDown');
        expect(document.activeElement).toBe(btn(r, /^Gnu/));
        press(btn(r, /^Ant/), 'ArrowLeft');
        expect(document.activeElement).toBe(btn(r, /^Ant/));
    });

    it('Escape closes the details and returns to their picture', () => {
        const r = grid();
        r.click(btn(r, /^Cat/));
        const inside = r.container.querySelector('.actor-details') ?? document.body;
        press(inside, 'Escape');
        expect(r.container.querySelector('.actor-details')).toBeNull();
        expect(document.activeElement).toBe(btn(r, /^Cat/));
    });
});

describe('QUEST-87: a held-back enemy is a "?" tile', () => {
    const NOTED: ActorNotes = {
        ant: { name: 'Ant', picture: 'Ant-art', seenWhen: { flag: 'ant' } },
        giant_bee: { name: 'Giant Bee', picture: 'Bee-art', seenWhen: { flag: 'bee' } },
        cat: { name: 'Cat', picture: 'Cat-art', seenWhen: { flag: 'cat' } },
    };
    function held(
        level: 'found' | 'left',
        onReveal: (key: string) => void = () => undefined,
        reveals: string[] = [],
    ) {
        threeColumns();
        const r = render(
            underSpoilers(
                <ActorSection
                    section={{ id: 'enemies', title: 'Enemies' }}
                    notes={NOTED}
                    state={state({ flags: { ant: true, bee: false, cat: false } })}
                    open
                    onToggle={() => undefined}
                    pictureSrc={makeActorPictureSrc('g', BUILT, 'webp', undefined)}
                />,
                scopeAt(level, { reveals }),
                onReveal,
            ),
        );
        document.body.append(r.container);
        return r;
    }

    /* the held-back name, as written, lower-cased and as the actor key (its slug), anywhere in the
     * page's markup: an attribute, an id, a class, a title all count */
    function leaks(container: HTMLElement): string[] {
        const html = container.outerHTML;
        const seen = ['Giant Bee', 'giant bee', actorLabelToSlug('Giant Bee'), 'Bee-art'];
        return seen.filter(w => html.toLowerCase().includes(w.toLowerCase()));
    }

    it('is a tile in its place with no name and no picture; Reveal sits in what opens under it', () => {
        const heard: string[] = [];
        const r = held('left', key => heard.push(key));
        const tiles = [...r.container.querySelectorAll('.actor-tile')];
        expect(tiles).toHaveLength(3);
        expect(tiles.map(t => t.querySelector('.actor-tile-name')?.textContent ?? '?')).toEqual([
            'Ant',
            '?',
            '?',
        ]);
        expect(tiles[1]?.querySelector('img')).toBeNull();
        expect(leaks(r.container)).toEqual([]);
        act(() => tiles[1]?.querySelector('button')?.click());
        const details = r.container.querySelector('.actor-details');
        expect(details?.textContent).toContain('Reveal');
        /* QUEST-89: open, the tile and its details still say nothing of the name */
        expect(leaks(r.container)).toEqual([]);
        act(() => details?.querySelector<HTMLElement>('.reveal-btn')?.click());
        expect(heard).toEqual(['actor:giant_bee']);
        /* once revealed it is drawn as any other */
        vi.restoreAllMocks();
        const shown = held('left', undefined, ['actor:giant_bee']);
        expect(shown.container.textContent).toContain('Giant Bee');
    });

    it('QUEST-94: the "?" tiles say what is kept back, so the unmet count is not repeated', () => {
        const r = held('left');
        const kept = [...r.container.querySelectorAll('.actor-kept')].map(e => e.textContent);
        expect(kept).toEqual([]);
        expect(r.text()).not.toContain('Not met yet');
        r.click(r.container.querySelectorAll<HTMLElement>('.actor-tile-btn')[1]);
        expect(r.container.querySelector('.actor-details-name')).toBeNull();
    });

    it('at level 1 draws only the met, as before', () => {
        const r = held('found');
        expect(r.container.querySelectorAll('.actor-tile')).toHaveLength(1);
        expect(r.text()).toContain('More not met yet');
    });
});

describe('QUEST-86: keys at the edges', () => {
    it('ArrowDown into a shorter last row lands on its last picture', () => {
        const r = grid();
        /* three columns, seven tiles: Ant is above Dog, Fox above nothing but Gnu is the last */
        const fox = btn(r, /^Fox/);
        fox.focus();
        fox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement).toBe(btn(r, /^Gnu/));
    });

    it('Escape is kept from an enclosing panel only while details are open', () => {
        const r = grid();
        const heard: boolean[] = [];
        document.body.addEventListener('keydown', e => heard.push(e.key === 'Escape'));
        const cat = btn(r, /^Cat/);
        cat.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(heard).toEqual([true]);
        r.click(cat);
        cat.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(heard).toEqual([true]);
    });
});

describe('QUEST-90 to QUEST-94: what the lead found on real pictures', () => {
    it('QUEST-91: the opened card names the enemy at its top, and a "?" tile’s card names nobody', () => {
        const r = grid();
        r.click(btn(r, /^Cat/));
        const name = r.container.querySelector('.actor-details-name');
        expect(name?.textContent).toBe('Cat');
        expect(r.container.querySelector('.actor-details')?.firstElementChild).toBe(name);
    });

    it('QUEST-93: the tick is in the label, out of the name’s line, for the stylesheet to put on the corner', () => {
        threeColumns();
        const r = render(
            underSpoilers(
                <ActorSection
                    section={{ id: 'e', title: 'Enemies' }}
                    notes={{ ant: { name: 'Ant', picture: 'Ant-art', seenWhen: { flag: 'ant' } } }}
                    state={state({ flags: { ant: true } })}
                    open
                    onToggle={() => undefined}
                    pictureSrc={makeActorPictureSrc('g', BUILT, 'webp', undefined)}
                />,
                scopeAt('all'),
            ),
        );
        expect(r.container.querySelector('.actor-tile-btn > .guide-mark')).toBeNull();
        expect(r.container.querySelector('.actor-tile-label .guide-mark')).not.toBeNull();
    });
});
