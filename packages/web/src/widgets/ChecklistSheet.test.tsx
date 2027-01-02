import {
    guardNotNull,
    type CollectibleEntry,
    type CollectibleSet,
    type GameManifest,
    type MapTrail,
    type SpoilerLevel,
} from '@mabelguide/sdk';

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { guideContext, type GuideContext } from '../prompt/guide-context.js';
import { wayfinding } from '../map/wayfinding.js';
import { waypointLayer } from '../map/map-focus.js';
import type { LocationMap } from '../chat/nudge.js';
import { render, spokenText } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ChecklistSheet } from './ChecklistSheet.js';
import { focusButton, focusedLabel, pressOnFocus } from '../testing/groupKeys.js';
import { ArrowPage, layOut } from '../testing/arrowRows.js';

const SET: CollectibleSet = { id: 'jars', title: 'Jars', noun: 'jar' };
const NO_EXTRAS = {
    iconUrl: () => null,
    needItems: () => null,
    onShowCells: () => undefined,
    guide: stubGuide(),
};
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

    it('SPOILERS-09, SPOILERS-13, ITEMS-82: at level 2, a row not found is a "?" row with no name, with its Reveal, under its place (safe to name here: no map holds it back)', () => {
        const revealed: string[] = [];
        const r = sheet({ level: 'left', onReveal: key => revealed.push(key) });
        expect(names(r)).toEqual(['Got it', 'Who knows']);
        expect(headings(r).at(-1)).toBe('Not yet place');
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

    it('ITEMS-101: rows with no place stand together under no heading, after the placed ones; a row named for its place keeps its heading', () => {
        const entries: CollectibleEntry[] = [
            { id: 'a', name: 'Plain A', collectedBy: { flag: 'a' } },
            { id: 'b', name: 'Gem', collectedBy: { flag: 'b' }, locationName: 'Lake' },
            { id: 'c', name: 'Plain C', collectedBy: { flag: 'c' } },
            { id: 'd', name: 'Hill', collectedBy: { flag: 'd' }, locationName: 'Hill' },
        ];
        const r = render(
            <ChecklistSheet
                set={SET}
                entries={entries}
                state={state({ flags: { a: false, b: false, c: false, d: false } })}
                locationName={e => e.locationName ?? e.name}
                hasPlace={e => e.locationName !== undefined}
                currentLocationName={undefined}
                findWayfind={() => null}
                {...NO_EXTRAS}
                hideFound={false}
                onAsk={() => undefined}
                onClose={() => undefined}
            />,
        );
        expect(headings(r)).toEqual(['Lake', 'Hill']);
        expect(names(r)).toEqual(['Gem', 'Hill', 'Plain A', 'Plain C']);
        /* the placeless rows share one block, so no heading line names them */
        expect(r.container.querySelectorAll('.collect-group')).toHaveLength(3);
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

/* #655 item 1: a "?" row says its place, where the place is safe to name */
describe('ITEMS-82, ITEMS-84, SPOILERS-50, SPOILERS-51: "?" rows under their place', () => {
    const manifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'test',
        requiresStateSchema: 2,
        title: 'Test',
        capabilities: [],
        items: {},
        locations: { fire: { name: 'Fire Temple' }, ice: { name: 'Ice Cavern' } },
    };
    const keys: CollectibleEntry[] = [
        ...[1, 2, 3, 4, 5].map(n => ({
            id: `k${n}`,
            name: `Fire Key ${n}`,
            locationName: 'Fire Temple',
            collectedBy: { flag: `k${n}` },
        })),
        { id: 'i1', name: 'Ice Key', locationName: 'Ice Cavern', collectedBy: { flag: 'i1' } },
    ];
    const keySheet = (level: SpoilerLevel, over: { rows?: 'left'; reveal?: (k: string) => void }) =>
        render(
            underSpoilers(
                <ChecklistSheet
                    set={{ ...SET, id: 'keys', rows: over.rows }}
                    entries={keys}
                    state={state({
                        flags: { k1: true, k2: false, k3: false, k4: false, k5: false, i1: false },
                    })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName="Fire Temple"
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt(level, { manifest, visited: ['fire'], here: 'fire' }),
                over.reveal,
            ),
        );
    const group = (r: ReturnType<typeof keySheet>, title: string) =>
        [...r.container.querySelectorAll('.collect-group')].find(
            g => g.querySelector('.sec-kicker > span')?.textContent === title,
        );

    it('ITEMS-82, SPOILERS-51: at level 2, the player’s place holds its named key and four "?" rows, each Reveal on its own key', () => {
        const revealed: string[] = [];
        const r = keySheet('left', { reveal: k => revealed.push(k) });
        const fire = group(r, 'Fire Temple');
        expect(fire?.querySelector('.sec-kicker')?.textContent).toContain('You are here');
        expect(fire?.querySelector('.sec-kicker')?.textContent).toContain('1/5');
        expect(fire?.querySelectorAll('.collect-name')).toHaveLength(1);
        const unseen = [...(fire?.querySelectorAll('[data-unseen]') ?? [])];
        expect(unseen.map(e => e.getAttribute('data-unseen'))).toEqual([
            'row:keys/k2',
            'row:keys/k3',
            'row:keys/k4',
            'row:keys/k5',
        ]);
        unseen[0]?.querySelector('button')?.click();
        expect(revealed).toEqual(['row:keys/k2']);
        expect(r.container.querySelector('.collect-group')?.textContent).toContain('Fire Temple');
    });
    it('ITEMS-83, SPOILERS-52: the unvisited place’s "?" row stays in the bottom block, with no place named', () => {
        const r = keySheet('left', {});
        expect(r.text()).not.toContain('Ice');
        const bottom = group(r, 'Not found yet');
        expect(
            [...(bottom?.querySelectorAll('[data-unseen]') ?? [])].map(e =>
                e.getAttribute('data-unseen'),
            ),
        ).toEqual(['row:keys/i1']);
    });
    it('SPOILERS-50: at level 1 no "?" row is drawn, and at level 3 each is named', () => {
        const one = keySheet('found', {});
        expect(one.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
        expect(one.text()).not.toContain('Ice');
        const all = keySheet('all', {});
        expect(all.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
        /* the Missing filter leaves the found key out */
        expect(all.container.querySelectorAll('.collect-name')).toHaveLength(5);
    });
    it('ITEMS-84: a list of what is left stays a count, with no "?" row', () => {
        const r = keySheet('left', { rows: 'left' });
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
        expect(group(r, 'Not found yet')?.textContent).toContain('5');
    });
});

/* #660 review: the order the "?" rows are drawn in, and which of them are placed at all */
describe('ITEMS-82, ITEMS-83: where the "?" rows go and in what order', () => {
    const manifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'test',
        requiresStateSchema: 2,
        title: 'Test',
        capabilities: [],
        items: {},
        locations: {
            fire: { name: 'Fire Temple' },
            ice: { name: 'Ice Cavern' },
            sky: { name: 'Sky Keep' },
        },
    };
    const key = (id: string, place: string | undefined): CollectibleEntry => ({
        id,
        name: `Key ${id}`,
        ...(place ? { locationName: place } : {}),
        collectedBy: { flag: id },
    });
    const draw = (
        entries: CollectibleEntry[],
        flags: Record<string, boolean>,
        visited: string[],
        over: { level?: SpoilerLevel; namesSafe?: boolean } = {},
    ) =>
        render(
            underSpoilers(
                <ChecklistSheet
                    set={{ ...SET, id: 'keys', ...(over.namesSafe ? { namesSafe: true } : {}) }}
                    entries={entries}
                    state={state({ flags })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName="Fire Temple"
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt(over.level ?? 'left', { manifest, visited, here: 'fire' }),
            ),
        );
    /* a group's rows in the order drawn: a name, or "?" for a row with no name */
    const order = (r: ReturnType<typeof draw>, title: string) =>
        [
            ...([...r.container.querySelectorAll('.collect-group')]
                .find(g => g.querySelector('.sec-kicker > span')?.textContent === title)
                ?.querySelectorAll('.collect-row') ?? []),
        ].map(row =>
            row.hasAttribute('data-unseen') ? '?' : row.querySelector('.collect-name')?.textContent,
        );

    it('ITEMS-82: a place draws its named rows before its "?" rows, whatever the order of its entries', () => {
        /* the missing key comes first in the entries, the found one after it */
        const r = draw(
            [key('f2', 'Fire Temple'), key('f1', 'Fire Temple'), key('f3', 'Fire Temple')],
            { f1: true, f2: false, f3: false },
            ['fire'],
        );
        expect(order(r, 'Fire Temple')).toEqual(['Key f1', '?', '?']);
    });

    it('ITEMS-82, ITEMS-21: the player’s place comes first, before another visited place with "?" rows', () => {
        const r = draw(
            [
                key('i1', 'Ice Cavern'),
                key('i2', 'Ice Cavern'),
                key('f1', 'Fire Temple'),
                key('f2', 'Fire Temple'),
            ],
            { i1: true, i2: false, f1: true, f2: false },
            ['fire', 'ice'],
        );
        expect(headings(r).slice(0, 2)).toEqual(['Fire Temple', 'Ice Cavern']);
        expect(order(r, 'Ice Cavern')).toEqual(['Key i1', '?']);
    });

    it('ITEMS-82: a visited place with only "?" rows is drawn after the player’s place, with its own heading', () => {
        const r = draw(
            [key('i1', 'Ice Cavern'), key('f1', 'Fire Temple')],
            { i1: false, f1: true },
            ['fire', 'ice'],
        );
        expect(headings(r).slice(0, 2)).toEqual(['Fire Temple', 'Ice Cavern']);
        expect(order(r, 'Ice Cavern')).toEqual(['?']);
    });

    it('ITEMS-82, ITEMS-21: where both places hold only "?" rows, the player’s place still comes first', () => {
        const r = draw(
            [key('i1', 'Ice Cavern'), key('f1', 'Fire Temple')],
            { i1: false, f1: false },
            ['fire', 'ice'],
        );
        expect(headings(r).slice(0, 2)).toEqual(['Fire Temple', 'Ice Cavern']);
    });

    it('ITEMS-83: with the names safe, a second place the level keeps back still has no heading for its "?" row', () => {
        const r = draw(
            [key('f2', 'Fire Temple'), key('s1', 'Sky Keep')],
            { f2: false, s1: false },
            ['fire'],
            { namesSafe: true },
        );
        expect(headings(r)).not.toContain('Sky Keep');
        expect(r.text()).not.toContain('Sky');
    });

    it('ITEMS-83: a row whose place is only its own name stays in the bottom block', () => {
        const r = draw(
            [key('f1', 'Fire Temple'), key('lone', undefined)],
            { f1: true, lone: false },
            ['fire'],
        );
        expect(headings(r).at(-1)).toBe('Not found yet');
        expect(order(r, 'Not found yet')).toEqual(['?']);
        expect(headings(r)).not.toContain('Key lone');
    });

    it('SPOILERS-50: at level 1 no "?" row is drawn and no heading is added for one', () => {
        const r = draw(
            [key('f1', 'Fire Temple'), key('i1', 'Ice Cavern'), key('f2', 'Fire Temple')],
            { f1: true, i1: false, f2: false },
            ['fire', 'ice'],
            { level: 'found' },
        );
        expect(r.container.querySelectorAll('[data-unseen]')).toHaveLength(0);
        expect(headings(r)).toEqual(['Fire Temple']);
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
                guide={stubGuide()}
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
                guide={stubGuide()}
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
                guide={stubGuide()}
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
            named: head.querySelector('[role="img"]')?.getAttribute('aria-label') ?? null,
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
                guide={stubGuide()}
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
        /* the unknown mark says its name to a screen reader (no tooltip, SETTINGS-164), and never as words on the row */
        expect(got[2]?.named).toBe('Not tracked');
        expect(got[2]?.title).toBeNull();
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

describe('ITEMS-48 to ITEMS-51: a row opens its pin on the map', () => {
    const STARS: CollectibleSet = { id: 'stars', title: 'Stars', noun: 'star' };
    const MAPLESS = { f1: pin('on_f1'), f2: pin('on_f2') };
    const twoFloors: LocationMap = {
        ...oneLayerMap([MAPLESS.f1], 'f1'),
        layers: [
            ...oneLayerMap([MAPLESS.f1], 'f1').layers,
            ...oneLayerMap([MAPLESS.f2], 'f2').layers,
        ],
    };
    const NAMES = { far: { name: 'Far Keep' }, here: { name: 'Home Keep' } };
    interface Opts {
        entries: CollectibleEntry[];
        here?: string;
        map?: LocationMap | undefined;
        level?: SpoilerLevel;
        flags?: Record<string, boolean>;
        routed?: string[];
        closed?: string[];
        guide?: GuideContext;
        wayfind?: () => void;
    }
    function open(o: Opts) {
        const guide =
            o.guide ??
            guideContext({
                catalogue: undefined,
                gameId: null,
                localIcons: new Set(),
                imageExt: 'png',
                gameState: state({ locationId: o.here ?? 'here' }),
                level: 'left',
                locMap: o.map,
                locationNames: NAMES,
                routeTo: lm => o.routed?.push(lm.id),
                ask: () => undefined,
            });
        return render(
            underSpoilers(
                <ChecklistSheet
                    set={STARS}
                    entries={o.entries}
                    state={state({ locationId: o.here ?? 'here', flags: o.flags ?? {} })}
                    locationName={e => e.locationName ?? e.name}
                    currentLocationName={undefined}
                    findWayfind={() => o.wayfind ?? null}
                    {...NO_EXTRAS}
                    guide={guide}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => o.closed?.push('closed')}
                />,
                scopeAt(o.level ?? 'all'),
            ),
        );
    }
    const head = (r: ReturnType<typeof open>, name: string) =>
        [...r.container.querySelectorAll<HTMLButtonElement>('.collect-row-head')].find(b =>
            b.textContent?.includes(name),
        );
    const pinned: CollectibleEntry = {
        id: 's1',
        name: 'Star One',
        collectedBy: { flag: 's1' },
        pinId: 'on_f1',
        locationId: 'here',
        locationName: 'Home Keep',
    };

    it('ITEMS-48: a pinned row with no facts opens the map routed to its pin, shutting the sheet', () => {
        const routed: string[] = [];
        const closed: string[] = [];
        const r = open({ entries: [pinned], map: twoFloors, routed, closed });
        const row = head(r, 'Star One');
        expect(row?.querySelector('[aria-label="Show on map"]')).not.toBeNull();
        r.click(row);
        expect(routed).toEqual(['on_f1']);
        expect(closed).toEqual(['closed']);
        expect(row?.getAttribute('aria-expanded')).toBeNull();
    });

    it('ITEMS-79: "Show on map" for a pin in another area opens that area and shuts the sheet, as for a pin here', () => {
        const opened: string[] = [];
        const closed: string[] = [];
        const base = guideContext({
            catalogue: undefined,
            gameId: null,
            localIcons: new Set(),
            imageExt: 'png',
            gameState: state({ locationId: 'here' }),
            level: 'left',
            locMap: twoFloors,
            locationNames: NAMES,
            routeTo: () => undefined,
            ask: () => undefined,
        });
        const guide = {
            ...base,
            otherArea: (pinId: string, loc: string) => () => {
                opened.push(`${loc}:${pinId}`);
            },
        };
        const far: CollectibleEntry = {
            ...pinned,
            pinId: 'far_pin',
            locationId: 'far',
            locationName: 'Far Keep',
        };
        const r = open({ entries: [far], guide, closed });
        r.click(head(r, 'Star One'));
        r.click(r.button(/Show on map/));
        expect(opened).toEqual(['far:far_pin']);
        expect(closed).toEqual(['closed']);
    });

    it('ITEMS-48: a pinned row with facts opens them, "Show on map" among its actions', () => {
        const routed: string[] = [];
        const closed: string[] = [];
        const r = open({
            entries: [{ ...pinned, where: 'Behind the waterfall' }],
            map: twoFloors,
            routed,
            closed,
        });
        const row = head(r, 'Star One');
        expect(row?.querySelector('[aria-label="Show on map"]')).toBeNull();
        r.click(row);
        expect(r.text()).toContain('Behind the waterfall');
        r.click(r.button(/Show on map/));
        expect(routed).toEqual(['on_f1']);
        expect(closed).toEqual(['closed']);
    });

    it('ITEMS-48: a row with a pin on the map has one way to it: "Show on map", no "Wayfind" beside it', () => {
        const r = open({
            entries: [{ ...pinned, where: 'Behind the waterfall' }],
            map: twoFloors,
            wayfind: () => undefined,
        });
        r.click(head(r, 'Star One'));
        expect(r.button(/Show on map/)).toBeDefined();
        expect(r.button('Wayfind')).toBeUndefined();
    });

    it('ITEMS-48: a row whose pin is found another way keeps "Wayfind"', () => {
        const r = open({
            entries: [{ id: 'x', name: 'Odd', collectedBy: { flag: 'x' } }],
            map: twoFloors,
            wayfind: () => undefined,
        });
        r.click(head(r, 'Odd'));
        expect(r.button('Wayfind')).toBeDefined();
        expect(r.button(/Show on map/)).toBeUndefined();
    });

    it('ITEMS-48: a row with no pin stays a plain row', () => {
        const routed: string[] = [];
        const bare: CollectibleEntry = { id: 'c', name: '100 coins', collectedBy: { flag: 'c' } };
        const r = open({ entries: [bare], map: twoFloors, routed });
        const row = head(r, '100 coins');
        expect(row?.querySelector('[aria-label="Show on map"]')).toBeNull();
        expect(row?.getAttribute('aria-expanded')).toBe('false');
        r.click(row);
        expect(row?.getAttribute('aria-expanded')).toBe('true');
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(r.text()).not.toContain('On the map in');
        expect(routed).toEqual([]);
    });

    it('ITEMS-49: a row still masked as "?" opens no pin, and names no place', () => {
        const routed: string[] = [];
        const r = open({
            entries: [pinned],
            map: twoFloors,
            level: 'left',
            flags: { s1: false },
            routed,
        });
        const masked = r.container.querySelector('[data-unseen]');
        expect(masked?.getAttribute('data-unseen')).toBe('row:stars/s1');
        expect(r.text()).not.toContain('Star One');
        expect([...(masked?.querySelectorAll('button') ?? [])].map(b => b.textContent)).toEqual([
            'Reveal',
        ]);
        expect(r.container.querySelector('[aria-label="Show on map"]')).toBeNull();
        expect(r.text()).not.toContain('On the map in');
        expect(routed).toEqual([]);
    });

    it('ITEMS-49: found, the same row is drawn and opens its pin', () => {
        const routed: string[] = [];
        const r = open({
            entries: [pinned],
            map: twoFloors,
            level: 'left',
            flags: { s1: true },
            routed,
        });
        expect(r.container.querySelector('[data-unseen]')).toBeNull();
        r.click(head(r, 'Star One'));
        expect(routed).toEqual(['on_f1']);
    });

    it('ITEMS-50: a pin in another place says "On the map in <place>", as Ref does, and opens nothing', () => {
        const routed: string[] = [];
        const elsewhere = { ...pinned, locationId: 'far', locationName: 'Far Keep' };
        const r = open({ entries: [elsewhere], map: twoFloors, routed });
        const row = head(r, 'Star One');
        expect(row?.querySelector('[aria-label="Show on map"]')).toBeNull();
        r.click(row);
        expect(r.container.querySelector('.guide-where')?.textContent).toBe(
            'On the map in Far Keep',
        );
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(routed).toEqual([]);
    });

    it('ITEMS-50: where the player stands, a pin the map lacks (not built) says nothing', () => {
        const r = open({ entries: [pinned], map: undefined });
        r.click(head(r, 'Star One'));
        expect(r.container.querySelector('.guide-where')).toBeNull();
        expect(r.container.querySelector('[aria-label="Show on map"]')).toBeNull();
    });

    it('ITEMS-51: in a place of several floors, the route ends on the floor that holds the pin', () => {
        const trails: MapTrail[] = [];
        const way = wayfinding({
            gameState: state({ locationId: 'here' }),
            positionRef: { current: null },
            locMap: twoFloors,
            customPinsForLocation: [],
            pinName: () => undefined,
            landmarkName: lm => lm.label,
            next: null,
            send: () => undefined,
            showSpotlight: () => undefined,
            broadcastTrail: t => {
                if (t) trails.push(t);
            },
            mapShown: true,
            activePanel: 'map',
            setActivePanel: () => undefined,
            connectedClients: 1,
            flashToast: () => undefined,
            closeNudgeCard: () => undefined,
        });
        const guide = guideContext({
            catalogue: undefined,
            gameId: null,
            localIcons: new Set(),
            imageExt: 'png',
            gameState: state({ locationId: 'here' }),
            level: 'left',
            locMap: twoFloors,
            locationNames: NAMES,
            routeTo: way.plotRouteToLandmark,
            ask: () => undefined,
        });
        const upstairs = { ...pinned, id: 's2', name: 'Star Two', pinId: 'on_f2' };
        const r = open({ entries: [pinned, upstairs], guide });
        r.click(head(r, 'Star Two'));
        r.click(head(r, 'Star One'));
        expect(trails.map(t => t.waypoints.at(-1))).toEqual([
            expect.objectContaining({ landmarkId: 'on_f2', layerId: 'f2' }),
            expect.objectContaining({ landmarkId: 'on_f1', layerId: 'f1' }),
        ]);
        /* the floor the stop is drawn on is the one it names, whether the walk graphs have
         * loaded or not, and whatever floor they would put the point on */
        const [first] = trails.flatMap(t => t.waypoints.slice(-1));
        if (!first) throw new Error('no stop');
        const [f1, f2] = twoFloors.layers;
        if (!f1 || !f2) throw new Error('no floors');
        for (const nav of [null, { layerAt: () => 'f1' }, { layerAt: () => null }])
            expect(waypointLayer(first, twoFloors.layers, f1, nav).id).toBe('f2');
    });
});

describe('the Missing | All filter by keyboard', () => {
    it('STEAMENTRY-33: Left and Right, Home and End move the focus between Missing and All, picking nothing, and a controller’s arrows are left alone', () => {
        const r = render(
            underSpoilers(
                <ChecklistSheet
                    set={SET}
                    entries={ENTRIES}
                    state={state({ flags: { got: true, gone: false } })}
                    locationName={e => `${e.name} place`}
                    currentLocationName={undefined}
                    findWayfind={() => null}
                    {...NO_EXTRAS}
                    hideFound={false}
                    onAsk={() => undefined}
                    onClose={() => undefined}
                />,
                scopeAt('all', {}),
            ),
            { attached: true },
        );
        const missing = r.button('Missing');
        const all = r.button('All');
        focusButton(missing);
        expect(pressOnFocus('ArrowRight').defaultPrevented).toBe(true);
        expect(focusedLabel()).toBe('All');
        pressOnFocus('ArrowRight');
        expect(focusedLabel()).toBe('Missing');
        pressOnFocus('ArrowLeft');
        expect(focusedLabel()).toBe('All');
        pressOnFocus('Home');
        expect(focusedLabel()).toBe('Missing');
        pressOnFocus('End');
        expect(focusedLabel()).toBe('All');
        /* only the focus moved: the filter is still Missing's */
        expect(r.container.querySelector('.quickref-count-label')?.textContent).toMatch(
            /still to find/,
        );
        focusButton(missing);
        pressOnFocus('ArrowRight', { pad: true });
        expect(document.activeElement).toBe(missing);
        expect([missing, all].every(button => button?.tabIndex === 0)).toBe(true);
    });

    it('STEAMENTRY-34: with the page’s own arrows mounted, Up and Down leave the Missing | All row', () => {
        const drawn = render(
            <ArrowPage>
                {underSpoilers(
                    <ChecklistSheet
                        set={SET}
                        entries={ENTRIES}
                        state={state({ flags: { got: true, gone: false } })}
                        locationName={entry => `${entry.name} place`}
                        currentLocationName={undefined}
                        findWayfind={() => null}
                        {...NO_EXTRAS}
                        hideFound={false}
                        onAsk={() => undefined}
                        onClose={() => undefined}
                    />,
                    scopeAt('all', {}),
                )}
            </ArrowPage>,
            { attached: true },
        );
        layOut(drawn.container);
        const row = [drawn.button('Missing'), drawn.button('All')];
        focusButton(row[0]);
        pressOnFocus('ArrowUp');
        expect(row).not.toContain(document.activeElement);
        const rowTop = row[0]?.getBoundingClientRect().top ?? Number.NaN;
        expect(document.activeElement?.getBoundingClientRect().top).toBeLessThan(rowTop);
        focusButton(row[0]);
        pressOnFocus('ArrowDown');
        expect(row).not.toContain(document.activeElement);
        expect(document.activeElement?.getBoundingClientRect().top).toBeGreaterThan(rowTop);
    });
});
