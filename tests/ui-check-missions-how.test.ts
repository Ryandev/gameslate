import { describe, expect, it } from 'vitest';
import { howProblems } from '../tools/missions-how-problems.mjs';

const closed = { directions: 0, showHow: 1, unseen: 4 };
const opened = { directions: 1, showHow: 0, unseen: 3 };

describe('howProblems', () => {
    it('SPOILERS-77, SPOILERS-79: a card closed then opened as the app draws it is fine', () => {
        expect(howProblems({ closed, opened })).toEqual([]);
    });

    it('SPOILERS-77: directions drawn before Show how are reported', () => {
        const problems = howProblems({ closed: { ...closed, directions: 1 }, opened });
        expect(problems.join()).toContain('before Show how is tapped');
    });

    it('SPOILERS-77: a card with no Show how button is reported', () => {
        expect(howProblems({ closed: { ...closed, showHow: 0 }, opened })).toHaveLength(1);
    });

    it('SPOILERS-79: the Next step own picture not a "?" before the tap is reported', () => {
        expect(howProblems({ closed: { ...closed, unseen: 3 }, opened }).join()).toContain(
            'one more',
        );
    });

    it('SPOILERS-77, SPOILERS-78: a tap that opens nothing, or leaves the button, is reported', () => {
        expect(howProblems({ closed, opened: { ...opened, directions: 0 } })).toHaveLength(1);
        expect(howProblems({ closed, opened: { ...opened, showHow: 1 } })).toHaveLength(1);
    });

    it('SPOILERS-56: other than three "?" after the tap is reported', () => {
        const problems = howProblems({
            closed: { ...closed, unseen: 5 },
            opened: { ...opened, unseen: 4 },
        });
        expect(problems.join()).toContain('wanted 3');
    });
});
