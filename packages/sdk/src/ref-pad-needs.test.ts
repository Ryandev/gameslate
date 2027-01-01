import { describe, expect, it } from 'vitest';
import type { ReferenceEntry } from './guide-schema.js';
import { guideConditionSites, guideItemReferences } from './guide.js';
import { ReferenceEntrySchema, ReferenceSectionSchema } from './guide-schema.js';
import { buttonSummary, padProblems, padUses, SEQUENCE_WORDS } from './ref-pad.js';

const row = (label: string, extra: object = {}) => ({
    label,
    detail: `${label} detail`,
    buttons: ['Cross'],
    ...extra,
});
const entry = (rows: object[], extra: object = {}): ReferenceEntry =>
    ReferenceEntrySchema.parse({ id: 'e', title: 'E', rows, ...extra });
const parses = (r: object) =>
    ReferenceEntrySchema.safeParse({ id: 'e', title: 'E', rows: [r] }).success;
const shown = () => 'shown' as const;
const sec = (e: ReferenceEntry) =>
    ReferenceSectionSchema.parse({ id: 's', title: 'S', pad: 'ps', entries: [e] });

describe('PADREF-33: a row needs several items, all of them', () => {
    it('takes 1 to 6 ids and nothing else', () => {
        expect(parses(row('Swim', { needs: ['a', 'b', 'c'] }))).toBe(true);
        expect(parses(row('Swim', { needs: [] }))).toBe(false);
        expect(parses(row('Swim', { needs: ['1', '2', '3', '4', '5', '6', '7'] }))).toBe(false);
        expect(parses(row('Swim', { needs: ['bad id'] }))).toBe(false);
    });
    it('the item ids are checked against the catalogue', () => {
        const e = entry([row('Swim', { needs: ['wolf', 'holy'] })]);
        expect(guideItemReferences([sec(e)], undefined)).toEqual([
            ['reference s/e row 1.needs', 'wolf'],
            ['reference s/e row 1.needs', 'holy'],
        ]);
    });
    it('the use carries them', () => {
        const e = entry([row('Swim', { needs: ['wolf'] })]);
        expect(padUses('ps', [e], shown).uses[0]?.needs).toEqual(['wolf']);
    });
});

describe('PADREF-34: a row has revealWhen', () => {
    const e = entry([
        row('Open', { buttons: ['Cross'] }),
        row('Secret', { buttons: ['Cross'], revealWhen: { has: 'x' } }),
    ]);
    it('is a condition, read by the pack check', () => {
        expect(parses(row('r', { revealWhen: { has: 'x' } }))).toBe(true);
        expect(parses(row('r', { revealWhen: 'soon' }))).toBe(false);
        expect(guideConditionSites([sec(e)], undefined).map(([w]) => w)).toContain(
            'reference s/e row 2.revealWhen',
        );
    });
    it('withholds the row while unmet: not shown, not counted', () => {
        const none = padUses('ps', [e], shown, () => 'withheld');
        expect(none.uses).toEqual([]);
        expect(none.byButton.size).toBe(0);
        const some = padUses('ps', [e], shown, r => (r.label === 'Secret' ? 'withheld' : 'shown'));
        expect(some.uses.map(u => u.label)).toEqual(['Open']);
        expect(padUses('ps', [e], shown).uses).toHaveLength(2);
    });
});

describe('PADREF-35: also, the plain needs', () => {
    it('1 to 4 phrases of 1 to 40 characters', () => {
        expect(parses(row('r', { also: ['MP'] }))).toBe(true);
        expect(parses(row('r', { also: [] }))).toBe(false);
        expect(parses(row('r', { also: ['1', '2', '3', '4', '5'] }))).toBe(false);
        expect(parses(row('r', { also: [''] }))).toBe(false);
        expect(parses(row('r', { also: ['x'.repeat(41)] }))).toBe(false);
    });
    it('the use carries them', () => {
        const e = entry([row('Dive', { also: ['deep water'] })]);
        expect(padUses('ps', [e], shown).uses[0]?.also).toEqual(['deep water']);
    });
});

describe('PADREF-36: when has "pressed again"', () => {
    it('takes it, with another word', () => {
        expect(parses(row('r', { when: ['pressed again'] }))).toBe(true);
        expect(parses(row('r', { when: ['pressed again', 'in the air'] }))).toBe(true);
        expect(parses(row('r', { when: ['pressed twice'] }))).toBe(false);
    });
});

describe('PADREF-37: a row has a sequence', () => {
    it('takes the words the web draws, any case', () => {
        for (const w of ['a', 'up', 'down', 'left', 'right', 'forward', 'back', 'Down-Forward'])
            expect(parses(row('r', { sequence: [w] }))).toBe(true);
        for (const w of ['up-forward', 'up-back', 'down-back'])
            expect(parses(row('r', { sequence: [w] }))).toBe(true);
    });
    it('PADREF-97: takes the four C buttons, any case, but a held D-pad refuses them', () => {
        for (const w of ['c-up', 'c-down', 'c-left', 'C-Right'])
            expect(parses(row('r', { sequence: [w] })), w).toBe(true);
        expect(SEQUENCE_WORDS).toEqual(
            expect.arrayContaining(['c-up', 'c-down', 'c-left', 'c-right']),
        );
        expect(parses(row('r', { with: ['dpad'], withDirection: 'c-up' }))).toBe(false);
    });
    it('PADREF-97: a C button is no direction a held D-pad takes', () => {
        for (const w of ['c-up', 'c-down', 'c-left', 'c-right', 'C-Up'])
            expect(parses(row('r', { with: ['dpad'], withDirection: w })), w).toBe(false);
        expect(parses(row('r', { with: ['dpad'], withDirection: 'up' }))).toBe(true);
    });
    it('refuses another word, none, nine steps', () => {
        expect(parses(row('r', { sequence: ['sideways'] }))).toBe(false);
        expect(parses(row('r', { sequence: [] }))).toBe(false);
        expect(parses(row('r', { sequence: Array.from({ length: 9 }, () => 'up') }))).toBe(false);
    });
    it('an entry keeps any word', () => {
        expect(
            ReferenceEntrySchema.safeParse({ id: 'e', title: 'E', sequence: ['c-up'] }).success,
        ).toBe(true);
    });
    it('the pack check wants the press: buttons', () => {
        const e = entry([{ label: 'Hop', detail: 'd', sequence: ['down', 'up'] }]);
        expect(padProblems([sec(e)])).toEqual([
            'reference s/e row 1: sequence needs buttons, the press',
        ]);
        expect(padProblems([sec(entry([row('Hop', { sequence: ['down', 'up'] })]))])).toEqual([]);
    });
    it('the use carries it, its words lowercased', () => {
        const e = entry([row('Hop', { sequence: ['Down-Forward', 'UP', 'a'] })]);
        expect(padUses('ps', [e], shown).uses[0]?.sequence).toEqual(['down-forward', 'up', 'a']);
    });
    it('a sequence without buttons does not hide the other problems of its row', () => {
        const e = entry([{ label: 'Hop', detail: 'd', sequence: ['up'], with: ['Square'] }]);
        expect(padProblems([sec(e)])).toEqual([
            'reference s/e row 1: sequence needs buttons, the press',
            'reference s/e row 1: `with` needs `buttons`, what is pressed',
        ]);
    });
});

describe('PADREF-38: needs and also never make the plain use', () => {
    it('skips a row with either, else the first', () => {
        const e = entry([
            row('Double', { needs: ['boots'] }),
            row('Mp', { also: ['MP'] }),
            row('Jump'),
        ]);
        const uses = padUses('ps', [e], shown).byButton.get('Cross') ?? [];
        expect(buttonSummary(uses).plain?.label).toBe('Jump');
        /* every row has one: the first is the plain use, as PADREF-13 says for all-`when` rows */
        const all = padUses('ps', [entry([row('Double', { needs: ['boots'] })])], shown);
        expect(buttonSummary(all.byButton.get('Cross') ?? []).plain?.label).toBe('Double');
    });
});

describe('PADREF-25: an entry with its own pad is a set of its own (the forms)', () => {
    it('names On foot, As a bat, As mist as sets beside the shared entries', async () => {
        const { padSets } = await import('./ref-pad.js');
        const mk = (id: string, extra: object = {}) =>
            ReferenceEntrySchema.parse({ id, title: id, rows: [row(id)], ...extra });
        const s = ReferenceSectionSchema.parse({
            id: 's',
            title: 'S',
            pad: 'ps',
            entries: [mk('menu'), mk('foot', { pad: 'ps' }), mk('bat', { pad: 'ps' })],
        });
        expect(padSets(s).map(x => [x.id, x.entries.map(e => e.id)])).toEqual([
            ['foot', ['foot', 'menu']],
            ['bat', ['bat', 'menu']],
        ]);
    });
});
