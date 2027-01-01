import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue/catalogue-schema.js';
import { checkCatalogue } from './catalogue/catalogue-schema.js';
import type { ReferenceEntry } from './guide-schema.js';
import { ReferenceEntrySchema, ReferenceSectionSchema } from './guide-schema.js';
import { PADS } from './pads/index.js';
import { type PadId } from './pads/index-schema.js';
import {
    ROW_WHEN_WORDS,
    buttonSummary,
    padTapTargets,
    padUses,
    type PadUse,
    padProblems,
} from './ref-pad.js';
import { evaluate } from './condition.js';
import type { GameState } from './types-schema.js';
import { spoilerView } from './spoilers.js';
import { type SpoilerLevel } from './spoilers-schema.js';

const entry = (id: string, rows: ReferenceEntry['rows'], extra: Partial<ReferenceEntry> = {}) =>
    ReferenceEntrySchema.parse({ id, title: id, rows, ...extra });
const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} detail`,
    buttons,
    ...extra,
});
const shown = () => 'shown' as const;

/* whether two polylines cross: a segment of one over a segment of the other, not at a shared point */
function linesCross<P extends readonly [number, number]>(
    a: readonly P[],
    b: readonly P[],
    cross: (p: P, q: P, r: P, s: P) => boolean,
): boolean {
    return a.slice(1).some((q, i) =>
        b.slice(1).some((u, j) => {
            const [p, r] = [a[i], b[j]];
            return p !== undefined && r !== undefined && cross(p, q, r, u);
        }),
    );
}

describe('a Ref row on the pad: the contract', () => {
    it('PADREF-12: rows take buttons, when and short; entries and sections take pad', () => {
        const e = entry('jump', [row('Jump', ['A'], { when: ['in the air'], short: 'Jump' })], {
            pad: 'n64',
        });
        expect(e.pad).toBe('n64');
        expect(e.rows?.[0]).toMatchObject({ buttons: ['A'], when: ['in the air'], short: 'Jump' });
        const sec = ReferenceSectionSchema.parse({ id: 's', title: 'S', pad: 'ps', entries: [e] });
        expect(sec.pad).toBe('ps');
        expect(ReferenceEntrySchema.safeParse({ id: 'x', title: 'X', pad: 'wii' }).success).toBe(
            false,
        );
    });

    it('PADREF-12: a row is joined to each of its buttons, one use per row', () => {
        const e = entry('moves', [
            row('Jump', ['A']),
            row('Dive', ['A', 'Z']),
            { label: 'Aside', detail: 'no buttons' },
        ]);
        const { uses, byButton } = padUses('n64', [e], shown);
        expect(uses.map(u => u.label)).toEqual(['Jump', 'Dive']);
        expect(byButton.get('A')?.map(u => u.label)).toEqual(['Jump', 'Dive']);
        expect(byButton.get('Z')?.map(u => u.label)).toEqual(['Dive']);
        expect(byButton.has('B')).toBe(false);
    });

    it('PADREF-13: a button gives its count and its plain use', () => {
        const use = (label: string, when?: PadUse['when']): PadUse => ({
            entryId: 'e',
            entryTitle: 'e',
            label,
            needs: [],
            also: [],
            detail: '',
            text: label,
            with: [],
            buttons: ['A'],
            ...(when === undefined ? {} : { when }),
        });
        const a = buttonSummary([use('Dive', ['in the air']), use('Jump'), use('Roll', ['held'])]);
        expect(a.count).toBe(3);
        expect(a.plain?.label).toBe('Jump');
        expect(buttonSummary([use('Dive', ['held']), use('Roll', ['held'])]).plain?.label).toBe(
            'Dive',
        );
        expect(buttonSummary([])).toEqual({ count: 0, plain: undefined });
    });

    it('PADREF-14: only a button with a shown use can be tapped, the C buttons together', () => {
        const e = entry('moves', [row('Jump', ['A']), row('Look', ['cup'])]);
        const { byButton } = padUses('n64', [e], shown);
        const targets = padTapTargets('n64', byButton);
        const by = (id: string) => targets.find(t => t.id === id);
        expect(by('A')?.tappable).toBe(true);
        expect(by('B')?.tappable).toBe(false);
        expect(by('cup')).toBeUndefined();
        expect(by('C')).toEqual({
            id: 'C',
            buttons: ['cup', 'cleft', 'cright', 'cdown'],
            tappable: true,
        });
        expect(padTapTargets('ps', new Map()).every(t => !t.tappable)).toBe(true);
    });

    it('PADREF-21: a row takes only the words the core has', () => {
        for (const when of ROW_WHEN_WORDS)
            expect(entry('x', [row('r', ['A'], { when: [when] })]).rows).toHaveLength(1);
        expect(() => entry('x', [row('r', ['A'], { when: ['on a Tuesday'] })])).toThrow();
        for (const gone of ['charged', 'on the ground', 'underwater', 'with another button'])
            expect(() => entry('x', [row('r', ['A'], { when: [gone] })])).toThrow();
    });

    it('PADREF-12: a row names at most 16 buttons, each id at most 24 characters', () => {
        const ok = Array.from({ length: 16 }, (_, i) => `b${i}`);
        expect(entry('x', [row('r', ok)]).rows).toHaveLength(1);
        expect(() => entry('x', [row('r', [...ok, 'b16'])])).toThrow();
        expect(() => entry('x', [row('r', ['x'.repeat(25)])])).toThrow();
    });

    it('PADREF-22: a row takes a short of a few words only', () => {
        expect(() => entry('x', [row('r', ['A'], { short: 'x'.repeat(41) })])).toThrow();
        expect(() => entry('x', [row('r', ['A'], { short: '' })])).toThrow();
    });
});

describe('PADREF-07: uses follow the spoiler level and revealWhen', () => {
    const learnt = entry('learnt', [row('Jump', ['A'])], { revealWhen: { flag: 'learnt' } });
    const unlearnt = entry('unlearnt', [row('Spin', ['A', 'B'])], {
        revealWhen: { flag: 'spin' },
    });
    const flags = { learnt: true, spin: false };
    const state: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'a',
        position: null,
        inventory: [],
        objectives: {},
        flags,
        counters: {},
    };
    const view = (level: SpoilerLevel) => (e: ReferenceEntry) =>
        spoilerView(level, {
            found: 'none',
            safe: e.revealWhen ? evaluate(e.revealWhen, state, {}) : undefined,
            kind: 'title',
        });

    it.each<SpoilerLevel>(['found', 'left'])(
        'at level %s a move not learnt is neither shown nor counted',
        level => {
            const { uses, byButton } = padUses('n64', [learnt, unlearnt], view(level));
            expect(uses.map(u => u.label)).toEqual(['Jump']);
            expect(byButton.get('A')).toHaveLength(1);
            expect(byButton.has('B')).toBe(false);
        },
    );

    it('at level all every move counts', () => {
        const { byButton } = padUses('n64', [learnt, unlearnt], view('all'));
        expect(byButton.get('A')).toHaveLength(2);
        expect(byButton.get('B')).toHaveLength(1);
    });
});

describe('PADREF-17: the pack check', () => {
    const cat = (reference: Catalogue['reference']): Catalogue => ({
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference,
        chips: [],
        pinRules: [],
    });
    const sec = (pad: PadId | undefined, rows: ReferenceEntry['rows']) => [
        ReferenceSectionSchema.parse({
            id: 's',
            title: 'S',
            ...(pad ? { pad } : {}),
            entries: [{ id: 'e', title: 'E', rows }],
        }),
    ];

    it('refuses a button its pad does not have', () => {
        expect(checkCatalogue(cat(sec('xbox', [row('Jump', ['A']), row('Aim', ['Z'])])))).toEqual([
            'reference s/e row 2: pad xbox has no button "Z"',
        ]);
    });

    it('refuses buttons where no pad is named, and a button twice', () => {
        expect(padProblems(sec(undefined, [row('Jump', ['A'])]))).toEqual([
            'reference s/e row 1: names buttons but no pad is named',
        ]);
        expect(padProblems(sec('ps', [row('Jump', ['Cross', 'Cross'])]))).toEqual([
            'reference s/e row 1: buttons names button "Cross" twice',
        ]);
    });

    it('PADREF-17: one message for a button, however it is wrong', () => {
        expect(padProblems(sec(undefined, [row('Jump', ['Nope', 'Nope'])]))).toEqual([
            'reference s/e row 1: names buttons but no pad is named',
        ]);
        expect(padProblems(sec('ps', [row('Jump', ['Nope', 'Nope'])]))).toEqual([
            'reference s/e row 1: pad ps has no button "Nope"',
        ]);
    });

    it('the entry pad wins over the section pad', () => {
        const s = ReferenceSectionSchema.parse({
            id: 's',
            title: 'S',
            pad: 'ps',
            entries: [{ id: 'e', title: 'E', pad: 'n64', rows: [row('Jump', ['A'])] }],
        });
        expect(padProblems([s])).toEqual([]);
    });

    it('PADREF-18: an entry with no pad draws as today', () => {
        const plain = sec(undefined, [{ label: 'Jump', detail: 'Press A' }]);
        expect(checkCatalogue(cat(plain))).toEqual([]);
        expect(padUses('ps', [], shown)).toEqual({ uses: [], byButton: new Map() });
    });
});

describe('the pads are core data', () => {
    const ids = Object.keys(PADS) as PadId[];

    it('PADREF-15: six pads, each with buttons, a route per line and no game id', () => {
        expect(ids).toEqual(['n64', 'ps', 'xbox', 'gamecube', 'dreamcast', 'snes']);
        for (const id of ids) {
            const pad = PADS[id];
            expect(pad.id).toBe(id);
            const bids = pad.buttons.map(b => b.id);
            expect(new Set(bids).size).toBe(bids.length);
            for (const b of pad.buttons) {
                expect(b.route.length).toBeGreaterThan(0);
                expect(['left', 'right', 'top', 'bottom']).toContain(b.side);
            }
        }
        const text = JSON.stringify(PADS).toLowerCase();
        for (const game of ['zelda', 'mario', 'sonic', 'goldeneye', 'doom'])
            expect(text).not.toContain(game);
    });

    it('PADREF-16: shoulder buttons are labelled on top and the D-pad is called D-pad', () => {
        const bad = ids.flatMap(id =>
            PADS[id].buttons.flatMap(b => {
                const shoulder = /^(L|R|L1|R1|L2|R2|LB|RB|LT|RT)$/.test(b.id);
                return [
                    ...(shoulder && (b.side !== 'top' || b.layer !== 'behind')
                        ? [`${id} ${b.id} is not on top and behind`]
                        : []),
                    ...(b.id === 'dpad' && b.name !== 'D-pad' ? [`${id} dpad is "${b.name}"`] : []),
                ];
            }),
        );
        expect(bad).toEqual([]);
        expect(PADS.n64.buttons.find(b => b.id === 'Z')?.layer).toBe('underneath');
        expect(JSON.stringify(PADS)).not.toMatch(/directional/i);
    });

    it('PADREF-19: each route ends on the edge of the drawing, and none cross', () => {
        type P = readonly [number, number];
        const side = (p: P, q: P, r: P) =>
            Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
        const cross = (a: P, b: P, c: P, d: P) =>
            side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
        const bad = ids.flatMap(id => {
            const pad = PADS[id];
            const [, top = 0, , h = 0] = pad.viewBox.split(' ').map(Number);
            const lines = pad.buttons.map(b => ({
                id: b.id,
                end: b.route[b.route.length - 1] ?? [b.x, b.y],
                pts: [[b.x, b.y] as const, ...b.route],
                side: b.side,
            }));
            const off = lines
                .filter(l => {
                    const [x, y] = l.end;
                    const edge =
                        x <= 0 ||
                        x >= 400 ||
                        y <= top + 8 ||
                        (l.side === 'bottom' && y >= 0.75 * h);
                    return !edge;
                })
                .map(l => `${id} ${l.id} ends inside the drawing`);
            const crossed = lines.flatMap((s, i) =>
                lines
                    .slice(i + 1)
                    .filter(t => linesCross(s.pts, t.pts, cross))
                    .map(t => `${id} ${s.id}/${t.id} cross`),
            );
            return [...off, ...crossed];
        });
        expect(bad).toEqual([]);
    });

    it('PADREF-20: tap areas are at least 56 units across and none overlap', () => {
        type Hit = (typeof PADS)['n64']['buttons'][number]['hit'];
        const size = (h: Hit) => ('r' in h ? 2 * h.r : Math.min(h.w, h.h));
        /* how far two areas lie over each other: positive is an overlap */
        const over = (a: Hit, b: Hit): number => {
            if ('r' in a && 'r' in b) return a.r + b.r - Math.hypot(a.cx - b.cx, a.cy - b.cy);
            if ('r' in a || 'r' in b) {
                const [c, q] = 'r' in a ? [a, b] : [b, a];
                if (!('r' in c) || 'r' in q) return 0;
                const x = Math.max(q.x, Math.min(c.cx, q.x + q.w));
                const y = Math.max(q.y, Math.min(c.cy, q.y + q.h));
                return c.r - Math.hypot(c.cx - x, c.cy - y);
            }
            return Math.min(
                Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
                Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
            );
        };
        for (const id of ids) {
            const pad = PADS[id];
            const areas = [
                ...pad.buttons.filter(b => b.group === undefined).map(b => [b.id, b.hit] as const),
                ...pad.groups.map(g => [g.id, g.hit] as const),
            ];
            areas.forEach(([n, a], i) => {
                expect(size(a), `${id} ${n} small`).toBeGreaterThanOrEqual(56);
                areas.slice(i + 1).forEach(([m, b]) => {
                    expect(over(a, b), `${id} ${n}/${m} overlap`).toBeLessThanOrEqual(0.5);
                });
            });
        }
    });
});
