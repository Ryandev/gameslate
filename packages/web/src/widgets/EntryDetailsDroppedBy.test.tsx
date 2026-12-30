import type { ActorFacts, ReferenceEntry } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { DroppedByProvider, type DroppedByEnv } from './DroppedByLine.js';
import { EntryDetails } from './EntryDetails.js';
import { ReferenceSections } from './ReferenceSections.js';

/* ITEMS-93 to ITEMS-95: an item's card names the enemies that drop it */
const guide = stubGuide({ itemLabel: id => id });
const NOTES: Record<string, ActorFacts> = {
    zombie: {
        name: 'Zombie',
        seenWhen: { flag: 'zombie' },
        drops: [{ item: 'x', itemId: 'ring' }],
    },
    bat: { name: 'Bat', seenWhen: { flag: 'bat' }, drops: [{ item: 'x', itemId: 'ring' }] },
};
const RING: ReferenceEntry = {
    id: 'ring',
    title: 'Ring',
    item: 'ring',
    where: 'The vault.',
    needsText: 'A key.',
    droppedBy: 'Some enemies in the keep',
};
const env = (over: Partial<DroppedByEnv> = {}): DroppedByEnv => ({
    notes: NOTES,
    problem: null,
    show: null,
    ...over,
});
const labels = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.fact-lbl')].map(e => e.textContent);
const dropped = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.fact.is-droppedBy')?.textContent;

function card(level: 'found' | 'left' | 'all', flags: Record<string, boolean>, e: DroppedByEnv) {
    const s = state({ flags });
    return render(
        underSpoilers(
            <DroppedByProvider value={e}>
                <EntryDetails entry={RING} state={s} ctx={{}} guide={guide} />
            </DroppedByProvider>,
            scopeAt(level, { state: s }),
        ),
    );
}

describe('ITEMS-93: the Dropped by line of an item card', () => {
    it('ITEMS-93: sits after Where and before Needs, with the met enemies named', () => {
        const r = card('left', { zombie: true, bat: false }, env());
        expect(labels(r)).toEqual(['Where', 'Dropped by', 'Needs']);
        expect(dropped(r)).toBe('Zombie');
    });

    it('ITEMS-93: at Everything every named enemy is named; the unmet below it are neither named nor counted', () => {
        const r = card('all', {}, env());
        expect(
            [...r.container.querySelectorAll('.fact.is-droppedBy > .guide-need')].map(
                e => e.textContent,
            ),
        ).toEqual(['Zombie', 'Bat']);
        expect(dropped(r)).not.toContain(',');
        expect(dropped(card('found', { zombie: true }, env()))).toBe('Zombie');
    });

    it('ITEMS-93: with none left to name the line is the pack sentence, and the names are not in the page', () => {
        const r = card('left', { zombie: false, bat: false }, env());
        expect(dropped(r)).toBe('Some enemies in the keep');
        expect(r.container.textContent).not.toContain('Zombie');
    });

    it('ITEMS-95: notes not built, or unreadable, are the sentence, never "nothing drops it"', () => {
        for (const e of [env({ notes: null }), env({ problem: 'unreadable' })]) {
            const r = card('all', {}, e);
            expect(dropped(r)).toBe('Some enemies in the keep');
            expect(r.container.textContent?.toLowerCase()).not.toContain('nothing');
        }
    });

    it('ITEMS-93: an entry with no sentence and no enemy to name has no line at all', () => {
        const s = state({});
        const r = render(
            underSpoilers(
                <DroppedByProvider value={env({ notes: null })}>
                    <EntryDetails
                        entry={{ ...RING, droppedBy: undefined }}
                        state={s}
                        ctx={{}}
                        guide={guide}
                    />
                </DroppedByProvider>,
                scopeAt('all'),
            ),
        );
        expect(labels(r)).toEqual(['Where', 'Needs']);
    });

    it("ITEMS-93: a name is the game's text: markup in it is drawn as text", () => {
        const odd = { zombie: { ...NOTES.zombie, name: '<b>Z</b>' } } as Record<string, ActorFacts>;
        const r = card('all', {}, env({ notes: odd }));
        expect(r.container.querySelector('.fact.is-droppedBy b')).toBeNull();
        expect(dropped(r)).toBe('<b>Z</b>');
    });
});

describe('ITEMS-94: a name opens that enemy', () => {
    it('ITEMS-96: a name is a chip button where it opens its enemy and a span where not, and "+N more" is plain text', () => {
        const many: Record<string, ActorFacts> = {};
        for (const k of ['a', 'b', 'c', 'd', 'e', 'f']) {
            many[k] = { name: k.toUpperCase(), drops: [{ item: 'x', itemId: 'ring' }] };
        }
        const withShow = card('all', {}, env({ notes: many, show: vi.fn() }));
        const chips = [...withShow.container.querySelectorAll('.fact.is-droppedBy > .guide-need')];
        expect(chips).toHaveLength(4);
        expect(chips.map(c => c.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON']);
        const more = withShow.container.querySelector('.fact.is-droppedBy > .drop-more');
        expect(more?.textContent).toBe('+2 more');
        expect(more?.tagName).toBe('SPAN');
        const plain = card('all', {}, env({ notes: many }));
        expect(
            [...plain.container.querySelectorAll('.fact.is-droppedBy > .guide-need')].map(
                c => c.tagName,
            ),
        ).toEqual(['SPAN', 'SPAN', 'SPAN', 'SPAN']);
    });

    it('ITEMS-94: each name is a button asking the app to open that enemy, by its key', () => {
        const show = vi.fn();
        const r = card('all', {}, env({ show }));
        const buttons = [
            ...r.container.querySelectorAll<HTMLButtonElement>('.fact.is-droppedBy button'),
        ];
        expect(buttons.map(b => b.textContent)).toEqual(['Zombie', 'Bat']);
        buttons[1]?.click();
        expect(show).toHaveBeenCalledWith('bat');
    });

    it('ITEMS-94: where nothing can open an enemy the names are plain text, and the sentence has no button', () => {
        expect(
            card('all', {}, env()).container.querySelector('.fact.is-droppedBy button'),
        ).toBeNull();
    });
});

describe('ITEMS-93: the same line where an entry opens in Ref', () => {
    it('ITEMS-93: a Ref entry that names an item draws it too', () => {
        const s = state({ flags: { zombie: true } });
        const r = render(
            underSpoilers(
                <DroppedByProvider value={env()}>
                    <ReferenceSections
                        sections={[{ id: 'items', title: 'Items', entries: [RING] }]}
                        state={s}
                        ctx={{}}
                        isOpen={() => true}
                        onToggle={() => undefined}
                        guide={guide}
                    />
                </DroppedByProvider>,
                scopeAt('left', { state: s }),
            ),
        );
        expect(dropped(r)).toBe('Zombie');
    });
});
