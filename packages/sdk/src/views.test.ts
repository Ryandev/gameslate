import { describe, expect, it } from 'vitest';
import { STATE_LIMITS } from './state/state-limits.js';
import { PackViewsSchema, StatusStripViewSchema, TimelineViewSchema } from './views.js';

describe('StatusStripViewSchema', () => {
    it.each([
        ['detail alone', { label: 'E1M1', detail: 'Kills 3/24' }, true],
        [
            'detail and its shorthand',
            { label: 'E1M1', detail: 'Kills 3/24', detailShort: 'K 3/24' },
            true,
        ],
        ['neither', { label: 'E1M1' }, true],
        /* review fix: a shorthand of nothing would show on a phone and vanish on a tablet */
        ['a shorthand without detail', { label: 'E1M1', detailShort: 'K 3/24' }, false],
    ])('%s: accepted %s', (_name, strip, ok) => {
        expect(StatusStripViewSchema.safeParse(strip).success).toBe(ok);
    });

    it('refuses the views a pack sends when its strip has a shorthand without detail', () => {
        const views = {
            facts: [],
            statusStrip: { label: 'E1M1', detailShort: 'K' },
            timelines: [],
        };
        expect(PackViewsSchema.safeParse(views).success).toBe(false);
    });
});

describe('TimelineViewSchema', () => {
    /* review fix: detailShort landed on timeline entries too, where nothing renders it */
    it('has no shorthand on its entries', () => {
        const entry = { id: 'a', title: 'A', when: 'Day 1', detailShort: 'x', status: 'now' };
        const parsed = TimelineViewSchema.parse({ id: 't', title: 'T', entries: [entry] });
        expect(parsed.entries[0]).not.toHaveProperty('detailShort');
    });
});

describe("MISSIONS-22: a timeline entry's Where, Needs and Reward", () => {
    const entry = { id: 'a', title: 'A', when: 'Day 1', status: 'now' };
    const timeline = (e: object) => ({ id: 't', title: 'T', entries: [{ ...entry, ...e }] });

    it('keeps the facts a pack gives, a sentence or tiers, and an entry without them', () => {
        const facts = { where: 'The inn', needsText: 'A mask', reward: 'A heart piece' };
        expect(TimelineViewSchema.parse(timeline(facts)).entries[0]).toMatchObject(facts);
        const tiers = [
            { count: 1, text: 'A' },
            { count: 2, text: 'B' },
        ];
        expect(TimelineViewSchema.parse(timeline({ reward: tiers })).entries[0]?.reward).toEqual(
            tiers,
        );
        expect(TimelineViewSchema.parse(timeline({})).entries[0]).not.toHaveProperty('reward');
    });

    it.each([
        ['a blank where', { where: ' ' }, /where is blank/],
        ['a blank needs text', { needsText: '' }, /needsText is blank/],
        ['a blank reward', { reward: '  ' }, /reward is blank/],
        ['a blank tier', { reward: [{ count: 1, text: ' ' }] }, /reward at 1 is blank/],
        [
            'tiers that fall',
            {
                reward: [
                    { count: 2, text: 'B' },
                    { count: 1, text: 'A' },
                ],
            },
            /don't rise/,
        ],
        [
            'a count given twice',
            {
                reward: [
                    { count: 1, text: 'A' },
                    { count: 1, text: 'B' },
                ],
            },
            /given twice/,
        ],
        ['no tiers', { reward: [] }, /./],
    ])('refuses %s', (_name, facts, message) => {
        const parsed = TimelineViewSchema.safeParse(timeline(facts));
        expect(parsed.success).toBe(false);
        expect(parsed.error?.issues.map(i => i.message).join('\n')).toMatch(message);
    });

    it('refuses a reward over the text limit or with too many tiers', () => {
        const long = 'r'.repeat(STATE_LIMITS.textChars + 1);
        expect(TimelineViewSchema.safeParse(timeline({ reward: long })).success).toBe(false);
        expect(
            TimelineViewSchema.safeParse(timeline({ reward: [{ count: 1, text: long }] })).success,
        ).toBe(false);
        const many = Array.from({ length: STATE_LIMITS.rewardTiers + 1 }, (_, i) => ({
            count: i + 1,
            text: 'x',
        }));
        expect(TimelineViewSchema.safeParse(timeline({ reward: many })).success).toBe(false);
        expect(TimelineViewSchema.safeParse(timeline({ reward: many.slice(1) })).success).toBe(
            true,
        );
    });
});

describe('MISSIONS-33: a timeline names its tab', () => {
    const entry = { id: 'a', title: 'A', when: 'Done', status: 'done' };
    const parse = (group: unknown) =>
        TimelineViewSchema.safeParse({ id: 't', title: 'T', group, entries: [entry] });

    /* the schema strips what it doesn't know, so the group must come out the other side */
    it('keeps main, side and none', () => {
        const group = (g: unknown) => {
            const parsed = parse(g);
            return parsed.success ? { kept: parsed.data.group } : null;
        };
        expect(group('main')).toEqual({ kept: 'main' });
        expect(group('side')).toEqual({ kept: 'side' });
        expect(group(undefined)).toEqual({ kept: undefined });
    });

    it('refuses another tab', () => {
        expect(parse('both').success).toBe(false);
    });
});

describe('MISSIONS-31: a timeline entry finished with more to get', () => {
    it('accepts the status partial', () => {
        const entry = { id: 'a', title: 'A', when: 'Done', status: 'partial' };
        const parsed = TimelineViewSchema.safeParse({ id: 't', title: 'T', entries: [entry] });
        expect(parsed.success).toBe(true);
    });
});

describe("MISSIONS-51: a timeline entry's shows", () => {
    const entry = { id: 'a', title: 'A', when: '1:02', status: 'done' };
    const parse = (shows: unknown) =>
        TimelineViewSchema.safeParse({ id: 't', title: 'T', entries: [{ ...entry, shows }] });

    it('MISSIONS-51: takes one or two of an actor, an item or an icon, as a step does', () => {
        expect(parse([{ actor: 'dracula' }]).success).toBe(true);
        expect(parse([{ item: 'sword' }, { icon: 'maria' }]).success).toBe(true);
        expect(
            TimelineViewSchema.safeParse({ id: 't', title: 'T', entries: [entry] }).success,
        ).toBe(true);
    });

    it.each([
        ['an empty list', []],
        ['three', [{ actor: 'a' }, { actor: 'b' }, { actor: 'c' }]],
        ['two kinds in one entry', [{ actor: 'a', item: 'b' }]],
        ['a key it does not know', [{ pin: 'a' }]],
    ])('MISSIONS-51: refuses %s', (_why, shows) => {
        expect(parse(shows).success).toBe(false);
    });
});
