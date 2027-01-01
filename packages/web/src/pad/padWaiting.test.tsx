import { ReferenceSectionSchema, spoilerKey, type SpoilerLevel } from '@mabelguide/sdk';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { ControlsPage } from '../manual/ControlsPage.js';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferenceSections } from '../widgets/ReferenceSections.js';

/* PADREF-100 to PADREF-103: a button that waits for an item, on the two pages that draw a pad. The
 * game is made up: a cape to glide, two shells to swim, a horn whose tune the story teaches. */

const NAMES: Record<string, string> = {
    'thing-cape': 'Owl Cape',
    'thing-shell': 'Left Shell',
    'thing-pearl': 'Right Shell',
    'thing-horn': 'Tin Horn',
};
const has = (id: string) => ({ has: id });
const waitsFor = (label: string, buttons: string[], needs: string[], extra: object[] = []) => ({
    label,
    detail: `${label}, in full.`,
    buttons,
    needs,
    revealWhen: { all: [...needs.map(has), ...extra] },
});
const STAND_IN = {
    label: 'L1: nothing yet',
    short: '?',
    detail: 'L1 takes something, says the pack.',
    buttons: ['L1'],
    needs: ['thing-cape'],
    revealWhen: { not: { all: [has('thing-cape')] } },
};
const ALONE = { not: { flag: 'other_hero' } };

const section = (rows: object[], pad = 'ps') =>
    ReferenceSectionSchema.parse({
        id: 'moves',
        title: 'Moves',
        pad,
        entries: [
            {
                id: 'foot',
                title: 'On foot',
                rows: [
                    { label: 'Jump', detail: 'Up.', buttons: [pad === 'ps' ? 'Cross' : 'A'] },
                    ...rows,
                ],
            },
        ],
    });
const ROWS = [
    waitsFor('Glide', ['L1'], ['thing-cape'], [ALONE]),
    waitsFor('Glide on', ['Cross'], ['thing-cape'], [ALONE]),
    waitsFor('Swim', ['Triangle'], ['thing-shell', 'thing-pearl'], [ALONE]),
    waitsFor('Dive', ['Triangle'], ['thing-pearl'], [ALONE]),
    waitsFor('Play the tune', ['R1'], ['thing-horn'], [{ flag: 'tune_taught' }]),
    { label: 'Call the boat', detail: 'It comes.', buttons: ['R2'], revealWhen: { flag: 'boat' } },
];

const FLAGS = { other_hero: false, tune_taught: false, boat: false };
type Read = Parameters<typeof state>[0];
const guide = stubGuide({ itemLabel: id => NAMES[id] ?? id });

type Page = 'Controls' | 'Reference';
const PAGES: Page[] = ['Controls', 'Reference'];

function open(page: Page, level: SpoilerLevel, read: Read | null, sec = section(ROWS)) {
    const now = read === null ? null : state({ flags: FLAGS, inventory: [], ...read });
    const ui =
        page === 'Controls' ? (
            <ControlsPage
                section={{ id: 'c', title: 'Controls', kind: 'controls', ref: 'moves' }}
                reference={[sec]}
                state={now}
                ctx={{ shared: new Map() }}
                guide={guide}
                actors={null}
            />
        ) : (
            <ReferenceSections
                sections={[sec]}
                state={now}
                ctx={{ shared: new Map() }}
                isOpen={() => true}
                onToggle={() => {}}
                guide={guide}
            />
        );
    const r = render(underSpoilers(ui, scopeAt(level, { state: now })));
    const board = () => {
        const el = r.container.querySelector<HTMLElement>('.pad-board');
        if (el === null) throw new Error('no pad drawn');
        return el;
    };
    const words = (key: string) =>
        board().querySelector(`[data-label="${key}"] .pad-label-text`)?.textContent ?? null;
    const more = (key: string) => board().querySelector(`[data-label="${key}"] .pad-label-more`);
    const box = (key: string) => {
        act(() => {
            board()
                .querySelector(`[data-label="${key}"]`)
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        return board().querySelector('.pad-box');
    };
    return { board, words, more, box };
}
const chips = (box: Element | null) =>
    [...(box?.querySelectorAll('.pad-need') ?? [])].map(n => ({
        name: n.firstChild?.textContent,
        said: n.querySelector('.pad-need-not')?.textContent ?? null,
    }));

describe.each(PAGES)('%s: a button that waits for an item', page => {
    it('PADREF-100: at "everything" says its move, and its box the item by name, not found yet', () => {
        const p = open(page, 'all', {});
        expect(p.words('L1')).toBe('Glide');
        const box = p.box('L1');
        expect(box?.textContent).toContain('Glide, in full.');
        expect(chips(box)).toEqual([{ name: 'Owl Cape', said: 'not found yet' }]);
        expect(p.board().textContent).not.toContain('?');
    });

    it('PADREF-100: of two items, says "not found yet" only of the one that is missing', () => {
        const p = open(page, 'all', { inventory: ['thing-shell'] });
        expect(chips(p.box('Triangle')).slice(0, 2)).toEqual([
            { name: 'Left Shell', said: null },
            { name: 'Right Shell', said: 'not found yet' },
        ]);
    });

    it('PADREF-100: an inventory not read is not said to lack the item', () => {
        const p = open(page, 'all', { inventory: undefined });
        expect(chips(p.box('L1'))).toEqual([{ name: 'Owl Cape', said: null }]);
    });

    it.each(['found', 'left'] as const)(
        'PADREF-101: at "%s" says one "?", and that it takes something, and names nothing',
        level => {
            const p = open(page, level, {});
            for (const key of ['L1', 'Triangle']) {
                expect(p.words(key), key).toBe('?');
                expect(p.more(key), key).toBeNull();
                const box = p.box(key);
                expect(box?.querySelectorAll('.pad-use'), key).toHaveLength(1);
                expect(box?.textContent, key).toContain(
                    `${key} takes something you haven’t found yet.`,
                );
                const html = p.board().innerHTML;
                const moves = ['Glide', 'Swim', 'Dive'];
                for (const gone of [...Object.keys(NAMES), ...Object.values(NAMES), ...moves])
                    expect(html, gone).not.toContain(gone);
            }
        },
    );

    it('PADREF-101: a button that already does something gets no "?" and no count of it', () => {
        const p = open(page, 'left', {});
        expect(p.words('Cross')).toBe('Jump');
        expect(p.more('Cross')).toBeNull();
        expect(p.box('Cross')?.textContent).not.toContain('takes something');
    });

    it('PADREF-101: a button whose item is not read has nothing said of it below "everything"', () =>
        expect(open(page, 'left', { inventory: undefined }).words('L1')).toBeNull());

    it.each(['found', 'left', 'all'] as const)(
        'PADREF-101: at "%s" the move is told, with no "?", once the item is held',
        level => {
            const p = open(page, level, { inventory: ['thing-cape'] });
            expect(p.words('L1')).toBe('Glide');
            expect(chips(p.box('L1'))).toEqual([{ name: 'Owl Cape', said: null }]);
        },
    );

    it.each(['found', 'left', 'all'] as const)(
        'PADREF-102: at "%s" what the story holds back stays back, its item held or not, with no "?"',
        level => {
            for (const inventory of [[], ['thing-horn']]) {
                const p = open(page, level, { inventory });
                expect(p.words('R1')).toBeNull();
                expect(p.words('R2')).toBeNull();
                expect(p.board().innerHTML).not.toContain('Play the tune');
            }
        },
    );

    it('PADREF-102: once the story has told it, the row waits for its item as any other', () => {
        const flags = { ...FLAGS, tune_taught: true };
        expect(open(page, 'left', { flags }).words('R1')).toBe('?');
        expect(open(page, 'all', { flags }).words('R1')).toBe('Play the tune');
    });

    it.each(['found', 'left', 'all'] as const)(
        'PADREF-102: at "%s" a row its pack keeps for another hero is no "?" while this one is played',
        level => {
            const p = open(page, level, { flags: { ...FLAGS, other_hero: true } });
            expect(p.words('Cross')).toBe('Jump');
            for (const key of ['L1', 'Triangle']) expect(p.words(key), key).toBeNull();
        },
    );

    it('PADREF-103: a pack’s own "?" row is left out: one "?" below "everything", the move at it', () => {
        const rows = [...ROWS, STAND_IN];
        const below = open(page, 'left', {}, section(rows));
        expect(below.words('L1')).toBe('?');
        const box = below.box('L1');
        expect(box?.querySelectorAll('.pad-use')).toHaveLength(1);
        expect(box?.textContent).not.toContain('says the pack');
        const all = open(page, 'all', {}, section(rows));
        expect(all.words('L1')).toBe('Glide');
        expect(all.box('L1')?.querySelectorAll('.pad-use')).toHaveLength(1);
        expect(all.board().textContent).not.toContain('?');
    });

    it('PADREF-101: buttons that share a line (the N64’s left and right C) say one "?" between them', () => {
        const together = waitsFor('Glide', ['cleft', 'cright'], ['thing-cape']);
        const apart = [
            waitsFor('Dive', ['cleft'], ['thing-pearl']),
            waitsFor('Swim', ['cright'], ['thing-shell']),
        ];
        for (const rows of [[together], apart, [together, ...apart]]) {
            const p = open(page, 'left', {}, section(rows, 'n64'));
            expect(p.words('cleft')).toBe('?');
            expect(p.more('cleft')).toBeNull();
            const box = p.box('cleft');
            expect(box?.textContent).toContain(
                'Left and right C take something you haven’t found yet.',
            );
            expect(
                [...(box?.querySelectorAll('.pad-box-count') ?? [])].map(c => c.textContent),
            ).toEqual(['1 use', '1 use']);
        }
        const one = open(page, 'left', {}, section(apart.slice(0, 1), 'n64'));
        expect(one.box('cleft')?.textContent).toContain('Left C takes something');
    });

    it('PADREF-101: a line that already does something gets no "?" for its other button', () => {
        const rows = [
            { label: 'Look', detail: 'Round.', also: ['daylight'], buttons: ['cleft'] },
            waitsFor('Swim', ['cright'], ['thing-shell']),
        ];
        const p = open(page, 'left', {}, section(rows, 'n64'));
        expect(p.words('cleft')).toBe('Look');
        expect(p.more('cleft')).toBeNull();
    });

    it('PADREF-102: a reveal that needs another item missing stays back while that item isn’t read', () => {
        const only = [waitsFor('Glide', ['L1'], ['thing-cape'], [{ not: has('thing-pearl') }])];
        expect(open(page, 'all', {}, section(only)).words('L1')).toBe('Glide');
        expect(open(page, 'all', { inventory: undefined }, section(only)).words('L1')).toBeNull();
        const unread = { inventory: [], inventoryUnread: ['thing-pearl'] };
        expect(open(page, 'all', unread, section(only)).words('L1')).toBeNull();
    });

    it('PADREF-43: with nothing read, a row with a reveal is held back at every level', () => {
        for (const level of ['found', 'left', 'all'] as const)
            expect(open(page, level, null).words('L1'), level).toBeNull();
    });
});

describe('PADREF-101: an item the player revealed', () => {
    it('is still not named by the "?" of a button below "everything"', () => {
        const now = state({ flags: FLAGS, inventory: [] });
        const r = render(
            underSpoilers(
                <ControlsPage
                    section={{ id: 'c', title: 'Controls', kind: 'controls', ref: 'moves' }}
                    reference={[section(ROWS)]}
                    state={now}
                    ctx={{}}
                    guide={guide}
                    actors={null}
                />,
                scopeAt('left', { state: now, reveals: [spoilerKey.item('thing-cape')] }),
            ),
        );
        expect(r.container.querySelector('[data-label="L1"] .pad-label-text')?.textContent).toBe(
            '?',
        );
        act(() => {
            r.container
                .querySelector('[data-label="L1"]')
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        expect(r.container.querySelector('.pad-box')?.textContent).toContain('L1 takes something');
        expect(r.container.innerHTML).not.toContain('Owl Cape');
    });
});
