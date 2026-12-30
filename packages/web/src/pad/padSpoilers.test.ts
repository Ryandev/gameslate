import { ReferenceRowSchema, spoilerKey, type ReferenceRow } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { padNeedName, rowRevealed } from './padSpoilers.js';

/* PADREF-43, PADREF-47: the page's own spoiler path, applied to a use's items and its reveal. */

const LABELS: Record<string, string> = { 'rel-wolf': 'Soul of Wolf' };
const label = (id: string) => LABELS[id] ?? id;
const has = state({ inventory: ['rel-wolf'] });
const lacks = state({ inventory: [] });

describe('PADREF-47: an item need is named as the spoiler level allows', () => {
    it('names a found item at every level', () => {
        for (const level of ['found', 'left', 'all'] as const)
            expect(padNeedName(scopeAt(level, { state: has }), label, has, {})('rel-wolf')).toBe(
                'Soul of Wolf',
            );
    });

    it('keeps an item not found back as null at the two lower levels, names it at all', () => {
        const at = (level: 'found' | 'left' | 'all') =>
            padNeedName(scopeAt(level, { state: lacks }), label, lacks, {})('rel-wolf');
        expect(at('found')).toBeNull();
        expect(at('left')).toBeNull();
        expect(at('all')).toBe('Soul of Wolf');
    });

    it('names it once the player pressed Reveal on it', () => {
        const scope = scopeAt('found', { state: lacks, reveals: [spoilerKey.item('rel-wolf')] });
        expect(padNeedName(scope, label, lacks, {})('rel-wolf')).toBe('Soul of Wolf');
    });

    it('never gives an id: an item the catalogue has no name for is null even at all', () => {
        expect(
            padNeedName(scopeAt('all', { state: has }), label, has, {})('rel-unknown'),
        ).toBeNull();
    });
});

describe('PADREF-43: a row reveal holds the row back unless it is met', () => {
    const rowOf = (extra: object): ReferenceRow =>
        ReferenceRowSchema.parse({ label: 'x', detail: 'y', buttons: ['A'], ...extra });
    const reveal = { has: 'rel-wolf' };

    it('shows a row with no reveal, and one whose reveal is met', () => {
        expect(rowRevealed(rowOf({}), null, {})).toBe(true);
        expect(rowRevealed(rowOf({ revealWhen: reveal }), has, {})).toBe(true);
    });

    it('holds back a reveal that is unmet, unknown or unread', () => {
        const row = rowOf({ revealWhen: reveal });
        expect(rowRevealed(row, lacks, {})).toBe(false);
        expect(rowRevealed(row, state({ inventory: undefined }), {})).toBe(false);
        expect(rowRevealed(row, null, {})).toBe(false);
    });
});
