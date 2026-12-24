import { describe, expect, it } from 'vitest';
import { turnOf } from '../tools/pr-turns.mjs';

const HEAD = 'a1b2c3d'.padEnd(40, '0');
const ASK = 'For the lead session: this reads game memory. Your line please.';
const SELF = 'Review (lead session) of a1b2c3d: ready\nSelf-review: correctness lens';
const READY = 'Review (lead session) of a1b2c3d: ready\n\nRead in full.';
const FINDINGS = 'Review (lead session) of a1b2c3d: changes needed (2 findings)\n\n1. ...';

const turn = (bodies: string[], over: { headRefOid?: string; headRefName?: string } = {}) =>
    turnOf({
        headRefOid: HEAD,
        headRefName: 'fix/something',
        mergeStateStatus: 'CLEAN',
        comments: bodies.map(body => ({ body })),
        ...over,
    }).turn;

describe('whose turn a PR is', () => {
    it.each([
        ['asked', [ASK], 'lead'],
        ['asked, then only the author’s self-review', [ASK, SELF], 'lead'],
        ['asked, then answered in free text (#453)', [ASK, 'Read it, yours to merge.'], 'lead'],
        ['asked, then the lead’s ready line', [ASK, SELF, READY], 'author'],
        ['asked, then the lead’s findings', [ASK, FINDINGS], 'author'],
        ['asked again after the lead’s line', [ASK, READY, ASK], 'lead'],
        ['never asked, self-reviewed', [SELF], 'author'],
        ['no comments', [], 'author'],
    ])('%s', (_, bodies, expected) => {
        expect(turn(bodies)).toBe(expected);
    });

    it('is the lead’s once the author has pushed past its findings', () => {
        expect(turn([ASK, FINDINGS], { headRefOid: 'f'.repeat(40) })).toBe('lead');
    });

    it('is the lead’s for a PR the lead raised', () => {
        expect(turn([], { headRefName: 'lead-pins-b33' })).toBe('lead');
    });

    it('reads a line past Windows line ends', () => {
        expect(turn([ASK, SELF.replaceAll('\n', '\r\n')])).toBe('lead');
    });
});
