import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PackThemeSchema } from '../../theme/theme-schema.js';
import { PackDataSchema } from '../../pack/pack-schema.js';
import { ManualKindSchema } from '../../ref-manual-schema.js';
import { contractPaths, coveredBy, fieldFaults } from '../testing/contract-paths.js';
import { gameContract } from '../testing/contract-roots.js';
import { EXEMPT_FIELDS, EXEMPT_LEVELS } from '../testing/exempt-fields.js';
import { FEATURE_LEVELS } from '../testing/feature-levels.js';
import type { FullFeatureDef } from './feature-def.js';
import { FULL_FEATURE_LIST } from './full-list.js';

/*
 * SUPPORT-48: a field, a manual page kind or a kind of picture added to the contract with no feature
 * naming it fails here. Add a feature for what a player would see (`full-list/`), or name the feature
 * it belongs to; `exempt-fields.ts` is for what nobody would miss, with the reason.
 */

const FEATURES: readonly FullFeatureDef[] = FULL_FEATURE_LIST;
const named = FEATURES.flatMap(f => f.fields);
const written = EXEMPT_FIELDS.flatMap(e => e.fields);
const exempt = [...written, ...EXEMPT_LEVELS.map(l => l.level)];
const NONE = { unnamed: [], stale: [], both: [] };

describe('the contract and the full list', () => {
    it('SUPPORT-48: every field a game can fill in is named by a feature or exempt with a reason', () => {
        const paths = gameContract();
        /* an empty walk would pass: 700 is under what the contract had on the day this was written */
        expect(paths.length).toBeGreaterThan(700);
        expect(fieldFaults(paths, named, exempt)).toEqual(NONE);
    });

    it('SUPPORT-48: a reason is a sentence, and no field is exempt twice', () => {
        for (const { why, fields } of EXEMPT_FIELDS) {
            expect(why.split(' ').length, why).toBeGreaterThanOrEqual(5);
            expect(fields.length, why).toBeGreaterThan(0);
        }
        expect(new Set(exempt).size).toBe(exempt.length);
    });

    it('SUPPORT-48: a whole level is exempt only by name, with a reason and how many fields it has now', () => {
        expect(written.filter(f => f.includes('*'))).toEqual([]);
        const paths = gameContract();
        const now = EXEMPT_LEVELS.map(l => [l.level, coveredBy(l.level, paths).length]);
        expect(now).toEqual(EXEMPT_LEVELS.map(l => [l.level, l.covers]));
        for (const { why, level } of EXEMPT_LEVELS)
            expect(why.split(' ').length, level).toBeGreaterThanOrEqual(4);
    });

    it("SUPPORT-48: a feature's starred name says how many fields and words it takes now", () => {
        const starred = [...new Set(named.filter(f => f.includes('*')))].sort();
        expect(Object.keys(FEATURE_LEVELS).sort()).toEqual(starred);
        const paths = gameContract();
        const now = starred.map(level => [level, coveredBy(level, paths).length]);
        expect(Object.fromEntries(now)).toEqual(FEATURE_LEVELS);
    });

    it('SUPPORT-48: only what the app gives and what somebody looks at has no field', () => {
        const bare = FEATURES.filter(f => f.fields.length === 0);
        expect(bare.map(f => [f.id, f.count.kind])).toEqual([
            ['map.floorsBelow', 'look'],
            ['map.follow', 'app'],
            ['map.notes', 'app'],
        ]);
    });
});

describe('a contract that changes', () => {
    const faultsWith = (more: Parameters<typeof gameContract>[0]) =>
        fieldFaults(gameContract(more), named, exempt);

    it('SUPPORT-48: a made-up field in the real theme fails by name', () => {
        const theme = PackThemeSchema.extend({ bootSound: z.string().optional() });
        expect(faultsWith({ theme })).toMatchObject({ unnamed: ['theme.bootSound'] });
    });

    it('SUPPORT-48: a field inside a made-up one is asked for too', () => {
        const theme = PackThemeSchema.extend({
            banner: z.array(z.object({ words: z.string() })).optional(),
        });
        expect(faultsWith({ theme }).unnamed).toEqual(['theme.banner', 'theme.banner.words']);
    });

    it('SUPPORT-48: a ninth kind of manual page fails by its word', () => {
        const page = z.object({ kind: z.enum([...ManualKindSchema.options, 'endings']) });
        expect(faultsWith({ page }).unnamed).toEqual(['page.kind=endings']);
    });

    it('SUPPORT-48: a field that is gone leaves its name stale, on either list', () => {
        const theme = PackThemeSchema.omit({ logo: true, nav: true });
        expect(faultsWith({ theme }).stale).toEqual([
            'theme.logo',
            'theme.nav=plates',
            'theme.nav=tabs',
        ]);
    });

    it('SUPPORT-48: one more field in an exempt level changes its number', () => {
        const pack = PackDataSchema.extend({
            world: PackDataSchema.shape.world.extend({ gravity: z.number().optional() }),
        });
        const world = EXEMPT_LEVELS.find(l => l.level === 'pack.world.*');
        expect(coveredBy('pack.world.*', gameContract({ pack }))).toHaveLength(
            (world?.covers ?? 0) + 1,
        );
    });

    it("SUPPORT-48: one more word or field under a feature's starred name changes its number", () => {
        const colors = z.object({
            ...Object.fromEntries(['glow', 'ink'].map(k => [k, z.string()])),
        });
        const theme = PackThemeSchema.extend({ colors });
        expect(coveredBy('theme.colors.*', gameContract({ theme }))).toHaveLength(2);
        expect(FEATURE_LEVELS['theme.colors.*']).not.toBe(2);
    });

    it('SUPPORT-48: a field cannot be a feature and exempt at once', () => {
        expect(fieldFaults(['a.b', 'a.id'], ['a.b', 'a.id'], ['*.id']).both).toEqual(['a.id']);
    });
});

describe('reading a schema', () => {
    it('SUPPORT-48: reads through lists, records, either-ors, defaults and checks', () => {
        const root = z
            .object({
                list: z.array(z.object({ a: z.string() })),
                map: z.record(z.string(), z.object({ b: z.number() })).optional(),
                either: z.union([z.string(), z.object({ c: z.boolean() })]).nullable(),
                word: z.enum(['x', 'y']).default('x'),
            })
            .superRefine(() => undefined);
        expect(contractPaths({ r: root })).toEqual([
            'r.either',
            'r.either.c',
            'r.list',
            'r.list.a',
            'r.map',
            'r.map.b',
            'r.word',
            'r.word=x',
            'r.word=y',
        ]);
    });

    it('SUPPORT-48: a schema inside another is read once, under its own name', () => {
        const inner = z.object({ a: z.string() });
        const paths = contractPaths({ outer: z.object({ in: z.array(inner) }), inner });
        expect(paths).toEqual(['inner.a', 'outer.in']);
    });

    it('SUPPORT-48: a kind of schema it cannot read is an error, never passed over', () => {
        const odd = z.object({ m: z.map(z.string(), z.object({ hidden: z.string() })) });
        expect(() => contractPaths({ r: odd })).toThrow('r.m: a ZodMap is not one this reads');
    });

    it('SUPPORT-48: a star covers one level only, so a new field deeper down still fails', () => {
        const paths = ['a.b', 'a.b.c', 'a.k=one'];
        expect(fieldFaults(paths, ['a.*'], []).unnamed).toEqual(['a.b.c']);
    });
});
