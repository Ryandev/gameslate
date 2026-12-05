import type { TwoShipRawSnapshot } from './decode.js';
import { decodeTwoShipSnapshot } from './decode.js';
import { MM_ITEM_IDS } from './ids.js';
import {
    createEvaluationContext,
    getCollectibleStatus,
    getMissionStatus,
    isPinCollected,
    isPinHidden,
} from '@gameslate/sdk';
import { variantShuffling } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { shortMaskName } from './catalogue.js';
import pack from './pack.js';

function snapshot(overrides: Partial<TwoShipRawSnapshot> = {}): TwoShipRawSnapshot {
    return {
        timestamp: 0,
        frame: 0,
        gameMode: 0,
        hasValidSave: true,
        saveType: 0,
        isFirstCycle: 0,
        day: 1,
        isNight: 0,
        timeU16: 0x8000,
        playerForm: 4,
        equippedMask: 0,
        sceneId: 0x6f,
        roomId: 0,
        pauseState: 0,
        csState: 0,
        health: 48,
        healthCapacity: 48,
        magicLevel: 1,
        magic: 48,
        magicCapacity: 48,
        rupees: 0,
        equipsMask: 0,
        equippedBtn0: 0xff,
        invItems: Array<number>(48).fill(0xff),
        invUpgrades: 0,
        owlActivationFlags: 0,
        skullTokenCount: 0,
        dungeonFairies: [0, 0, 0, 0],
        questItems: 0,
        dungeonItemsByte: 0,
        smallKeys: 0,
        strayFairies: 0,
        weekEventReg: Array<number>(100).fill(0),
        pos: null,
        yawU16: 0,
        ...overrides,
    };
}

/** Everything the decoder can put in `inventory`, across item/mask slots and quest bits. */
function emittableItemIds(): Set<string> {
    const ids = new Set<string>();
    const codes = Object.keys(MM_ITEM_IDS).map(Number);
    for (let i = 0; i < codes.length; i += 48) {
        const chunk = codes.slice(i, i + 48);
        const invItems = [...chunk, ...Array<number>(48 - chunk.length).fill(0xff)];
        decodeTwoShipSnapshot(snapshot({ invItems })).inventory.forEach(id => ids.add(id));
    }
    decodeTwoShipSnapshot(snapshot({ questItems: 0x00ffffff })).inventory.forEach(id =>
        ids.add(id),
    );
    /* sword/shield levels live in equipsMask nibbles; dungeon items in dungeonItemsByte */
    for (const equipsMask of [0x01, 0x02, 0x03, 0x10, 0x20]) {
        decodeTwoShipSnapshot(snapshot({ equipsMask })).inventory.forEach(id => ids.add(id));
    }
    decodeTwoShipSnapshot(snapshot({ dungeonItemsByte: 0x07 })).inventory.forEach(id =>
        ids.add(id),
    );
    return ids;
}

describe('2ship2harkinian pack ↔ decoder', () => {
    /* Regression guard: an undeclared variant withholds every curated hint. */
    it('declares every variant the decoder emits; only the randomizer is shuffled', () => {
        const shuffling = (saveType: number) =>
            variantShuffling(decodeTwoShipSnapshot(snapshot({ saveType })), pack.catalogue);
        expect([0, 1].map(shuffling)).toEqual(['plain', 'shuffled']);
    });

    it('every catalogue item is an id the decoder can emit', () => {
        const emittable = emittableItemIds();
        expect(pack.catalogue.items.map(i => i.id).filter(id => !emittable.has(id))).toEqual([]);
    });

    it('every catalogue counter is emitted by the decoder', () => {
        const state = decodeTwoShipSnapshot(snapshot());
        /* skulltulas/swamp/ocean counts only exist inside the spider houses */
        const sceneOnly = new Set(['swampSkulltulas', 'oceanSkulltulas']);
        const missing = pack.catalogue.counters
            .map(c => c.id)
            .filter(id => !sceneOnly.has(id) && state.counters?.[id] === undefined);
        expect(missing).toEqual([]);
    });

    it('decodes owl statue bits into the owls flag set the checklist reads', () => {
        /* bit 4 = Clock Town, bit 9 = Stone Tower */
        const state = decodeTwoShipSnapshot(snapshot({ owlActivationFlags: (1 << 4) | (1 << 9) }));
        const owls = pack.catalogue.collectibles.find(c => c.id === 'owl_statues')?.entries ?? [];
        const byLoc = (loc: string) => {
            const e = owls.find(o => o.locationId === loc);
            if (!e) throw new Error(`no owl for ${loc}`);
            return getCollectibleStatus(e, state);
        };
        expect(byLoc('south_clock_town')).toBe('collected');
        expect(byLoc('stone_tower')).toBe('collected');
        expect(byLoc('woodfall')).toBe('missing');
    });

    it('computes the 3-day status strip and Bombers timeline', () => {
        const state = decodeTwoShipSnapshot(snapshot({ day: 3, isNight: 1 }));
        const strip = pack.ui?.statusStrip?.(state);
        expect(strip?.label).toBe('Final Night');
        expect(strip?.tone).toBe('warning');
        const [bombers] = pack.ui?.timelines?.(state) ?? [];
        expect(bombers?.entries.length).toBeGreaterThan(5);
    });

    it('derives chapter steps from songs and remains', () => {
        const state = decodeTwoShipSnapshot(snapshot());
        const ctx = createEvaluationContext(pack.catalogue, state);
        const woodfall = pack.catalogue.missions.find(m => m.id === 'woodfall');
        if (!woodfall) throw new Error('missing woodfall chapter');
        expect(getMissionStatus(woodfall, state, ctx)).toBe('active');
    });
});

describe('shortMaskName', () => {
    it.each([
        ['Mask of Truth', 'Truth'],
        ['Mask of Scents', 'Scents'],
        ["Postman's Hat", 'Postman'],
        ['Deku Mask', 'Deku'],
        ['Fierce Deity Mask', 'Fierce Deity'],
    ])('%s → %s', (name, short) => expect(shortMaskName(name)).toBe(short));
});

describe('2ship2harkinian clock', () => {
    it('reads the clock from v2 counters, not only the v1 stats alias', () => {
        const state = {
            ...decodeTwoShipSnapshot(snapshot()),
            stats: {},
            counters: { clockMinutes: 6 * 60 + 30 },
        };
        expect(pack.ui?.statusStrip?.(state)?.detail).toBe('6:30 AM');
    });

    it('shows no clock on the title or file-select screen', () => {
        const state = { ...decodeTwoShipSnapshot(snapshot()), counters: { clockMinutes: 0 } };
        expect(pack.ui?.statusStrip?.({ ...state, phase: 'menu' })).toBeNull();
        expect(pack.ui?.statusStrip?.({ ...state, phase: 'title' })).toBeNull();
        expect(pack.ui?.statusStrip?.({ ...state, phase: 'in_stage' })).not.toBeNull();
    });
});

describe('2ship2harkinian pin rules', () => {
    const rules = pack.catalogue.pinRules;
    const at = (locationId: string, over: Partial<TwoShipRawSnapshot> = {}) => ({
        ...decodeTwoShipSnapshot(snapshot(over)),
        locationId,
    });

    it('marks an owl statue activated from the owls flag set', () => {
        const pin = { id: 'owl', label: 'Owl Statue' };
        expect(isPinCollected(pin, rules, at('woodfall', { owlActivationFlags: 1 << 6 }))).toBe(
            true,
        );
        expect(isPinCollected(pin, rules, at('woodfall', { owlActivationFlags: 1 << 4 }))).toBe(
            false,
        );
    });

    it('marks temple stray fairies once that temple has 15', () => {
        const pin = { id: 'f', label: 'Stray Fairy (Room 2)' };
        const state = { ...at('snowhead_temple'), counters: { fairiesSnowhead: 15 } };
        expect(isPinCollected(pin, rules, state)).toBe(true);
        expect(isPinCollected(pin, rules, { ...state, locationId: 'woodfall_temple' })).toBe(false);
    });

    it('moves Koume between Woods of Mystery rooms by day', () => {
        const koume7 = { id: 'act_r7_1', label: 'Koume' };
        const koume3 = { id: 'act_r3_1', label: 'Koume' };
        const day2 = { ...at('woods_of_mystery'), difficulty: 'night_2' };
        expect(isPinHidden(koume7, rules, day2)).toBe(true);
        expect(isPinHidden(koume3, rules, day2)).toBe(false);
        expect(isPinHidden({ id: 'act_r1_0', label: 'Monkey' }, rules, day2)).toBe(false);
    });

    it('treats item chests as unknown in randomizer seeds', () => {
        const pin = { id: 'c', label: 'Hookshot Chest' };
        const owned = { ...at('pirates_fortress'), inventory: ['hookshot'] };
        expect(isPinCollected(pin, rules, { ...owned, variant: 'vanilla' })).toBe(true);
        expect(isPinCollected(pin, rules, { ...owned, variant: 'randomizer' })).toBe(false);
    });
});

/* Live, 2026-11-30: MM's opening read as gameplay between its scripted shots, because csCtx alone
 * doesn't run them. Builds that read Player_InBlockingCsMode's fields report them. */
describe('the phase when the player has no control', () => {
    it.each([
        ['a screen transition', { inTransition: true, playerInCutscene: true }, 'loading'],
        ['a scripted scene csCtx misses', { playerInCutscene: true }, 'cutscene'],
        ['control', { inTransition: false, playerInCutscene: false }, 'in_stage'],
        ['a build that reads neither (2Ship PC today)', {}, 'in_stage'],
    ])('%s', (_, flags, phase) => {
        expect(decodeTwoShipSnapshot(snapshot({ hasValidSave: true, ...flags })).phase).toBe(phase);
    });
});
