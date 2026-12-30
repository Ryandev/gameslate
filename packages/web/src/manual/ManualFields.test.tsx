import { mostlyPictures } from './EntryGrid.js';
import type { EntryView } from '../widgets/ReferenceSections.js';
import { describe, expect, it } from 'vitest';
import { ReferenceEntrySchema, type ManualSection, type PackData } from '@mabelguide/sdk';
import { AiReadyContext } from '../chat/canAsk.js';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/*
 * REFMAN-40: a page cannot lose text again. For each kind of page one made-up entry has EVERY text
 * field of the schema filled with a word of its own, everything is opened, and each word must be
 * on the page. The field list is the schema's: a field added to it fails here until a page draws
 * it, or this file says why a page leaves it out.
 */

/** the entry fields that are words a player reads, each given a word of its own (`tag` tells two
 * entries of one page apart) */
const wordsOf = (tag = ''): Record<string, unknown> => ({
    title: `wTitle${tag}`,
    summary: `wSummary${tag}`,
    notes: [`wNote${tag}`],
    where: `wWhere${tag}`,
    droppedBy: `wDroppedBy${tag}`,
    needsText: `wNeedsText${tag}`,
    reward: `wReward${tag}`,
    uses: [`wUse${tag}`],
    rows: [{ label: `wRowLabel${tag}`, detail: `wRowDetail${tag}` }],
});
const WORDS = wordsOf();

/** the fields that are not words on a page, and why */
const NOT_WORDS: Record<string, string> = {
    id: 'an address',
    badge: 'a pill of the old stacked Ref; no manual page has one',
    item: 'a picture and a done state, not text',
    icon: 'a picture',
    done: 'a condition',
    sequence: 'arrows: drawn as pictures, checked by the moves tests (REFMAN-32)',
    area: 'said of a held-back entry only (REFMAN-15), checked by the held-back tests',
    pad: 'the pad the rows are drawn on',
    needs: 'item ids: their names are checked below',
    pinId: 'the map pin: the Show on map button',
    locationId: 'the map pin: the Show on map button',
    pins: 'where the map button goes, tried in order: the Show on map button',
    revealWhen: 'a condition',
    filters: 'a choice of the section’s chips',
    when: 'a condition',
};

/** the row fields that are words on the page, and those that are not (the pad draws them) */
const ROW_WORDS = ['label', 'detail'];
const ROW_NOT_WORDS = [
    'buttons',
    'with',
    'withDirection',
    'when',
    'short',
    'needs',
    'revealWhen',
    'also',
    'sequence',
];

const entry = (id: string, extra: object = {}, tag = '') =>
    ReferenceEntrySchema.parse({ id, ...wordsOf(tag), ...extra });

const pack = (): PackData =>
    packData({
        items: [{ id: 'key', label: 'Brass Key' }],
        reference: [
            { id: 'lore', title: 'Lore', entries: [entry('s')] },
            { id: 'cast', title: 'Cast', entries: [entry('p')] },
            { id: 'relics', title: 'Relics', entries: [entry('r', { icon: 'pic' })] },
            { id: 'rings', title: 'Rings', entries: [entry('g')] },
            {
                id: 'spells',
                title: 'Spells',
                entries: [entry('m', { sequence: ['up', 'down'], icon: 'pic' })],
            },
            { id: 'runes', title: 'Runes', entries: [entry('u', { sequence: ['up'] })] },
            { id: 'gates', title: 'Gates', entries: [entry('o', { needs: ['key'] })] },
            {
                id: 'books',
                title: 'Books',
                entries: ['a', 'b', 'c', 'd', 'e'].map(id =>
                    entry(id, id === 'a' ? { icon: 'pic' } : {}, id),
                ),
            },
            {
                id: 'pad',
                title: 'Pad',
                pad: 'ps',
                entries: [
                    entry(
                        'b',
                        {
                            rows: [
                                { label: 'wRowLabelB', detail: 'wRowDetailB', buttons: ['Cross'] },
                            ],
                        },
                        'B',
                    ),
                    entry('t', {}, 'T'),
                ],
            },
        ],
        manual: {
            sections: [
                { id: 'story', title: 'Story', kind: 'story', ref: 'lore' },
                { id: 'cast', title: 'Cast', kind: 'people', ref: 'cast' },
                { id: 'relics', title: 'Relics', kind: 'items', ref: 'relics' },
                { id: 'rings', title: 'Rings', kind: 'items', ref: 'rings' },
                { id: 'spells', title: 'Spells', kind: 'moves', ref: 'spells' },
                { id: 'runes', title: 'Runes', kind: 'moves', ref: 'runes' },
                { id: 'gates', title: 'Gates', kind: 'obstacles', ref: 'gates' },
                { id: 'books', title: 'Books', kind: 'items', ref: 'books' },
                { id: 'pad', title: 'Pad', kind: 'controls', ref: 'pad', pad: 'ps' },
            ] satisfies ManualSection[],
        },
    });

/** the page of one section, everything on it opened */
function openPage(sectionTitle: string, aiReady = true) {
    const gameState = state({ flags: {} });
    const r = render(
        underSpoilers(
            <AiReadyContext.Provider value={aiReady}>
                <ReferencePanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={() => undefined}
                    pack={pack()}
                    packLoading={false}
                    gameState={gameState}
                    refOpen={{}}
                    onToggleSection={() => undefined}
                    guide={stubGuide({
                        iconSrc: id => `/icons/${id}.png`,
                        itemLabel: id => (id === 'key' ? 'Brass Key' : id),
                    })}
                    actorNotes={null}
                    actorPictureSrc={() => null}
                />
            </AiReadyContext.Provider>,
            scopeAt('all', { state: gameState }),
        ),
    );
    r.click(r.button(sectionTitle));
    for (const d of r.container.querySelectorAll('.ref-page details')) d.setAttribute('open', '');
    for (const tile of r.container.querySelectorAll<HTMLElement>('.ref-page .actor-tile-btn'))
        r.click(tile);
    return r;
}

const pageText = (title: string) =>
    openPage(title).container.querySelector('.ref-page')?.textContent ?? '';

describe('every text field of an entry is on its page (REFMAN-40)', () => {
    it('REFMAN-40: each field of the schema is a word a page draws or is named as one it does not', () => {
        const fields = Object.keys(ReferenceEntrySchema.shape);
        const named = [...Object.keys(WORDS), ...Object.keys(NOT_WORDS)];
        expect(fields.filter(f => !named.includes(f))).toEqual([]);
        expect(named.filter(f => !fields.includes(f))).toEqual([]);
    });

    it('REFMAN-40: each field of a row is a word the pad or the list draws or is named as one it does not', () => {
        const shape = (ReferenceEntrySchema.shape.rows.unwrap().element as { shape: object }).shape;
        const fields = Object.keys(shape);
        expect(fields.filter(f => ![...ROW_WORDS, ...ROW_NOT_WORDS].includes(f))).toEqual([]);
    });

    const all = (tag = '') =>
        [
            'Title',
            'Summary',
            'Note',
            'Where',
            'NeedsText',
            'Reward',
            'Use',
            'RowLabel',
            'RowDetail',
        ].map(w => `w${w}${tag}`);
    const words = all().slice(0, 7);
    const rowWords = all().slice(7);
    it.each([
        ['story', 'Story', words],
        ['people', 'Cast', [...words, ...rowWords]],
        ['items, a grid', 'Relics', [...words, ...rowWords]],
        ['items, cards', 'Rings', [...words, ...rowWords]],
        ['moves, a grid', 'Spells', [...words, ...rowWords]],
        ['moves, cards', 'Runes', [...words, ...rowWords]],
        ['obstacles', 'Gates', [...words, ...rowWords, 'Brass Key']],
        /* the pad's own box opens a button row's detail on a tap (PADREF), so it is not on this page */
        ['controls', 'Pad', [...all('B').filter(w => w !== 'wRowDetailB'), ...all('T')]],
    ])('REFMAN-40: %s draws every word of an entry', (_kind, title, expected) => {
        const text = pageText(title);
        expect(
            expected.filter(w => !text.includes(w)),
            `missing from the ${title} page`,
        ).toEqual([]);
    });
});

describe('"Ask about this" is on a card about one thing (REFMAN-41)', () => {
    it.each([
        ['Cast', 1],
        ['Relics', 1],
        ['Rings', 1],
        ['Spells', 1],
        ['Runes', 1],
        ['Gates', 1],
        ['Story', 0],
        ['Pad', 0],
    ])('REFMAN-41: the %s page has %i', (title, asks) => {
        const r = openPage(title);
        const buttons = [...r.container.querySelectorAll('.ref-page .guide-act')].filter(b =>
            b.textContent?.includes('Ask about this'),
        );
        expect(buttons).toHaveLength(asks);
    });
});

describe('the asking buttons wait for an AI (CHAT-13, REFMAN-51)', () => {
    it.each(['Cast', 'Relics', 'Rings', 'Spells', 'Runes', 'Gates'])(
        'REFMAN-51: the %s page has no Ask about this and no row left with no AI',
        title => {
            const r = openPage(title, false);
            expect(r.container.textContent).not.toContain('Ask about this');
            const empty = [...r.container.querySelectorAll('.ref-page .guide-acts')].filter(
                row => row.children.length === 0,
            );
            expect(empty, 'a row of buttons with nothing in it').toHaveLength(0);
        },
    );
});

describe('a grid is for a list that is mostly pictures (REFMAN-31)', () => {
    it('REFMAN-31: one picture among five is cards, not five boxes', () => {
        const r = openPage('Books');
        expect(r.container.querySelectorAll('.ref-page .actor-tile')).toHaveLength(0);
        expect(r.container.querySelectorAll('.ref-page .relic-card')).toHaveLength(5);
    });

    it('REFMAN-31: with nothing found yet, the pictures still held back make it the grid', () => {
        const guide = stubGuide({ iconFor: () => null, iconSrc: id => `/icons/${id}.png` });
        const view = (id: string, icon?: string): EntryView => ({
            entry: { id, title: id, ...(icon ? { icon } : {}) },
            view: 'masked',
            locked: false,
        });
        expect(mostlyPictures({ guide, views: [view('a', 'x'), view('b', 'y'), view('c')] })).toBe(
            true,
        );
        expect(mostlyPictures({ guide, views: [view('a', 'x'), view('b'), view('c')] })).toBe(
            false,
        );
    });

    it('REFMAN-31: a list with most entries pictured is the grid', () => {
        expect(openPage('Relics').container.querySelectorAll('.ref-page .actor-tile')).toHaveLength(
            1,
        );
    });
});
