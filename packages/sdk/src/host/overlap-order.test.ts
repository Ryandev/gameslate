import { describe, expect, it } from 'vitest';
import {
    cutWords,
    findOrderRetellings,
    formatOrderRetelling,
    sourcesWithFewSentences,
} from './overlap-order.js';

/* Made-up pairs only: no text from a real guide. */
const sources = new Map([
    [
        'site-a.txt',
        'Garrick the troll guards the bridge. First he swings his club overhead, then he stomps the planks, and finally he roars loudly before charging forward.',
    ],
]);

const RETELLING =
    'Initially the troll swings his cudgel overhead, afterwards he stamps the planks, lastly he roars loudly then charges forward.';

describe('findOrderRetellings', () => {
    it('OVERLAP-13: lists a retelling with synonyms swapped but the points in the same order', () => {
        const found = findOrderRetellings(RETELLING, sources);
        expect(found).toHaveLength(1);
        expect(found[0]?.line).toBe(1);
        expect(found[0]?.source).toBe('site-a.txt');
        expect(found[0]?.share).toBeGreaterThanOrEqual(0.6);
    });

    it('OVERLAP-14: does not list the same points in another order', () => {
        const found = findOrderRetellings(
            'He roars loudly then charges forward after he stomps the planks, once his club swings overhead first.',
            sources,
        );
        expect(found).toEqual([]);
    });

    it('OVERLAP-14: does not compare a short passage with a long source passage', () => {
        const long = new Map([
            [
                'long.txt',
                'The troll swings his club overhead then stomps the planks and roars loudly before charging forward while the bridge shakes and the water below churns and the sky darkens above the hills.',
            ],
        ]);
        expect(
            findOrderRetellings('Troll swings club overhead stomps planks roars.', long),
        ).toEqual([]);
    });

    it('OVERLAP-13: reads a code file by its strings, with their line', () => {
        const code = `const a = 1;\nconst tip = '${RETELLING}';\n`;
        expect(findOrderRetellings(code, sources, true).map(f => f.line)).toEqual([2]);
    });

    it('OVERLAP-15: prints file:line, share, and both passages cut to eight words', () => {
        const [c] = findOrderRetellings(RETELLING, sources);
        expect(c).toBeDefined();
        if (c === undefined) return;
        const lines = formatOrderRetelling('guide.md', c).split('\n');
        expect(lines[0]).toMatch(
            /^guide\.md:1: \d+% in order \(\d+ of \d+\): "Initially the troll swings his cudgel overhead, afterwards …"$/,
        );
        expect(lines[1]).toMatch(/^ {4}follows site-a\.txt:\d+: "/);
        expect(cutWords('a b c d e f g h i j', 8)).toBe('a b c d e f g h …');
        expect(cutWords('a b c', 8)).toBe('a b c');
    });
});

describe('sourcesWithFewSentences', () => {
    it('OVERLAP-16: names a source with 60+ words per sentence', () => {
        const mixed = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ') + '.';
        const fine = 'Short one here. Another short one there. And a third one too.';
        const both = new Map([
            ['scan.txt', mixed],
            ['ok.txt', fine],
        ]);
        expect(sourcesWithFewSentences(both)).toEqual(['scan.txt']);
    });

    it('OVERLAP-16: a short source is not named', () => {
        expect(sourcesWithFewSentences(new Map([['tiny.txt', 'a b c d']]))).toEqual([]);
    });
});
