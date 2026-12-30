import { describe, expect, it } from 'vitest';
import type { JobStatus } from '@mabelguide/sdk';
import {
    buildFailureWhy,
    failureAfterWhy,
    failureLines,
    failuresBeyondWhy,
} from './buildFailure.js';

const job = (over: Partial<JobStatus> = {}): JobStatus => ({
    id: 1,
    gameId: 'g',
    folder: 'f',
    state: 'failed',
    total: 391,
    done: 391,
    built: 214,
    upToDate: 0,
    failed: 177,
    notes: [],
    failures: [],
    ...over,
});
const part = (label: string, error: string) => ({ label, error });

describe('SETTINGS-677: failed parts told by reason, each once', () => {
    it('one reason on several parts is one line with how many it stopped', () => {
        const failures = [
            part('a', 'no space left.'),
            part('b', 'no space left'),
            part('c', 'no space left.'),
        ];
        const j = job({ failed: 3, failures });
        expect(failureLines(j)).toEqual(['no space left (stopped 3 parts)']);
        expect(buildFailureWhy(j)).toBe('no space left (stopped 3 parts)');
        expect(failuresBeyondWhy(j)).toEqual([]);
    });
    it('a reason that stopped one part keeps the part’s name; the why is not listed again', () => {
        const failures = [part('a', 'x'), part('b', 'y'), part('c', 'y')];
        const j = job({ failed: 3, failures });
        expect(failureLines(j)).toEqual(['a: x', 'y (stopped 2 parts)']);
        expect(failuresBeyondWhy(j)).toEqual(['y (stopped 2 parts)']);
    });
    it('parts the PC did not list are one phrase of their own, tied to no reason', () => {
        const failures = [part('a', 'x'), part('b', 'y'), part('c', 'y')];
        expect(failureLines(job({ failed: 10, failures }))).toEqual([
            'a: x',
            'y (stopped 2 parts)',
            'and 7 more parts it did not list',
        ]);
        expect(failureLines(job({ failed: 5, failures: [part('a', 'x')] }))).toEqual([
            'a: x',
            'and 4 more parts it did not list',
        ]);
        expect(failureLines(job({ failed: 2, failures: [part('a', 'x')] }))).toEqual([
            'a: x',
            'and 1 more part it did not list',
        ]);
    });
    it('two reasons of ten parts each, 157 unlisted: neither reason takes the unlisted ones', () => {
        const failures = [
            ...Array.from({ length: 10 }, (_, i) => part(`a${i}`, 'A')),
            ...Array.from({ length: 10 }, (_, i) => part(`b${i}`, 'B')),
        ];
        expect(failureLines(job({ failed: 177, failures }))).toEqual([
            'A (stopped 10 parts)',
            'B (stopped 10 parts)',
            'and 157 more parts it did not list',
        ]);
    });
    it('with no part listed there is no unlisted phrase: the why is the count', () => {
        const j = job({ failed: 5, total: 9, failures: [] });
        expect(failureLines(j)).toEqual([]);
        expect(buildFailureWhy(j)).toBe('5 of 9 parts failed');
    });
    it('a reason with nothing in it is told in plain words, never an empty bracket', () => {
        const one = job({ failed: 1, failures: [part('a', '')] });
        expect(failureLines(one)).toEqual(['a could not be built']);
        const dots = job({
            failed: 3,
            failures: [part('a', '...'), part('b', ' '), part('c', '')],
        });
        expect(failureLines(dots)).toEqual(['3 parts could not be built']);
        expect(buildFailureWhy(dots)).toBe('3 parts could not be built');
    });
    it('a build error that is blank once stripped falls back to the failed parts, then the count', () => {
        for (const error of ['...', '  ', '. .']) {
            const parts = job({ error, failed: 1, failures: [part('a', 'x')] });
            expect(buildFailureWhy(parts)).toBe('a: x');
            expect(failuresBeyondWhy(parts)).toEqual([]);
            expect(buildFailureWhy(job({ error, failed: 4, total: 9, failures: [] }))).toBe(
                '4 of 9 parts failed',
            );
        }
    });
    it('a build with a reason of its own lists every part’s reason beyond it', () => {
        const j = job({ error: 'stopped early', failed: 1, failures: [part('a', 'x')] });
        expect(failuresBeyondWhy(j)).toEqual(['a: x']);
    });
});

describe('SETTINGS-678: the failure line ends in exactly one full stop', () => {
    const line = (j: JobStatus) => `${buildFailureWhy(j)}${failureAfterWhy(j)}`;
    it.each([
        ['the disc was unreadable.', 'the disc was unreadable.'],
        ['the disc was unreadable..', 'the disc was unreadable.'],
        ['the disc was unreadable...  ', 'the disc was unreadable.'],
        ['the disc was unreadable', 'the disc was unreadable.'],
        ['could not read the disc?', 'could not read the disc?'],
        ['could not read the disc!', 'could not read the disc!'],
        ['could not read the disc…', 'could not read the disc…'],
    ])('a reason %j', (error, want) => {
        expect(line(job({ error }))).toBe(want);
    });
    it('a part’s reason that ends in a full stop adds no second one', () => {
        const j = job({ failed: 1, failures: [part('a', 'close it and try again.')] });
        expect(line(j)).toBe('a: close it and try again.');
    });
    it('a grouped reason ending in a question mark still gets its stop after the bracket', () => {
        const j = job({ failed: 2, failures: [part('a', 'why?'), part('b', 'why?')] });
        expect(line(j)).toBe('why? (stopped 2 parts).');
    });
    it('the earlier-build sentence follows without a doubled stop', () => {
        const q = job({ error: 'gone?', earlierMaps: true, built: 0 });
        expect(line(q)).toBe('gone? The maps shown are from the earlier build.');
        const plain = job({ error: 'gone', earlierMaps: true, built: 0 });
        expect(line(plain)).toBe('gone. The maps shown are from the earlier build.');
    });
});
