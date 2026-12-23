import {
    guardNotNull,
    type CollectibleEntry,
    type CollectibleSet,
    type GameManifest,
    type SpoilerLevel,
} from '@gameslate/sdk';

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { render, spokenText } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ChecklistSheet } from './ChecklistSheet.js';

const SET: CollectibleSet = { id: 'jars', title: 'Jars', noun: 'jar' };
const NO_EXTRAS = { iconUrl: () => null, needItems: () => null, onShowCells: () => undefined };
const ENTRIES: CollectibleEntry[] = [
    { id: 'got', name: 'Got it', collectedBy: { flag: 'got' } },
    { id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' } },
    /* no flag the game sets: unknown, not missing */
    { id: 'unknown', name: 'Who knows' },
];

function sheet(
    opts: {
        level?: SpoilerLevel;
        hideFound?: boolean;
        here?: string;
        manifest?: GameManifest;
        onReveal?: (key: string) => void;
    } = {},
    flags: Record<string, boolean> = { got: true, gone: false },
) {
    return render(
        underSpoilers(
            <ChecklistSheet
                set={SET}
                entries={ENTRIES}
                state={state({ flags })}
                locationName={e => `${e.name} place`}
                currentLocationName={opts.here}
                findWayfind={() => null}
                {...NO_EXTRAS}
                hideFound={opts.hideFound ?? false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
            scopeAt(opts.level ?? 'all', { manifest: opts.manifest }),
            opts.onReveal,
        ),
    );
}

const spoken = (r: ReturnType<typeof sheet>, selector: string) => {
    const el = r.container.querySelector(selector);
    return el ? spokenText(el) : undefined;
};
const names = (r: ReturnType<typeof sheet>) =>
    [...r.container.querySelectorAll('.collect-name')].map(e => e.textContent);
const headings = (r: ReturnType<typeof sheet>) =>
    [...r.container.querySelectorAll('.collect-group .sec-kicker > span:first-child')].map(
        e => e.textContent,
    );

describe('ChecklistSheet', () => {
    it('ITEMS-21, SPOILERS-09: at level 1, names the found and the unread, and says there are more, with no total', () => {
        const r = sheet({ level: 'found' });
        expect(names(r)).toEqual(['Got it', 'Who knows']);
        expect(headings(r)).toEqual(['Got it place', 'Who knows place']);
        expect(r.text()).not.toContain('Not yet');
        expect(r.container.querySelector('.collect-hidden-note')?.textContent).toBe(
            'More not found yet',
        );
        expect(spoken(r, '.collect-sub')).toBe('1 collected · 1 [Not tracked]');
        /* the Missing/All filter isn't offered while an option decides */
        expect(r.button('Missing')).toBeUndefined();
        expect(r.button('All')).toBeUndefined();
        expect(r.container.querySelector('.quickref-count-label')).toBeNull();
    });

    it('SPOILERS-09, SPOILERS-13: at level 2, a row not found is a "?" row under "Not found yet" at the end, no name, no place, with its Reveal', () => {
        const revealed: string[] = [];
        const r = sheet({ level: 'left', onReveal: key => revealed.push(key) });
        expect(names(r)).toEqual(['Got it', 'Who knows']);
        expect(r.text()).not.toContain('Not yet');
        expect(headings(r).at(-1)).toBe('Not found yet');
        const unseen = r.container.querySelectorAll('[data-unseen]');
        expect([...unseen].map(e => e.getAttribute('data-unseen'))).toEqual(['row:jars/gone']);
        const reveal = unseen[0]?.querySelector('button');
        if (!reveal) throw new Error('no Reveal on the "?" row');
        reveal.click();
        expect(revealed).toEqual(['row:jars/gone']);
    });

    it("SPOILERS-07: a row drawn under a place the player hasn't been to is kept back with it", () => {
        const manifest: GameManifest = {
            schemaVersion: 1,
            gameId: 'test',
            requiresStateSchema: 2,
            title: 'Test',
            capabilities: [],
            items: {},
            locations: { far: { name: 'Who knows place' } },
        };
        const r = sheet({ level: 'left', manifest });
        expect(r.text()).not.toContain('Who knows');
        expect(names(r)).toEqual(['Got it']);
        expect(sheet({ level: 'all', manifest }).text()).toContain('Who knows place');
    });

    it('ITEMS-21: counts leave the rows not tracked out of the total and say them aside, as a slot grid and Missions do', () => {
        const entries: CollectibleEntry[] = [
            { id: 'a', name: 'A', collectedBy: { flag: 'a' }, locationName: 'Lake' },
            { id: 'b', name: 'B', collectedBy: { flag: 'b' }, locationName: 'Lake' },
            { id: 'c', name: 'C', locationName: 'Lake' },
            { id: 'd', name: 'D', locationName: 'Hill' },
        ];
        const r = render(
            <ChecklistSheet
                set={SET}
                entries={entries}
                state={state({ flags: { a: true, b: false } })}
                locationName={e => e.locationName ?? e.name}
                currentLocationName="Lake"
                findWayfind={() => null}
                {...NO_EXTRAS}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        r.click(r.button('All'));
        /* 1 of the 2 read, not "1/4": 2 more aside with the mark */
        expect(spoken(r, '.collect-sub')).toBe('1/2 collected · 2 [Not tracked]');
        const kickers = [...r.container.querySelectorAll('.collect-group .sec-kicker')].map(k =>
            [...k.children].map(spokenText),
        );
        expect(kickers).toEqual([
            ['Lake', 'You are here · 1/2 · 1 [Not tracked]'],
            /* nothing there is read: the mark alone, as a Missions section with none read */
            ['Hill', '[Not tracked]'],
        ]);
    });

    it.each([
        ['an empty set', [], {}, '0/0 collected'],
        ['nothing read', ENTRIES.slice(2, 3), {}, '[Not tracked]'],
        ['all read', ENTRIES.slice(0, 2), { got: true, gone: false }, '1/2 collected'],
    ] as const)('ITEMS-21: the header count of %s', (_, entries, flags, said) => {
        const r = render(
            <ChecklistSheet
                set={SET}
                entries={[...entries]}
                state={state({ flags })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                {...NO_EXTRAS}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        expect(spoken(r, '.collect-sub')).toBe(said);
    });

    it("ITEMS-33: a set totalled by a counter the state reads is counted as Inventory counts it, its rows' marks unchanged", () => {
        /* the counter knows 2 of 3 while the rows read 1, with 2 a pair it can't tell apart */
        const entries: CollectibleEntry[] = [
            { id: 'a', name: 'A', collectedBy: { flag: 'a' }, locationName: 'Lake' },
            /* the pair: unread, as a row with nothing to read */
            { id: 'b', name: 'B', locationName: 'Lake' },
            { id: 'c', name: 'C', locationName: 'Lake' },
        ];
        const sheetWith = (total: { value: number; text: string; max: number } | null) =>
            render(
                <ChecklistSheet
                    set={SET}
                    entries={entries}
                    state={state({ flags: { a: true, keep: true } })}
                    total={total}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName={undefined}
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
            );
        const counted = sheetWith({ value: 2, text: '2/3', max: 3 });
        expect(spoken(counted, '.collect-sub')).toBe('2/3 collected');
        counted.click(counted.button('All'));
        /* the pair keeps its marks: the counter says how many, not which */
        const unread = [...counted.container.querySelectorAll('.collect-row')].filter(row =>
            row.querySelector('.unknown-mark'),
        );
        expect(unread.map(row => row.querySelector('.collect-name')?.textContent)).toEqual([
            'B',
            'C',
        ]);
        /* the counter unread: the rows' own count, as before */
        expect(spoken(sheetWith(null), '.collect-sub')).toBe('1/1 collected · 2 [Not tracked]');
    });

    it('ITEMS-21, SPOILERS-09: nothing found and all kept back: "More not found yet", never "Nothing left to find"', () => {
        const r = sheet({ level: 'found' }, { got: false, gone: false });
        expect(names(r)).toEqual(['Who knows']);
        expect(r.container.querySelector('.collect-hidden-note')?.textContent).toBe(
            'More not found yet',
        );
        expect(r.text()).not.toContain('Nothing left to find');
    });

    it('ITEMS-21: with nothing hidden, no count line', () => {
        expect(sheet().container.querySelector('.collect-hidden-note')).toBeNull();
        expect(
            sheet({ hideFound: true }).container.querySelector('.collect-hidden-note'),
        ).toBeNull();
    });

    it("ITEMS-21, ITEMS-22, SPOILERS-09: a place's heading counts what's found of all its rows, hidden ones included", () => {
        const place = (name: string) => ({ locationName: name });
        const entries: CollectibleEntry[] = [
            { id: 'a', name: 'A', collectedBy: { flag: 'a' }, ...place('Lake') },
            { id: 'b', name: 'B', collectedBy: { flag: 'b' }, ...place('Lake') },
            { id: 'c', name: 'C', collectedBy: { flag: 'c' }, ...place('Lake') },
            { id: 'd', name: 'D', collectedBy: { flag: 'd' }, ...place('Hill') },
        ];
        const kickers = (opts: { level: SpoilerLevel; hideFound: boolean }, here?: string) =>
            [
                ...render(
                    underSpoilers(
                        <ChecklistSheet
                            set={SET}
                            entries={entries}
                            state={state({ flags: { a: true, b: false, c: false, d: true } })}
                            locationName={e => e.locationName ?? e.name}
                            currentLocationName={here}
                            findWayfind={() => null}
                            {...NO_EXTRAS}
                            hideFound={opts.hideFound}
                            onAsk={() => undefined}
                            onClose={() => undefined}
                        />,
                        scopeAt(opts.level),
                    ),
                ).container.querySelectorAll('.collect-group .sec-kicker'),
            ].map(k => [...k.children].map(c => c.textContent));
        /* the Lake shows one row either way; level 1 says what's found, with no total */
        expect(kickers({ level: 'found', hideFound: false })).toEqual([
            ['Lake', '1'],
            ['Hill', '1'],
        ]);
        expect(kickers({ level: 'all', hideFound: true })).toEqual([['Lake', '1/3']]);
        /* level 2 counts the whole place */
        expect(kickers({ level: 'left', hideFound: false })[0]).toEqual(['Lake', '1/3']);
        expect(kickers({ level: 'all', hideFound: false }, 'Lake')).toEqual([
            ['Lake', 'You are here · 1/3'],
        ]);
    });

    it('ITEMS-21: "You are here" goes with its place when every row there is hidden, and keeps a shown place first', () => {
        /* "Not yet place" is current, and its one row is hidden as not found */
        const hidden = sheet({ level: 'found', here: 'Not yet place' });
        expect(headings(hidden)).toEqual(['Got it place', 'Who knows place']);
        expect(hidden.text()).not.toContain('You are here');
        /* a found row's place, current, comes first */
        const shown = sheet({ level: 'found', here: 'Who knows place' });
        expect(headings(shown)).toEqual(['Who knows place', 'Got it place']);
        expect(shown.text()).toContain('You are here');
    });

    it('ITEMS-04: a found row is ticked, never struck through', () => {
        /* without comments, every rule that draws a checklist row or its name */
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const struck = [...css.matchAll(/([^{}]*\.collect-[^{}]*)\{([^}]*)\}/g)]
            .filter(([, , body]) => body?.includes('line-through'))
            .map(([, sel]) => sel?.trim());
        expect(struck).toEqual([]);
        const r = sheet({ level: 'found' });
        expect(
            r.container.querySelector('.collect-row.is-done .guide-mark.is-done'),
        ).not.toBeNull();
    });

    it('ITEMS-04: like a slot grid, a found row is in full colour and a row not found yet is greyed', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = [...css.matchAll(/([^{}]*\.collect-[^{}]*)\{([^}]*)\}/g)];
        const dimmed = rules
            .filter(
                ([, sel, body]) => sel?.includes('is-done') && /opacity|filter/.test(body ?? ''),
            )
            .map(([, sel]) => sel?.trim());
        expect(dimmed).toEqual([]);
        const greyed = rules.find(
            ([, sel]) => sel?.trim() === '.collect-row.is-missing .collect-name',
        );
        expect(greyed?.[2]).toMatch(/color:\s*var\(--muted\)/);
        const r = sheet({});
        expect(r.container.querySelectorAll('.collect-row.is-missing')).toHaveLength(1);
        expect(
            r.container.querySelector('.collect-row.is-missing .collect-dot.missing'),
        ).not.toBeNull();
    });

    it("ITEMS-22: with items found hidden, the found row leaves and the set's count stays", () => {
        const r = sheet({ hideFound: true });
        expect(names(r)).toEqual(['Not yet', 'Who knows']);
        expect(spoken(r, '.collect-sub')).toBe('1/2 collected · 1 [Not tracked]');
        expect(r.button('All')).toBeUndefined();
        /* everything found: nothing left, and it says so */
        const done = render(
            <ChecklistSheet
                set={SET}
                entries={ENTRIES.slice(0, 1)}
                state={state({ flags: { got: true } })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                {...NO_EXTRAS}
                hideFound
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        expect(done.text()).toContain('Nothing left to find');
    });

    it('ITEMS-07: counts only the missing rows as still to find, not the untracked ones', () => {
        const r = render(
            <ChecklistSheet
                set={SET}
                entries={ENTRIES}
                state={state({ flags: { got: true, gone: false } })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                {...NO_EXTRAS}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        expect(r.container.querySelector('.quickref-count-label')?.textContent).toBe(
            '1 still to find',
        );
        expect(spoken(r, '.collect-sub')).toBe('1/2 collected · 1 [Not tracked]');
    });
});

describe('ITEMS-28: an entry’s picture, where and the items it takes', () => {
    const ENTRY_SET: CollectibleEntry[] = [
        {
            id: 'got',
            name: 'Got it',
            collectedBy: { flag: 'got' },
            icon: 'pic-got',
            where: 'On the hill.',
        },
        {
            id: 'gone',
            name: 'Not yet',
            collectedBy: { flag: 'gone' },
            icon: 'pic-gone',
            needItems: ['bow'],
        },
        { id: 'bare', name: 'Bare', icon: 'pic-bare' },
    ];
    const r = () => {
        const v = render(
            <ChecklistSheet
                set={SET}
                entries={ENTRY_SET}
                state={state({ flags: { got: true, gone: false } })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
                iconUrl={id => (id ? `/pics/${id}.webp` : null)}
                needItems={ids => <span className="test-needs">{ids.join('+')}</span>}
                onShowCells={() => undefined}
            />,
        );
        v.click(v.button('All'));
        return v;
    };

    it('draws the picture in colour once collected, dimmed while missing, and as unknown while not tracked', () => {
        const pics = [...r().container.querySelectorAll('img.collect-pic')];
        expect(pics.map(p => [p.getAttribute('src'), p.className])).toEqual([
            ['/pics/pic-got.webp', 'collect-pic '],
            ['/pics/pic-gone.webp', 'collect-pic is-missing'],
            /* not tracked is drawn as unknown, never as missing */
            ['/pics/pic-bare.webp', 'collect-pic is-untracked'],
        ]);
    });

    it('opens to its where line and its items, and to no facts and no placeholder when it has none', () => {
        const v = r();
        for (const name of [/Got it/, /Not yet/, /^Bare/]) v.click(v.button(name));
        const text = v.text();
        expect(text).toContain('On the hill.');
        expect(v.container.querySelector('.test-needs')?.textContent).toBe('bow');
        const bodies = [...v.container.querySelectorAll('.collect-body')];
        expect(bodies).toHaveLength(3);
        /* ITEMS-32: a row with no fact shows none, and no "no data" line in their place */
        expect(bodies[2]?.querySelector('.facts')).toBeNull();
        expect(text).not.toContain('No requirement data');
    });
});

describe('ITEMS-32: a row’s facts each on a labelled line, Where, Needs, Reward', () => {
    const facts = (entry: CollectibleEntry) => {
        const v = render(
            <ChecklistSheet
                set={SET}
                entries={[entry]}
                state={state({ flags: {} })}
                locationName={e => e.name}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
                iconUrl={() => null}
                needItems={ids => <span className="test-needs">{ids.join('+')}</span>}
                onShowCells={() => undefined}
            />,
        );
        v.click(v.button('All'));
        v.click(v.button(/^Fairy/));
        return [...v.container.querySelectorAll('.facts > dt')].map(dt => [
            dt.textContent,
            dt.nextElementSibling?.textContent,
        ]);
    };
    /* given out of order, so a sheet drawing fields as the entry lists them fails */
    const ALL: CollectibleEntry = {
        id: 'f',
        name: 'Fairy',
        reward: 'A bigger quiver',
        needItems: ['hammer'],
        needs: [['Adult']],
        where: 'In the shell.',
        collectedBy: { flag: 'f' },
    };

    it('labels each fact and draws them in the one order', () => {
        expect(facts(ALL)).toEqual([
            ['Where', 'In the shell.'],
            ['Needs', 'Adulthammer'],
            ['Reward', 'A bigger quiver'],
        ]);
    });

    it.each([
        ['the where', { where: undefined }, ['Needs', 'Reward']],
        ['the needs', { needItems: undefined, needs: undefined }, ['Where', 'Reward']],
        ['the reward', { reward: undefined }, ['Where', 'Needs']],
        [
            'every fact',
            { where: undefined, needItems: undefined, needs: undefined, reward: undefined },
            [],
        ],
    ])('leaves out a line without %s, no placeholder in its place', (_c, over, labels) => {
        expect(facts({ ...ALL, ...over }).map(([l]) => l)).toEqual(labels);
    });

    it('takes needs from either the items or the text alone', () => {
        expect(facts({ ...ALL, needs: undefined })[1]).toEqual(['Needs', 'hammer']);
        expect(facts({ ...ALL, needItems: undefined })[1]).toEqual(['Needs', 'Adult']);
    });
});

describe('ITEMS-29: a checklist row marked by its picture, the tick and the unknown mark', () => {
    const sheetOf = (entries: CollectibleEntry[], set: CollectibleSet = SET) =>
        render(
            <ChecklistSheet
                set={set}
                entries={entries}
                state={state({ flags: { got: true, gone: false } })}
                locationName={() => 'Here'}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
                iconUrl={id => (id ? `/pics/${id}.webp` : null)}
                needItems={() => null}
                onShowCells={() => undefined}
            />,
        );
    /* one row of each state, with an entry picture, with only the set's, or with none */
    const rows = (entries: CollectibleEntry[], set: CollectibleSet = SET) => {
        const v = sheetOf(entries, set);
        v.click(v.button('All'));
        return [...v.container.querySelectorAll('.collect-row-head')].map(head => ({
            name: head.querySelector('.collect-name')?.textContent,
            dot: head.querySelector('.collect-dot') !== null,
            pic: head.querySelector('img.collect-pic')?.getAttribute('src') ?? null,
            picClass: head.querySelector('img.collect-pic')?.className ?? null,
            /* what follows the name, said as a screen reader says it */
            right: [...head.children]
                .slice([...head.children].findIndex(c => c.classList.contains('collect-name')) + 1)
                .map(spokenText)
                .join(''),
            title: head.querySelector('[title]')?.getAttribute('title') ?? null,
            words: head.textContent,
        }));
    };
    const THREE = (icon?: (id: string) => string): CollectibleEntry[] => [
        { id: 'got', name: 'Got it', collectedBy: { flag: 'got' }, icon: icon?.('got') },
        { id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' }, icon: icon?.('gone') },
        { id: 'bare', name: 'Who knows', icon: icon?.('bare') },
    ];

    it("an entry's own picture is its only mark, coloured or greyed by state, with no dot", () => {
        const got = rows(
            THREE(id => `own-${id}`),
            { ...SET, icon: 'set-pic' },
        );
        expect(got.map(r => [r.dot, r.pic, r.picClass])).toEqual([
            [false, '/pics/own-got.webp', 'collect-pic '],
            [false, '/pics/own-gone.webp', 'collect-pic is-missing'],
            [false, '/pics/own-bare.webp', 'collect-pic is-untracked'],
        ]);
    });

    it("without its own, the set's picture is the mark, coloured or greyed by state", () => {
        const got = rows(THREE(), { ...SET, icon: 'heart-piece' });
        expect(got.map(r => [r.dot, r.pic, r.picClass])).toEqual([
            [false, '/pics/heart-piece.webp', 'collect-pic '],
            [false, '/pics/heart-piece.webp', 'collect-pic is-missing'],
            [false, '/pics/heart-piece.webp', 'collect-pic is-untracked'],
        ]);
    });

    it("an entry's picture not built yet gives way to the set's", () => {
        const v = render(
            <ChecklistSheet
                set={{ ...SET, icon: 'heart-piece' }}
                entries={[
                    { id: 'got', name: 'Got it', collectedBy: { flag: 'got' }, icon: 'unbuilt' },
                ]}
                state={state({ flags: { got: true } })}
                locationName={() => 'Here'}
                currentLocationName={undefined}
                findWayfind={() => null}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
                iconUrl={id => (id && id !== 'unbuilt' ? `/pics/${id}.webp` : null)}
                needItems={() => null}
                onShowCells={() => undefined}
            />,
        );
        v.click(v.button('All'));
        expect(v.container.querySelector('img.collect-pic')?.getAttribute('src')).toBe(
            '/pics/heart-piece.webp',
        );
    });

    it('in a list with pictures, an entry with none keeps the square frame, a "?" in it, by state', () => {
        const entries: CollectibleEntry[] = [
            { id: 'pic', name: 'Pictured', collectedBy: { flag: 'got' }, icon: 'own-pic' },
            { id: 'got', name: 'Got it', collectedBy: { flag: 'got' } },
            { id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' } },
            { id: 'bare', name: 'Who knows' },
        ];
        const frames = (v: ReturnType<typeof render>) =>
            [...v.container.querySelectorAll('.collect-row-head')].map(head => [
                head.querySelector('.collect-name')?.textContent,
                head.querySelector('.collect-dot') !== null,
                head.querySelector('.collect-pic')?.className ?? null,
                head.querySelector('.collect-pic-none')?.textContent ?? null,
            ]);
        const v = sheetOf(entries);
        /* "Missing" shows first: the pictured row is hidden, and the rest keep its shape */
        expect(frames(v)).toEqual([
            ['Not yet', false, 'collect-pic collect-pic-none is-missing', '?'],
            ['Who knows', false, 'collect-pic collect-pic-none is-untracked', '?'],
        ]);
        v.click(v.button('All'));
        expect(frames(v)).toEqual([
            ['Pictured', false, 'collect-pic ', null],
            ['Got it', false, 'collect-pic collect-pic-none ', '?'],
            ['Not yet', false, 'collect-pic collect-pic-none is-missing', '?'],
            ['Who knows', false, 'collect-pic collect-pic-none is-untracked', '?'],
        ]);
    });

    it('with no picture at all, the dot stays, and a row not tracked has the one unknown mark instead', () => {
        const v = sheetOf(THREE());
        v.click(v.button('All'));
        const left = [...v.container.querySelectorAll('.collect-row-head')].map(head => {
            const mark = head.firstElementChild;
            return [
                head.querySelector('.collect-name')?.textContent,
                mark?.className,
                mark ? spokenText(mark) : '',
            ];
        });
        expect(left).toEqual([
            ['Got it', 'collect-dot got', ''],
            ['Not yet', 'collect-dot missing', ''],
            /* design rules 4 and 8: UnknownMark itself, not a dashed ring of the dot's own */
            ['Who knows', 'unknown-mark is-mark collect-dot-unknown', '[Not tracked]'],
        ]);
    });

    it('on the right: the green tick once collected, the unknown mark while not tracked, nothing while missing', () => {
        const got = rows(THREE(), { ...SET, icon: 'heart-piece' });
        expect(got.map(r => [r.name, r.right])).toEqual([
            ['Got it', '[Collected]'],
            ['Not yet', ''],
            ['Who knows', '[Not tracked]'],
        ]);
        /* the unknown mark says its name on a long press, and never as words on the row */
        expect(got[2]?.title).toBe('Not tracked');
        expect(got.map(r => r.words)).not.toContainEqual(expect.stringMatching(/not tracked/i));
    });
});

describe('ITEMS-43, ITEMS-44: a list of hundreds, and rows that belong only while their when holds', () => {
    const ROOMS: CollectibleSet = { id: 'rooms', title: 'Rooms', noun: 'room', rows: 'left' };
    const ROOM_ROWS: CollectibleEntry[] = [
        { id: 'a', name: 'Hall', locationName: 'Keep', collectedBy: { flag: 'a' } },
        {
            id: 'b',
            name: 'Stair',
            locationName: 'Keep',
            collectedBy: { flag: 'b' },
            revealWhen: { flag: 'keep' },
        },
        { id: 'c', name: 'Vault', locationName: 'Crypt', collectedBy: { flag: 'c' } },
        {
            id: 'd',
            name: 'Far',
            locationName: 'Other',
            collectedBy: { flag: 'd' },
            when: { flag: 'open' },
        },
    ];
    const rooms = (
        level: SpoilerLevel,
        flags: Record<string, boolean>,
        set: CollectibleSet = ROOMS,
    ) =>
        render(
            underSpoilers(
                <ChecklistSheet
                    set={set}
                    entries={ROOM_ROWS}
                    state={state({ flags })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName={undefined}
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt(level),
            ),
        );
    const shut = { a: true, b: false, c: false, d: false, keep: true, open: false };

    it("ITEMS-43: a row whose when is unmet isn't listed or counted; unknown, it's not tracked", () => {
        const r = rooms('all', shut, { ...ROOMS, rows: 'all' });
        expect(names(r)).not.toContain('Far');
        expect(spoken(r, '.collect-sub')).toBe('1/3 collected');
        const unknownWhen = rooms(
            'all',
            { a: true, b: false, c: false, d: false, keep: true },
            {
                ...ROOMS,
                rows: 'all',
            },
        );
        expect(names(unknownWhen)).toContain('Far');
        expect(spoken(unknownWhen, '.collect-sub')).toBe('1/3 collected · 1 [Not tracked]');
    });

    it('ITEMS-44: lists only what is left, at every level, with no Missing/All filter', () => {
        const r = rooms('all', shut);
        expect(names(r)).toEqual(['Stair', 'Vault']);
        expect(r.button('All')).toBeUndefined();
        /* the found are counted in their place's heading, and what's left in words */
        expect(r.text()).toContain('1/2');
        expect(r.text()).toContain('2 still to find');
    });

    it('ITEMS-44: at level 1, names only the safe and says there are more, with no number', () => {
        const r = rooms('found', shut);
        expect(names(r)).toEqual(['Stair']);
        expect(r.container.querySelectorAll('.unseen-row')).toHaveLength(0);
        expect(r.container.querySelectorAll('.collect-group.is-unseen')).toHaveLength(0);
        expect(r.text()).toContain('More not found yet');
    });

    it('ITEMS-44: a kept-back row not read is counted as not tracked, never as not found', () => {
        /* the Stair's bit unread and its place not reached; the Vault unfound */
        const r = rooms('left', { a: true, c: false, d: false, keep: false, open: false });
        const kept = [...r.container.querySelectorAll('.collect-group.is-unseen')].map(
            e => e.textContent,
        );
        expect(kept).toEqual(['Not found yet1', 'Not tracked1']);
    });

    it('ITEMS-44: at level 2, what it keeps back is one count, not a "?" row each', () => {
        const r = rooms('left', shut);
        /* the Stair is safe (its place reached); the Vault isn't */
        expect(names(r)).toEqual(['Stair']);
        expect(r.container.querySelectorAll('.unseen-row')).toHaveLength(0);
        const kept = r.container.querySelector('.collect-group.is-unseen');
        expect(kept?.textContent).toBe('Not found yet1');
    });
});

describe('ITEMS-45: a list whose rows are places on the map opens the map', () => {
    const ROOMS: CollectibleSet = { id: 'rooms', title: 'Rooms', noun: 'room', rows: 'left' };
    const cellRow = (index: number): CollectibleEntry => {
        const row = CELL_ROWS[index];
        guardNotNull(row, () => `the fixture has no row ${index}`);
        return row;
    };
    const CELL_ROWS: CollectibleEntry[] = [
        {
            id: 'a',
            name: 'Column 1, row 1',
            locationName: 'Keep',
            collectedBy: { flag: 'a' },
            revealWhen: { flag: 'keep' },
            mapCell: 'n1_1',
        },
        {
            id: 'b',
            name: 'Column 2, row 1',
            locationName: 'Keep',
            collectedBy: { flag: 'b' },
            revealWhen: { flag: 'keep' },
            mapCell: 'n2_1',
        },
        {
            id: 'c',
            name: 'Column 3, row 1',
            locationName: 'Keep',
            collectedBy: { flag: 'c' },
            revealWhen: { flag: 'keep' },
            mapCell: 'n3_1',
        },
        {
            id: 'd',
            name: 'Column 9, row 9',
            locationName: 'Crypt',
            collectedBy: { flag: 'd' },
            revealWhen: { flag: 'crypt' },
            mapCell: 'n9_9',
        },
    ];
    const opened: Array<readonly string[]> = [];
    const sheet = (level: SpoilerLevel) =>
        render(
            underSpoilers(
                <ChecklistSheet
                    set={ROOMS}
                    entries={CELL_ROWS}
                    state={state({
                        flags: { a: true, b: false, c: false, d: false, crypt: false, keep: true },
                    })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName="Keep"
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    onShowCells={cells => opened.push(cells)}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt(level),
            ),
        );

    it('ITEMS-45, MAP-30: tapping a row opens the map on its cell, with no details to open first', () => {
        opened.length = 0;
        const r = sheet('all');
        const row = [...r.container.querySelectorAll<HTMLButtonElement>('.collect-row-head')].find(
            b => b.textContent?.includes('Column 2, row 1'),
        );
        expect(row?.querySelector('[aria-label="Show on map"]')).not.toBeNull();
        row?.click();
        expect(opened).toEqual([['n2_1']]);
        expect(row?.getAttribute('aria-expanded')).toBeNull();
    });

    it('ITEMS-45, MAP-30: a place’s heading says how many are left there and opens the map on them', () => {
        opened.length = 0;
        const r = sheet('all');
        const heads = [...r.container.querySelectorAll<HTMLButtonElement>('.collect-place-go')];
        expect(heads.map(h => h.textContent)).toEqual([
            'KeepYou are here · 2 left · Map',
            'Crypt1 left · Map',
        ]);
        heads[0]?.click();
        expect(opened).toEqual([['n2_1', 'n3_1']]);
    });

    it('ITEMS-45: at level 1 a place’s count leaves out what the list keeps back', () => {
        const r = sheet('found');
        const heads = [...r.container.querySelectorAll('.collect-place-go')].map(
            h => h.textContent,
        );
        expect(heads).toEqual(['KeepYou are here · 2 left · Map']);
    });

    const sheetOf = (
        entries: CollectibleEntry[],
        flags: Record<string, boolean>,
        level: SpoilerLevel,
    ) =>
        render(
            underSpoilers(
                <ChecklistSheet
                    set={{ ...ROOMS, rows: undefined }}
                    entries={entries}
                    state={state({ flags })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName={undefined}
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    onShowCells={cells => opened.push(cells)}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt(level),
            ),
        );
    const headsOf = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('.collect-group > :first-child')].map(h => [
            h.tagName.toLowerCase(),
            h.textContent,
        ]);

    it('ITEMS-45: a place with nothing left keeps the plain heading: no map to open on nothing', () => {
        const r = sheetOf(
            CELL_ROWS,
            { a: true, b: true, c: true, d: true, keep: true, crypt: true },
            'all',
        );
        r.click(r.button('All'));
        expect(headsOf(r)).toEqual([
            ['div', 'Keep3/3'],
            ['div', 'Crypt1/1'],
        ]);
    });

    it('ITEMS-45: rows not read are counted aside, never as found; all of them, the unknown mark alone', () => {
        opened.length = 0;
        /* b and c unread in the Keep; the Crypt's only row unread */
        const r = sheetOf(CELL_ROWS, { a: false, keep: true, crypt: true }, 'all');
        const heads = [...r.container.querySelectorAll<HTMLButtonElement>('.collect-place-go')];
        expect(heads.map(h => h.textContent)).toEqual(['Keep1 left · 2  · Map', 'Crypt · Map']);
        expect(heads[1]?.querySelector('[aria-label="Not tracked"]')).not.toBeNull();
        heads[1]?.click();
        expect(opened).toEqual([['n9_9']]);
    });

    it('ITEMS-45: at level 1 a place with rows kept back says more are left, no number', () => {
        /* the Crypt isn't reached: its row is kept back */
        const r = sheetOf(
            [...CELL_ROWS, { ...cellRow(3), id: 'e', locationName: 'Keep', mapCell: 'n4_1' }],
            { a: false, b: false, c: false, d: false, keep: true, crypt: false },
            'found',
        );
        expect(headsOf(r)[0]?.[1]).toContain('More left');
    });

    it('ITEMS-45: a mapped row with facts opens them, the map among its actions', () => {
        opened.length = 0;
        const r = sheetOf(
            [{ ...cellRow(0), where: 'Behind the clock' }],
            { a: false, keep: true },
            'all',
        );
        const head = r.container.querySelector<HTMLButtonElement>('.collect-row-head');
        if (!head) throw new Error('no row');
        r.click(head);
        expect(head?.getAttribute('aria-expanded')).toBe('true');
        expect(r.container.textContent).toContain('Behind the clock');
        [...r.container.querySelectorAll<HTMLButtonElement>('.tool-btn')]
            .find(b => b.textContent === 'Map')
            ?.click();
        expect(opened).toEqual([['n1_1']]);
    });

    it('ITEMS-45: a list of things, not places, keeps its rows that open and its counts', () => {
        const plain = render(
            underSpoilers(
                <ChecklistSheet
                    set={ROOMS}
                    entries={CELL_ROWS.map(({ mapCell: _cell, ...e }) => e)}
                    state={state({ flags: { a: true, keep: true } })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName={undefined}
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt('all'),
            ),
        );
        expect(plain.container.querySelector('.collect-place-go')).toBeNull();
        expect(plain.container.querySelector('.collect-map-go')).toBeNull();
        /* two rows not read, counted aside */
        expect(headsOf(plain)[0]).toEqual(['div', 'Keep1/1 · 2 ']);
        const row = plain.container.querySelector<HTMLButtonElement>('.collect-row-head');
        if (!row) throw new Error('no row');
        plain.click(row);
        expect(row?.getAttribute('aria-expanded')).toBe('true');
    });
});
