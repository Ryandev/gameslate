import { describe, expect, it } from 'vitest';
import type { ReferenceEntry, ReferenceSection } from './guide.js';
import { ReferenceEntrySchema, ReferenceSectionSchema } from './guide.js';
import { buttonSummary, padProblems, padSets, padTapTargets, padUses } from './ref-pad.js';

const entry = (id: string, rows: ReferenceEntry['rows'], extra: Partial<ReferenceEntry> = {}) =>
    ReferenceEntrySchema.parse({ id, title: `T ${id}`, rows, ...extra });
const row = (label: string, extra: object) => ({ label, detail: `${label} detail`, ...extra });
const shown = () => 'shown' as const;
const section = (pad: string | undefined, entries: ReferenceEntry[]): ReferenceSection =>
    ReferenceSectionSchema.parse({ id: 's', title: 'S', ...(pad ? { pad } : {}), entries });
const problems = (pad: string | undefined, rows: ReferenceEntry['rows']) =>
    padProblems([section(pad, [entry('e', rows)])]);

describe('PADREF-23: when is a list of 1 to 3 words, none twice', () => {
    const when = (w: string[]) => () => entry('x', [row('r', { buttons: ['A'], when: w })]);

    it('takes one to three words from the closed list', () => {
        expect(when(['held'])).not.toThrow();
        expect(when(['held', 'with a direction', 'in the air'])).not.toThrow();
    });

    it('refuses none, four, a word twice and a bare word', () => {
        expect(when([])).toThrow();
        expect(when(['held', 'running', 'aiming', 'flying'])).toThrow();
        expect(when(['held', 'held'])).toThrow();
        expect(() => entry('x', [row('r', { buttons: ['A'], when: 'held' })])).toThrow();
    });

    it('PADREF-21: the new words are in, the dropped words are out', () => {
        for (const w of ['in water', 'tapped fast', 'flying', 'in battle', 'in a menu'])
            expect(when([w])).not.toThrow();
        for (const w of ['holding something', 'at the right spot', 'pressed in'])
            expect(when([w])).not.toThrow();
        for (const w of ['underwater', 'charged', 'on the ground', 'with another button'])
            expect(when([w])).toThrow();
    });
});

describe('PADREF-32: four more when words', () => {
    const when = (w: string[]) => () => entry('x', [row('r', { buttons: ['A'], when: w })]);

    it('takes at the right moment, on letting go, in a vehicle and flicked', () => {
        for (const w of ['at the right moment', 'on letting go', 'in a vehicle', 'flicked'])
            expect(when([w]), w).not.toThrow();
        expect(when(['flicked', 'in a vehicle', 'on letting go'])).not.toThrow();
    });

    it('still refuses a word outside the list', () => {
        for (const w of ['on the world map', 'in this form', 'just after another'])
            expect(when([w]), w).toThrow();
    });
});

describe('PADREF-24: buttons are pressed, with is held meanwhile', () => {
    const beak = entry('beak', [row('Beak Barge', { buttons: ['B'], with: ['Z'] })], {
        pad: 'n64',
    });

    it('lists a with row under both its buttons, each naming the other', () => {
        const { uses, byButton } = padUses('n64', [beak], shown);
        expect(uses).toHaveLength(1);
        expect(byButton.get('B')).toEqual(uses);
        expect(byButton.get('Z')).toEqual(uses);
        expect(uses[0]).toMatchObject({ buttons: ['B'], with: ['Z'] });
    });

    it('counts it once on each button, and it is no plain use', () => {
        const { byButton } = padUses('n64', [beak], shown);
        expect(buttonSummary(byButton.get('Z') ?? [])).toMatchObject({ count: 1 });
        const plain = entry('p', [row('Jump', { buttons: ['B'] })]);
        const both = padUses('n64', [beak, plain], shown).byButton.get('B') ?? [];
        expect(buttonSummary(both).plain?.label).toBe('Jump');
        expect(
            padTapTargets('n64', padUses('n64', [beak], shown).byButton).find(t => t.id === 'Z'),
        ).toMatchObject({
            tappable: true,
        });
    });

    it('any of the buttons pressed does it, so a row of two is under both', () => {
        const e = entry('pages', [row('Turn page', { buttons: ['L', 'R'] })]);
        const { uses, byButton } = padUses('n64', [e], shown);
        expect(uses).toHaveLength(1);
        expect(byButton.get('L')).toEqual(uses);
        expect(byButton.get('R')).toEqual(uses);
    });

    it('the pack check refuses a with button the pad lacks, one also pressed, and with alone', () => {
        expect(problems('n64', [row('Barge', { buttons: ['B'], with: ['Q'] })])).toEqual([
            'reference s/e row 1: pad n64 has no button "Q"',
        ]);
        expect(problems('n64', [row('Barge', { buttons: ['B', 'Z'], with: ['Z'] })])).toEqual([
            'reference s/e row 1: button "Z" is both pressed and held (with)',
        ]);
        expect(problems('n64', [row('Barge', { with: ['Z'] })])).toEqual([
            'reference s/e row 1: `with` needs `buttons`, what is pressed',
        ]);
        expect(problems('n64', [row('Barge', { buttons: ['B'], with: ['Z'] })])).toEqual([]);
        expect(problems(undefined, [row('Barge', { buttons: ['B'], with: ['Z'] })])).toEqual([
            'reference s/e row 1: names buttons but no pad is named',
        ]);
    });
});

describe('PADREF-25: which entries share a pad', () => {
    it('merges the entries under the section pad onto one pad (three Banjo-style entries)', () => {
        const three = ['walk', 'swim', 'fly'].map(id => entry(id, [row(id, { buttons: ['A'] })]));
        const sets = padSets(section('n64', three));
        expect(sets).toHaveLength(1);
        expect(sets[0]).toMatchObject({ id: 'shared', pad: 'n64' });
        expect(sets[0]?.entries.map(e => e.id)).toEqual(['walk', 'swim', 'fly']);
        const joined = padUses('n64', sets[0]?.entries ?? [], shown);
        expect(joined.byButton.get('A')).toHaveLength(3);
    });

    it('keeps an entry with its own pad apart: a day and a night set, never merged', () => {
        const day = entry('day', [row('Boost', { buttons: ['A'] })], { pad: 'ps' });
        const night = entry('night', [row('Claw', { buttons: ['A'] })], { pad: 'ps' });
        const sets = padSets(section(undefined, [day, night]));
        expect(sets.map(s => [s.id, s.pad, s.entries.map(e => e.id)])).toEqual([
            ['day', 'ps', ['day']],
            ['night', 'ps', ['night']],
        ]);
    });

    it('adds the shared entries to each own-pad set', () => {
        const menu = entry('menu', [row('Pause', { buttons: ['start'] })]);
        const day = entry('day', [row('Boost', { buttons: ['Cross'] })], { pad: 'ps' });
        const night = entry('night', [row('Claw', { buttons: ['Cross'] })], { pad: 'xbox' });
        const sets = padSets(section('ps', [menu, day, night]));
        expect(sets.map(s => [s.id, s.pad, s.entries.map(e => e.id)])).toEqual([
            ['day', 'ps', ['day', 'menu']],
            ['night', 'xbox', ['night', 'menu']],
        ]);
    });

    it('has no set where no pad is named', () => {
        expect(padSets(section(undefined, [entry('a', [])]))).toEqual([]);
    });
});

describe('PADREF-26: the words on a line, and a label that only names a button', () => {
    const text = (label: string, extra: object = {}, buttons = ['A']) =>
        padUses('n64', [entry('e', [row(label, { buttons, ...extra })])], shown).uses[0]?.text;

    it('is the short, else the label, else the entry title', () => {
        expect(text('Jump', { short: 'Hop' })).toBe('Hop');
        expect(text('Jump')).toBe('Jump');
        expect(text('How')).toBe('T e');
        expect(text('A')).toBe('T e');
        expect(text('c right', {}, ['cright'])).toBe('c right');
        expect(text('A', { short: 'Hop' })).toBe('Hop');
    });

    it('names the title when the label is a button name, by its id or its name', () => {
        expect(text('Z', {}, ['Z'])).toBe('T e');
        expect(text('d-pad', {}, ['dpad'])).toBe('T e');
        expect(text('C', {}, ['C'])).toBe('T e');
        expect(text('Right C', {}, ['cright'])).toBe('T e');
    });

    it('the pack check refuses a row labelled only its button with no short', () => {
        expect(problems('n64', [row('A', { buttons: ['A'] })])).toEqual([
            'reference s/e row 1: label "A" only names its button: add a short',
        ]);
        expect(problems('n64', [row('d-pad', { buttons: ['dpad'] })])).toHaveLength(1);
        expect(problems('n64', [row('Z', { buttons: ['B'], with: ['Z'] })])).toHaveLength(1);
        expect(problems('n64', [row('A', { buttons: ['A'], short: 'Jump' })])).toEqual([]);
        expect(problems('n64', [row('Jump', { buttons: ['A'] })])).toEqual([]);
        expect(problems('n64', [row('How', { buttons: ['A'] })])).toEqual([]);
    });
});

describe('PADREF-27: a group id in buttons is all its buttons', () => {
    it('joins a C row to all four C buttons and passes the pack check', () => {
        const e = entry('look', [row('Look', { buttons: ['C'] })]);
        const { uses, byButton } = padUses('n64', [e], shown);
        expect(uses[0]?.buttons).toEqual(['cup', 'cleft', 'cright', 'cdown']);
        for (const b of ['cup', 'cleft', 'cright', 'cdown']) expect(byButton.get(b)).toEqual(uses);
        expect(problems('n64', [row('Look', { buttons: ['C'] })])).toEqual([]);
        expect(problems('ps', [row('Look', { buttons: ['C'] })])).toEqual([
            'reference s/e row 1: pad ps has no button "C"',
        ]);
    });
});
