import { describe, expect, it } from 'vitest';
import { ReferenceSectionSchema } from './guide-schema.js';

const filters = [
    {
        id: 'kind',
        label: 'Kind',
        choices: [
            { id: 'boss', label: 'Bosses' },
            { id: 'common', label: 'Common' },
        ],
    },
];
const section = (extra: Record<string, unknown>, entries: unknown[]) => ({
    id: 's',
    title: 'S',
    entries,
    ...extra,
});

describe('ReferenceSectionSchema: the section filters (QUEST-60, QUEST-61)', () => {
    it('QUEST-60: takes filters on a section and the choices on its entries', () => {
        const r = ReferenceSectionSchema.safeParse(
            section({ filters }, [{ id: 'a', title: 'A', filters: { kind: ['boss'] } }]),
        );
        expect(r.success).toBe(true);
        expect(r.data?.entries[0]?.filters).toEqual({ kind: ['boss'] });
    });
    it('QUEST-60: a section without filters reads as before', () => {
        const r = ReferenceSectionSchema.safeParse(section({}, [{ id: 'a', title: 'A' }]));
        expect(r.success).toBe(true);
    });
    it.each([
        ['a filter the section does not declare', { filters }, { other: ['x'] }, 'unknown filter'],
        ['a choice the filter lacks', { filters }, { kind: ['nope'] }, 'no choice "nope"'],
        ['filters when the section declares none', {}, { kind: ['boss'] }, 'unknown filter'],
    ])('QUEST-61: refuses %s, naming the entry', (_c, extra, picks, text) => {
        const r = ReferenceSectionSchema.safeParse(
            section(extra, [{ id: 'a', title: 'A', filters: picks }]),
        );
        expect(r.success).toBe(false);
        expect(r.error?.issues[0]?.message).toContain('entry a');
        expect(r.error?.issues[0]?.message).toContain(text);
    });
    it('QUEST-61: refuses a repeated filter id and a start-here with no place', () => {
        const dup = ReferenceSectionSchema.safeParse(
            section({ filters: [...filters, ...filters] }, [{ id: 'a', title: 'A' }]),
        );
        expect(dup.error?.issues[0]?.message).toContain('duplicate actor filter id "kind"');
        const here = ReferenceSectionSchema.safeParse(
            section({ filters: [{ ...filters[0], startsOnHere: true }] }, [
                { id: 'a', title: 'A' },
            ]),
        );
        expect(here.error?.issues[0]?.message).toContain('starts on here');
    });
    it('QUEST-61: refuses filters on a slot section', () => {
        const r = ReferenceSectionSchema.safeParse(
            section({ filters, slots: { columns: 3 } }, [{ id: 'a', title: 'A', item: 'a' }]),
        );
        expect(r.success).toBe(false);
        expect(r.error?.issues[0]?.message).toContain('slot section');
    });
});
