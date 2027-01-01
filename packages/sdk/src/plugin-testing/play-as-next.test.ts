import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue-schema.js';
import type { Condition } from '../condition.js';
import { playAsNext } from './play-as-next.js';

const SDK = path.resolve(import.meta.dirname, '../..');
const base: Catalogue = {
    items: [{ id: 'lantern', label: 'Old Lantern', revealWhen: { flag: 'cave_seen' } }],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [
        {
            id: 'people',
            title: 'People',
            entries: [{ id: 'warden', title: 'Orrin, the warden', revealWhen: { flag: 'met' } }],
        },
    ],
    chips: [],
    pinRules: [],
};
const play = (title: string, done: Condition) =>
    playAsNext({
        ...base,
        walkthrough: {
            chapters: [
                {
                    id: 'c',
                    title: 'The cave',
                    steps: [
                        { id: 'enter', title: 'Go in', text: 'Go in.', done: { flag: 'in' } },
                        { id: 'then', title, text: 'Do it.', done },
                    ],
                },
            ],
        },
    });

describe('playAsNext', () => {
    it.each<[string, Condition, string[]]>([
        ['Find Orrin', { flag: 'met' }, ['then: "Find Orrin" names reference warden']],
        ['Find the cell', { flag: 'met' }, []],
        ['Take the Old Lantern', { has: 'lantern' }, []],
        [
            'Light the Old Lantern',
            { flag: 'lit' },
            ['then: "Light the Old Lantern" names item lantern'],
        ],
    ])('TEMPLATE-15: %s', (title, done, told) => {
        expect(play(title, done)).toEqual({ seen: ['enter', 'then'], told });
    });

    it('TEMPLATE-15: refuses a step nothing can finish', () => {
        expect(() => play('Wait', { all: [{ flag: 'x' }, { not: { flag: 'x' } }] })).toThrow(
            /then stays next/,
        );
    });
});

describe('MISSIONS-72: a walkthrough of several stories', () => {
    const step = (id: string, title: string, variant?: string) => ({
        id,
        title,
        text: 'Do it.',
        done: { flag: id },
        ...(variant ? { when: { variant } } : {}),
    });
    const stories: Catalogue = {
        ...base,
        walkthrough: {
            chapters: [
                {
                    id: 'c',
                    title: 'The cave',
                    steps: [
                        step('a', 'Go in', 'first'),
                        step('b', 'Find Orrin', 'second'),
                        step('d', 'Go out', 'second'),
                    ],
                },
            ],
        },
    };

    it('plays the story it is given, and no other', () => {
        expect(playAsNext(stories, { variant: 'first' })).toEqual({ seen: ['a'], told: [] });
        expect(playAsNext(stories, { variant: 'second' })).toEqual({
            seen: ['b', 'd'],
            told: ['b: "Find Orrin" names reference warden'],
        });
    });

    it('ends at a last step that is over only once its story is left', () => {
        const never = { not: { variant: 'first' } };
        const ending: Catalogue = {
            ...base,
            walkthrough: {
                chapters: [
                    {
                        id: 'c',
                        title: 'The cave',
                        steps: [
                            step('a', 'Go in', 'first'),
                            { ...step('z', 'See it through', 'first'), done: never },
                        ],
                    },
                ],
            },
        };
        expect(playAsNext(ending, { variant: 'first' }).seen).toEqual(['a', 'z']);
    });

    it('throws when every step waits for a story and none is given', () => {
        expect(() => playAsNext(stories)).toThrow(/give the story to play/);
        const third = { id: 'third', label: 'Third' };
        const declared = {
            ...stories,
            variants: [third, { id: 'first', label: 'First' }, { id: 'second', label: 'Second' }],
        };
        expect(() => playAsNext(declared, { variant: 'third' })).toThrow(/no step .* is there/);
    });

    const [cave] = stories.walkthrough?.chapters ?? [];
    const shared: Catalogue = {
        ...stories,
        variants: [
            { id: 'first', label: 'First' },
            { id: 'second', label: 'Second' },
        ],
        conditions: { theSecond: { variant: 'second' } },
        walkthrough: {
            chapters: cave ? [{ ...cave, steps: [step('s', 'Look'), ...cave.steps] }] : [],
        },
    };

    it('throws when some steps wait for a story and none is given, though others were played', () => {
        expect(() => playAsNext(shared)).toThrow(/chapter c has a step that waits for a story/);
        expect(playAsNext(shared, { variant: 'first' }).seen).toEqual(['s', 'a']);
    });

    it('refuses a story of a variant the catalogue doesn’t declare', () => {
        expect(() => playAsNext(shared, { variant: 'frist' })).toThrow(/frist is no variant/);
        const nested = { all: [{ variant: 'first' }, { not: { variant: 'secnod' } }] };
        expect(() => playAsNext(shared, nested)).toThrow(/secnod is no variant/);
    });

    it('with none declared, refuses a variant that no when of the walkthrough names', () => {
        const { variants: _none, ...undeclared } = shared;
        expect(() => playAsNext(undeclared, { variant: 'frist' })).toThrow(/frist is no variant/);
        expect(playAsNext(undeclared, { variant: 'second' }).seen).toEqual(['s', 'b', 'd']);
        const byChapter: Catalogue = {
            ...undeclared,
            walkthrough: {
                chapters: [
                    {
                        id: 'z',
                        title: 'Z',
                        when: { not: { variant: 'third' } },
                        steps: [step('s', 'Look')],
                    },
                ],
            },
        };
        expect(() => playAsNext(byChapter, { variant: 'third' })).toThrow(/no step .* is there/);
    });

    it('takes a story by its name in the catalogue, and refuses a name it hasn’t', () => {
        expect(playAsNext(shared, { ref: 'theSecond' }).seen).toEqual(['s', 'b', 'd']);
        expect(() => playAsNext(shared, { ref: 'theThird' })).toThrow(
            /unknown condition "theThird"/,
        );
    });
});

describe('where playAsNext is offered', () => {
    it('TEMPLATE-15: is an export of its own, and not of the main or plugin entries', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(SDK, 'package.json'), 'utf8'));
        expect(pkg.exports['./testing']).toBe('./src/plugin-testing/index.ts');
        expect(pkg.publishConfig.exports['./testing'].default).toBe(
            './lib/plugin-testing/index.js',
        );
        for (const entry of ['src/index.ts', 'src/plugin/index.ts'])
            expect(fs.readFileSync(path.join(SDK, entry), 'utf8')).not.toMatch(/plugin-testing/);
    });

    it('TEMPLATE-15: the template test imports it and carries no copy of the walk', () => {
        const text = fs.readFileSync(path.join(SDK, 'template/plugin/next-step.test.ts'), 'utf8');
        expect(text).toContain("from '@mabelguide/sdk/testing'");
        expect(text).not.toMatch(/function (newGame|make|gatedNames|playAsNext)\b/);
    });
});
