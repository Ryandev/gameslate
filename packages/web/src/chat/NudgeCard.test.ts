import { describe, expect, it } from 'vitest';
import type { ReplyAction } from '../ai/llm.js';
import { nudgeSuggestions, waypointChipLabel, waypointDistance } from './NudgeCard.js';

const wp: ReplyAction = {
    kind: 'waypoint',
    id: 'w',
    label: 'Go',
    targetName: 'Exit to Clock Town',
    landmarkId: 'l',
    world: [200, 0, 0],
    layerId: 'l0',
};
const more: ReplyAction = {
    kind: 'followup',
    id: 'm',
    label: 'More specific hint',
    prompt: 'more',
};
const ask: ReplyAction = { kind: 'followup', id: 'a', label: 'Where next?', prompt: 'next' };

describe('nudgeSuggestions', () => {
    it('a tier-1 nudge drops "More specific hint" (the card has its own button for that)', () => {
        const card = {
            title: '',
            text: '',
            loading: false,
            tier: 1 as const,
            actions: [wp, more, ask],
        };
        expect(nudgeSuggestions(card)).toEqual({ waypoints: [wp], followups: [ask] });
        expect(nudgeSuggestions({ ...card, tier: 2 }).followups).toEqual([more, ask]);
    });
});

describe('waypointChipLabel', () => {
    it.each([
        ['Exit to Clock Town', false, 'Exit: Clock Town'],
        ['Exit to Clock Town', true, 'Wayfinding: Clock Town'],
        ['Owl Statue', false, 'Owl Statue'],
    ])('%s (active %s) → %s', (name, active, label) => {
        expect(waypointChipLabel(name, active)).toBe(label);
    });
});

describe('waypointDistance', () => {
    const pos = { x: 0, y: 0, z: 0, headingDeg: 0 };
    it('metres along the ground, never 0m', () => {
        expect(waypointDistance([200, 50, 0], pos, 20)).toBe('10m');
        expect(waypointDistance([1, 0, 0], pos, 20)).toBe('1m');
    });
    it('nothing without a position or a world scale', () => {
        expect(waypointDistance([200, 0, 0], null, 20)).toBeNull();
        expect(waypointDistance([200, 0, 0], pos, undefined)).toBeNull();
    });
});
