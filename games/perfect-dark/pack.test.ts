import { variantShuffling } from '@gameslate/sdk';
import { PD_WEAPON_IDS } from './ids.js';
import { decodePerfectDarkSnapshot, type PerfectDarkRawSnapshot } from './decode.js';
import { describe, expect, it } from 'vitest';
import pack from './pack.js';

const snapshot: PerfectDarkRawSnapshot = {
    timestamp: 0,
    frame: 0,
    stageNum: 0x09,
    difficulty: 0,
    stageFlags: 0,
    tickMode: 1,
    inCutscene: 0,
    pauseMode: 0,
    health: 0.5,
    armour: 0.25,
    pos: null,
    thetaDeg: 0,
    roomId: undefined,
    equippedWeaponNum: 0,
    weaponNums: [],
    objectiveStatuses: [],
};

describe('perfect-dark pack ↔ decoder', () => {
    it('emits every catalogue counter, health and shield as percents', () => {
        const state = decodePerfectDarkSnapshot(snapshot);
        expect(pack.catalogue.counters.map(c => [c.id, state.counters?.[c.id]])).toEqual([
            ['healthPct', 50],
            ['shieldPct', 25],
        ]);
    });

    it('decodes a variant the pack treats as plain (curated hints apply)', () => {
        expect(variantShuffling(decodePerfectDarkSnapshot(snapshot), pack.catalogue)).toBe('plain');
    });

    it('catalogue items and decoder emittable weapon/gadget ids match 1:1', () => {
        const emittable = new Set(Object.values(PD_WEAPON_IDS));
        const declared = new Set(pack.catalogue.items.map(i => i.id));
        expect([...declared].filter(id => !emittable.has(id))).toEqual([]);
        expect([...emittable].filter(id => !declared.has(id))).toEqual([]);
    });

    it('classifies live g_ChrSlots into enemies vs allies/civilians and drops dead, hidden, and cloaked chrs', () => {
        const state = decodePerfectDarkSnapshot({
            ...snapshot,
            equippedWeaponNum: 0x0e,
            chrs: [
                {
                    chrnum: 1,
                    actionType: 1,
                    bodynum: 0x6e,
                    hidden: 0,
                    chrflags: 0,
                    team: 0x02,
                    propType: 3,
                    pos: { x: 100.44, y: 20, z: -50.26 },
                    roomId: 12,
                },
                {
                    chrnum: 2,
                    actionType: 1,
                    bodynum: 0x57,
                    hidden: 0,
                    chrflags: 0,
                    team: 0x32,
                    propType: 3,
                    pos: { x: -10, y: 0, z: 30 },
                    roomId: 12,
                },
                {
                    /* Villa Carrington / AF1 attendant: non-ally team but CHRH2FLAG_BLUESIGHT */
                    chrnum: 5,
                    actionType: 1,
                    bodynum: 0x5a,
                    hidden: 0,
                    hidden2: 0x0008,
                    chrflags: 0,
                    team: 0x20,
                    propType: 3,
                    pos: { x: 5, y: 0, z: 15 },
                },
                {
                    /* Disguised Jonathan in Area 51: guard body + enemy team, HEAD_JONATHAN (0x28) */
                    chrnum: 6,
                    headnum: 0x28,
                    actionType: 1,
                    bodynum: 0x58,
                    hidden: 0,
                    chrflags: 0,
                    team: 0x04,
                    propType: 3,
                    pos: { x: 12, y: 0, z: 18 },
                },
                {
                    /* dead guard -> omitted */
                    chrnum: 3,
                    actionType: 5,
                    bodynum: 0x6e,
                    hidden: 0,
                    chrflags: 0,
                    team: 0x02,
                    propType: 3,
                    pos: { x: 1, y: 2, z: 3 },
                },
                {
                    /* cloaked Skedar -> omitted */
                    chrnum: 4,
                    actionType: 1,
                    bodynum: 0x5c,
                    hidden: 0x20000000,
                    chrflags: 0,
                    team: 0x02,
                    propType: 3,
                    pos: { x: 4, y: 5, z: 6 },
                },
            ],
        });
        expect(state.enemies).toEqual([
            { id: 'chr_1', label: 'dataDyne Guard', x: 100.4, y: 20, z: -50.3, roomId: 12 },
        ]);
        expect(state.npcs).toEqual([
            { id: 'chr_2', label: 'Elvis', x: -10, y: 0, z: 30, roomId: 12 },
            { id: 'chr_5', label: 'Carrington', x: 5, y: 0, z: 15 },
            { id: 'chr_6', label: 'Jonathan', x: 12, y: 0, z: 18 },
        ]);
        expect(pack.describeState?.(state)).toContain('holding Laptop Gun');
        expect(pack.describeState?.(state)).toContain('1 active hostile(s) in stage');
        expect(pack.describeState?.(state)).toContain('3 ally/civilian character(s) in stage');
    });
});
