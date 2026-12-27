import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { consentState } from '../testing/consent.js';
import { renderHook } from '../testing/renderHook.js';
import { useLinkStatus } from './useLinkStatus.js';

const reading = consentState({
    reading: [{ game: { id: 'g', name: 'The Game' }, plugin: { id: 'p', name: 'P' } }],
});

describe('FIRSTRUN-22: the waiting line and the lines that say a game cannot be read', () => {
    function live() {
        const h = renderHook(useLinkStatus);
        act(() => {
            h.result.current.setters.setConnStatus('live');
            h.result.current.setters.setConsent(reading);
        });
        return h;
    }

    it('FIRSTRUN-22: a game being waited for is in the state the page draws', () => {
        expect(live().result.current.status.consent?.reading).toHaveLength(1);
    });

    it('FIRSTRUN-22: not while a game the PC cannot read is running', () => {
        const h = live();
        act(() => h.result.current.setters.setUnsupportedGame('Some Game'));
        expect(h.result.current.status.consent?.reading).toEqual([]);
    });

    it('FIRSTRUN-22: not while its reading has stopped', () => {
        const h = live();
        act(() =>
            h.result.current.setters.setReadingStopped({
                gameId: 'g',
                plugin: 'P',
                game: 'The Game',
                problemId: null,
            }),
        );
        expect(h.result.current.status.consent?.reading).toEqual([]);
    });
});
