// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
    DisplayTurnSchema,
    loadJson,
    parseInitialUrlConfig,
    parseUrlHash,
    readSaved,
} from './appConfig.js';

describe('parseUrlHash', () => {
    it('is empty without a hash', () => {
        expect(parseUrlHash('')).toEqual({});
        expect(parseUrlHash('#')).toEqual({});
    });

    it('reads a hex token', () => {
        expect(parseUrlHash('#token=abc123')).toEqual({ token: 'abc123' });
    });

    it('ignores a non-hex token', () => {
        expect(parseUrlHash('#token=not-hex')).toEqual({});
    });

    /* every screen shows every page: an older link's setup is only stripped from the address */
    it.each(['#panels=map', '#role=map-kiosk', '#token=abc123&panels=chat'])(
        'marks the older screen setup in %s as stale',
        hash => {
            expect(parseUrlHash(hash).staleSetup).toBe(true);
        },
    );

    it("SHELL-01: strips an older link's #panels= from the address, and keeps no choice of pages", () => {
        localStorage.setItem('gameslate.panels', '{"map":false}');
        history.replaceState(null, '', '/?x=1#panels=map');
        expect(parseInitialUrlConfig()).toEqual({});
        expect(window.location.hash).toBe('');
        expect(window.location.search).toBe('?x=1');
        expect(localStorage.getItem('gameslate.panels')).toBeNull();
    });
});

describe('saved values', () => {
    const store = new Map<string, string>();
    afterEach(() => {
        store.clear();
        vi.unstubAllGlobals();
    });
    const stubStorage = () =>
        vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null });
    const Schema = z.record(z.string(), z.boolean());

    it('reads a value that matches its schema', () => {
        stubStorage();
        store.set('k', '{"a":true}');
        expect(loadJson('k', Schema, {})).toEqual({ a: true });
    });
    it.each([
        ['never saved', undefined],
        ['not JSON', '{oops'],
        ['an older shape', '{"a":"yes"}'],
    ])('falls back when %s', (_name, raw) => {
        stubStorage();
        if (raw !== undefined) store.set('k', raw);
        expect(loadJson('k', Schema, { fallback: true })).toEqual({ fallback: true });
    });
    it('blocked storage reads as never saved', () => {
        vi.stubGlobal('localStorage', {
            getItem: () => {
                throw new Error('SecurityError');
            },
        });
        expect(readSaved('k')).toBeUndefined();
    });
    it('a saved chat turn keeps its actions; a broken action fails the turn', () => {
        const turn = {
            role: 'assistant',
            content: 'Go north',
            actions: [{ kind: 'followup', id: 'f', label: 'More', prompt: 'more' }],
        };
        expect(DisplayTurnSchema.safeParse(turn).success).toBe(true);
        expect(
            DisplayTurnSchema.safeParse({ ...turn, actions: [{ kind: 'teleport' }] }).success,
        ).toBe(false);
    });
});
