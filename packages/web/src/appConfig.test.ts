import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
    DisplayTurnSchema,
    loadJson,
    parseUrlHash,
    readSaved,
    serializePanelsHash,
} from './appConfig.js';

const none = { map: false, inventory: false, missions: false, reference: false, chat: false };
const all = { map: true, inventory: true, missions: true, reference: true, chat: true };

describe('parseUrlHash', () => {
    it('is empty without a hash', () => {
        expect(parseUrlHash('')).toEqual({});
        expect(parseUrlHash('#')).toEqual({});
    });

    it('reads a hex token and a panel list', () => {
        expect(parseUrlHash('#token=abc123&panels=map, chat')).toEqual({
            token: 'abc123',
            panels: { ...none, map: true, chat: true },
        });
    });

    it('ignores a non-hex token and a panel list naming no known panel', () => {
        expect(parseUrlHash('#token=not-hex&panels=bogus')).toEqual({});
    });

    it.each([
        ['map-kiosk', { ...none, map: true }],
        ['hints', { ...none, chat: true }],
        ['anything', all],
    ])('migrates legacy role %s', (role, panels) => {
        expect(parseUrlHash(`#role=${role}`)).toEqual({ legacyRole: role, panels });
    });

    it('prefers an explicit panel list over a legacy role', () => {
        expect(parseUrlHash('#role=hints&panels=missions').panels).toEqual({
            ...none,
            missions: true,
        });
    });
});

describe('serializePanelsHash', () => {
    it('omits the hash when every panel or no panel is on', () => {
        expect(serializePanelsHash(all)).toBe('');
        expect(serializePanelsHash(none)).toBe('');
    });

    it('lists enabled panels in panel order', () => {
        expect(serializePanelsHash({ ...none, chat: true, map: true })).toBe('#panels=map,chat');
    });

    it('round-trips through parseUrlHash', () => {
        const vis = { ...none, inventory: true, reference: true };
        expect(parseUrlHash(serializePanelsHash(vis)).panels).toEqual(vis);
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
