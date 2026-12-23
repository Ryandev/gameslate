import { describe, expect, it } from 'vitest';
import { newLiveSession } from './live-session.js';
import { setUnsupported } from './live-unsupported.js';

describe('the line saying a running game cannot be read', () => {
    it('SETTINGS-119: it is set, said only when it changes, and taken back only while it is still the one shown', () => {
        const live = newLiveSession();
        expect(setUnsupported(live, 'Not read: you chose Never for A with B.')).toBe(true);
        expect(setUnsupported(live, 'Not read: you chose Never for A with B.')).toBe(false);
        expect(setUnsupported(live, null, 'another line')).toBe(false);
        expect(live.unsupportedBuild).toBe('Not read: you chose Never for A with B.');
        expect(setUnsupported(live, null, 'Not read: you chose Never for A with B.')).toBe(true);
        expect(live.unsupportedBuild).toBeNull();
        expect(setUnsupported(live, null)).toBe(false);
    });
});
