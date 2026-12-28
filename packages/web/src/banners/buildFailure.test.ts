import { describe, expect, it } from 'vitest';
import type { JobStatus } from '@gameslate/sdk';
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

describe('SETTINGS-671: failed parts told by reason, each once', () => {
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
    it('parts the PC did not list are counted once, on the last line', () => {
        const failures = [part('a', 'x'), part('b', 'y'), part('c', 'y')];
        expect(failureLines(job({ failed: 10, failures }))).toEqual([
            'a: x',
            'y (stopped 2 parts, and 7 more)',
        ]);
        expect(failureLines(job({ failed: 5, failures: [part('a', 'x')] }))).toEqual([
            'a: x (and 4 more)',
        ]);
    });
    it('a build with a reason of its own lists every part’s reason beyond it', () => {
        const j = job({ error: 'stopped early', failed: 1, failures: [part('a', 'x')] });
        expect(failuresBeyondWhy(j)).toEqual(['a: x']);
    });
});

describe('SETTINGS-672: the failure line ends in exactly one full stop', () => {
    it.each(['the disc was unreadable.', 'the disc was unreadable..', 'the disc was unreadable'])(
        'a reason %j',
        error => {
            const why = buildFailureWhy(job({ error }));
            expect(`${why}${failureAfterWhy(job())}`).toBe('the disc was unreadable.');
        },
    );
    it('a part’s reason that ends in a full stop adds no second one', () => {
        const j = job({ failed: 1, failures: [part('a', 'close it and try again.')] });
        expect(`${buildFailureWhy(j)}${failureAfterWhy(j)}`).toBe('a: close it and try again.');
    });
});
