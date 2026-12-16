import { describe, expect, it } from 'vitest';
import type { EntryFacts } from './facts.js';
import { entryFactProblems } from './facts.js';

const tiers = (...t: [number, string][]) => t.map(([count, text]) => ({ count, text }));

describe('ITEMS-35: entryFactProblems', () => {
    it.each<[string, EntryFacts, string[]]>([
        [
            'facts with words and tiers rising',
            {
                where: 'Out at night.',
                needsText: 'A weapon.',
                reward: tiers([10, 'A bigger wallet'], [20, 'Stone of Agony']),
            },
            [],
        ],
        ['no facts at all', {}, []],
        ['a sentence reward', { reward: 'A bigger quiver' }, []],
        ['a blank where', { where: '  ' }, ['at: where is blank']],
        ['blank needs text', { needsText: '\t' }, ['at: needsText is blank']],
        ['a blank sentence reward', { reward: ' ' }, ['at: reward is blank']],
        ['a tier with no words', { reward: tiers([10, ' ']) }, ['at: reward at 10 is blank']],
        [
            'a count given twice',
            { reward: tiers([10, 'A'], [10, 'B']) },
            ['at: reward count 10 is given twice'],
        ],
        [
            'counts falling',
            { reward: tiers([10, 'A'], [30, 'B'], [20, 'C']) },
            ["at: reward counts don't rise (20 after 30)"],
        ],
    ])('%s', (_name, facts, problems) => {
        expect(entryFactProblems('at', facts)).toEqual(problems);
    });
});
