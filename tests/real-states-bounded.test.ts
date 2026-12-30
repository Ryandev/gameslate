import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GameStateSchema, PackViewsSchema, STATE_LIMITS } from '@mabelguide/sdk';

/*
 * SETTINGS-51: a guard against lowering the bounds below the pinned plugins' largest values, as
 * measured on 2026-12-13 (state-limits.ts). It doesn't run the plugins: the core holds no game
 * data, so the states here are built by hand to the measured sizes and shapes, and only the one
 * golden state the core keeps is a real reading. That a plugin's own states fit is its release
 * checklist's job (the build skill, "Before every release").
 */

const base = {
    phase: 'in_stage' as const,
    provenance: { source: 'ram' as const, asOf: 1795693674115, frame: 1036 },
    position: { x: -1234.5678, y: 56.25, z: 3456.125, headingDeg: 123.75 },
    objectives: {},
    flags: {},
};

const HEADROOM = 4;
const jsonChars = (value: unknown) => JSON.stringify(value).length;

/* idtech1 0.8.0 on Freedoom's busiest maps: 619 monsters, 423 placed items, 983 sectors */
const freedoomBusiest = {
    ...base,
    locationId: 'freedoom1.e4m9',
    difficulty: 'ultra-violence',
    enemies: Array.from({ length: 619 }, (_, i) => ({
        id: `mobj_${(0x7f3a2b1c4d50 + i * 0x170).toString(16)}`,
        label: 'Spider Mastermind',
        x: -1234.567891,
        y: 56.123456,
        z: 3456.987654,
        headingDeg: 123.456789,
    })),
    flags: Object.fromEntries(
        Array.from({ length: 423 }, (_, i) => [`item_${-12345 + i}_${23456 - i}_2011`, true]),
    ),
    flagSets: { secrets: Array.from({ length: Math.ceil(983 / 8) }, () => 255) },
    counters: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`ammo_${i}`, 400])),
    inventory: Array.from({ length: 20 }, (_, i) => `weapon_${i}`),
};

describe('SETTINGS-51: the bounds stay at least 4x above the 2026-12-13 measurements', () => {
    it('Freedoom’s busiest map, with the JSON at a quarter of the limit or less', () => {
        expect(GameStateSchema.safeParse(freedoomBusiest).success).toBe(true);
        expect(jsonChars(freedoomBusiest) * HEADROOM).toBeLessThanOrEqual(
            STATE_LIMITS.stateJsonChars,
        );
        expect(freedoomBusiest.enemies.length * HEADROOM).toBeLessThanOrEqual(
            STATE_LIMITS.listEntries,
        );
        expect(423 * HEADROOM).toBeLessThanOrEqual(STATE_LIMITS.recordKeys);
    });

    it('the largest flag set (Chrono Cross scriptVars), inventory (Paper Mario) and objectives (Banjo-Kazooie)', () => {
        const state = {
            ...base,
            locationId: 'blueprint-turned-frantic-factory-chunky',
            flagSets: { scriptVars: Array.from({ length: 1024 }, (_, i) => i & 0xff) },
            inventory: Array.from({ length: 354 }, (_, i) => `item-${i}`.padEnd(39, 'x')),
            objectives: Object.fromEntries(
                Array.from({ length: 184 }, (_, i) => [`objective-${i}`, 'incomplete']),
            ),
        };
        expect(GameStateSchema.safeParse(state).success).toBe(true);
        expect(1024 * HEADROOM).toBeLessThanOrEqual(STATE_LIMITS.flagSetBytes);
        expect(354 * HEADROOM).toBeLessThanOrEqual(STATE_LIMITS.listEntries);
        expect(39 * HEADROOM).toBeLessThanOrEqual(STATE_LIMITS.idChars);
    });

    it('Perfect Dark’s golden state', () => {
        const golden: unknown = JSON.parse(
            fs.readFileSync(
                path.join(import.meta.dirname, 'fixtures/perfect-dark/chicago-paused.golden.json'),
                'utf8',
            ),
        );
        expect(GameStateSchema.safeParse(golden).success).toBe(true);
    });

    it('the MM Bombers’ Notebook, the largest views', () => {
        const ask = 'a'.repeat(201);
        const views = {
            facts: Array.from({ length: 6 }, () => 'f'.repeat(128)),
            statusStrip: { label: 'Day 1', detail: '06:00 · 72.0 hours until the moon falls' },
            timelines: [
                {
                    id: 'bombers_notebook',
                    title: "Bombers' Notebook",
                    subtitle: '06:00 · 3/20 masks',
                    entries: Array.from({ length: 17 }, (_, i) => ({
                        id: `entry_${i}`,
                        title: 'Kafei and Anju',
                        when: 'Day 1, 13:45 · Stock Pot Inn',
                        detail: `Couple's Mask. ${'d'.repeat(150)}`,
                        status: 'soon' as const,
                        ask,
                    })),
                },
            ],
        };
        expect(PackViewsSchema.safeParse(views).success).toBe(true);
        expect(jsonChars(views) * HEADROOM).toBeLessThanOrEqual(STATE_LIMITS.viewsJsonChars);
        expect(ask.length * HEADROOM).toBeLessThanOrEqual(STATE_LIMITS.textChars);
    });
});
