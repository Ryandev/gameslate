import type { SohRawSnapshot } from './decode.js';
import { decodeSohSnapshot } from './decode.js';
import { OOT_ITEM_IDS } from './ids.js';
import {
    createEvaluationContext,
    evaluate,
    getCollectibleStatus,
    getMissionStatus,
    variantShuffling,
} from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import pack from './pack.js';

function snapshot(overrides: Partial<SohRawSnapshot> = {}): SohRawSnapshot {
    return {
        timestamp: 0,
        frame: 0,
        gameMode: 0,
        hasValidSave: true,
        questId: 0,
        linkAge: 0,
        sceneNum: 0x55,
        roomId: 0,
        pauseState: 0,
        csState: 0,
        sceneSetupIndex: 0,
        health: 48,
        healthCapacity: 48,
        magicLevel: 0,
        magic: 0,
        magicCapacity: 0,
        rupees: 0,
        gsTokens: 0,
        equippedButton0: 0xff,
        invItems: Array<number>(24).fill(0xff),
        invEquipment: 0,
        invUpgrades: 0,
        questItems: 0,
        dungeonItemsByte: 0,
        smallKeys: 0,
        eventChkInf: Array<number>(14).fill(0),
        pos: null,
        yawU16: 0,
        ...overrides,
    };
}

/** Everything the decoder can put in `inventory`, across item slots, quest bits and equipment. */
function emittableItemIds(): Set<string> {
    const ids = new Set<string>();
    const itemCodes = Object.keys(OOT_ITEM_IDS).map(Number);
    for (let i = 0; i < itemCodes.length; i += 24) {
        const chunk = itemCodes.slice(i, i + 24);
        const invItems = [...chunk, ...Array<number>(24 - chunk.length).fill(0xff)];
        decodeSohSnapshot(snapshot({ invItems })).inventory.forEach(id => ids.add(id));
    }
    const allQuestBits = 0x00ffffff;
    for (const bgsFlag of [0, 1]) {
        const s = decodeSohSnapshot(
            snapshot({ questItems: allQuestBits, invEquipment: 0xffff, bgsFlag }),
        );
        s.inventory.forEach(id => ids.add(id));
    }
    /* strength upgrade levels 1..3 (bits 6..8) and scale levels 1..2 (bits 9..11) */
    for (const level of [1, 2, 3]) {
        decodeSohSnapshot(snapshot({ invUpgrades: level << 6 })).inventory.forEach(id =>
            ids.add(id),
        );
    }
    for (const level of [1, 2]) {
        decodeSohSnapshot(snapshot({ invUpgrades: level << 9 })).inventory.forEach(id =>
            ids.add(id),
        );
    }
    /* dungeon items only exist inside a dungeon scene (0x00 = Deku Tree) */
    decodeSohSnapshot(snapshot({ sceneNum: 0, dungeonItemsByte: 0x07 })).inventory.forEach(id =>
        ids.add(id),
    );
    return ids;
}

describe('ship-of-harkinian pack ↔ decoder', () => {
    it('catalogue items and decoder emittable item ids match 1:1 (no drift, no uncatalogued items)', () => {
        const emittable = emittableItemIds();
        const declared = new Set(pack.catalogue.items.map(i => i.id));
        const unemittable = [...declared].filter(id => !emittable.has(id));
        const undeclared = [...emittable].filter(id => !declared.has(id));
        expect(unemittable).toEqual([]);
        expect(undeclared).toEqual([]);
    });

    it('counts owned bottles across bottle contents and tracks side-quest milestones', () => {
        const invItems = Array<number>(24).fill(0xff);
        invItems[18] = 0x14; /* empty bottle */
        invItems[19] = 0x1b; /* Ruto's Letter */
        invItems[20] = 0x1c; /* Blue Fire */
        const eventChkInf = Array<number>(14).fill(0);
        eventChkInf[1] = 1 << 8; /* eventChkInf 0x18 = Epona obtained */
        const state = decodeSohSnapshot(
            snapshot({
                invItems,
                eventChkInf,
                questItems: (1 << 13) | (1 << 22) /* Epona's Song + Gerudo's Card */,
                invUpgrades: 1 << 9 /* Silver Scale */,
            }),
        );
        expect(state.counters?.['bottlesOwned']).toBe(3);
        expect(state.inventory).toContain('bottle');
        const ctx = createEvaluationContext(pack.catalogue, state);
        const byId = (id: string) => {
            const m = pack.catalogue.missions.find(x => x.id === id);
            if (!m) throw new Error(`missing mission ${id}`);
            return m;
        };
        expect(getMissionStatus(byId('epona'), state, ctx)).toBe('done');
        expect(getMissionStatus(byId('gerudo_training'), state, ctx)).toBe('active');
        expect(getMissionStatus(byId('diving_scale'), state, ctx)).toBe('active');

        /* Review regression: re-borrowing Bunny Hood or Goron Mask after paying back all 4 masks
         * (`eventChkInf` `0x8c..0x8f`) keeps `mask_shop` and every mask step completed. */
        const maskEventChkInf = Array<number>(14).fill(0);
        maskEventChkInf[8] = 0xf000; /* 0x8c..0x8f paid back */
        const maskInv = Array<number>(24).fill(0xff);
        maskInv[23] = 0x24; /* Keaton Mask re-borrowed */
        const maskState = decodeSohSnapshot(
            snapshot({ linkAge: 1, invItems: maskInv, eventChkInf: maskEventChkInf }),
        );
        const maskCtx = createEvaluationContext(pack.catalogue, maskState);
        const maskMission = byId('mask_shop');
        expect(getMissionStatus(maskMission, maskState, maskCtx)).toBe('done');
        expect(maskMission.steps?.every(step => evaluate(step.done, maskState) === 'met')).toBe(
            true,
        );
    });

    it('every catalogue counter is emitted by the decoder (once Link has a magic meter)', () => {
        const state = decodeSohSnapshot(snapshot({ magicLevel: 1 }));
        const missing = pack.catalogue.counters
            .map(c => c.id)
            .filter(id => state.counters?.[id] === undefined);
        expect(missing).toEqual([]);
    });

    /* Regression guard: an undeclared variant withholds every curated hint. */
    it('declares every variant the decoder emits; only the randomizer is shuffled', () => {
        const shuffling = (questId: number) =>
            variantShuffling(decodeSohSnapshot(snapshot({ questId })), pack.catalogue);
        expect([0, 1, 2].map(shuffling)).toEqual(['plain', 'plain', 'shuffled']);
    });

    it('reports health and magic as percents, and no magic before the meter is found', () => {
        const meter = { health: 0x30, healthCapacity: 0x60, magic: 0x18, magicCapacity: 0x30 };
        expect(decodeSohSnapshot(snapshot({ ...meter, magicLevel: 1 })).counters).toMatchObject({
            healthPct: 50,
            magicPct: 50,
        });
        expect(
            decodeSohSnapshot(snapshot({ ...meter, magicLevel: 0 })).counters,
        ).not.toHaveProperty('magicPct');
    });

    it('decodes Gold Skulltula flags into the gs flag set the checklist conditions read', () => {
        /* Kokiri Forest "GS Know It All House": area 12, mask 0x02 → word 3 byte 0 */
        const state = decodeSohSnapshot(snapshot({ gsFlags: [0, 0, 0, 0x02, 0, 0] }));
        const entry = {
            id: 'kf',
            name: 'Know It All House',
            collectedBy: { bit: { set: 'gs', index: 12, mask: 0x02 } },
        };
        expect(getCollectibleStatus(entry, state)).toBe('collected');
        expect(
            getCollectibleStatus(
                { ...entry, collectedBy: { bit: { set: 'gs', index: 12, mask: 0x04 } } },
                state,
            ),
        ).toBe('missing');
    });

    it('maps scene chest words into the flat chests set (scene*4 + flag>>3)', () => {
        const sceneChest = Array<number>(101).fill(0);
        sceneChest[93] = 1 << 9; /* scene 93, chest flag 9 → byte 93*4+1, mask 0x02 */
        const state = decodeSohSnapshot(snapshot({ sceneChest }));
        const entry = {
            id: 'c',
            name: 'Chest',
            collectedBy: { bit: { set: 'chests', index: 93 * 4 + 1, mask: 0x02 } },
        };
        expect(getCollectibleStatus(entry, state)).toBe('collected');
    });

    it('leaves collectibles untracked when an old wrapper does not stream the flag sets', () => {
        const state = decodeSohSnapshot(snapshot());
        const entry = {
            id: 'x',
            name: 'X',
            collectedBy: { bit: { set: 'gs', index: 0, mask: 1 } },
        };
        expect(getCollectibleStatus(entry, state)).toBe('untracked');
    });

    it('derives main-quest and trade-step status from the decoded state', () => {
        const state = decodeSohSnapshot(snapshot({ questItems: (1 << 18) | (1 << 0) }));
        const ctx = createEvaluationContext(pack.catalogue, state);
        const byId = (id: string) => {
            const m = pack.catalogue.missions.find(x => x.id === id);
            if (!m) throw new Error(`missing mission ${id}`);
            return m;
        };
        expect(getMissionStatus(byId('stone_kokiri_emerald'), state, ctx)).toBe('done');
        expect(getMissionStatus(byId('medallion_forest'), state, ctx)).toBe('done');
        expect(getMissionStatus(byId('medallion_fire'), state, ctx)).toBe('active');
    });

    it('ships all 12 ocarina songs as reference entries, each revealed by learning that song', () => {
        const songs = pack.catalogue.reference
            .flatMap(sec => sec.entries)
            .filter(e => e.id.startsWith('song_'));
        expect(songs).toHaveLength(12);
        const glyphs = new Set(['a', 'up', 'down', 'left', 'right']);
        for (const song of songs) {
            expect(song.sequence?.length ?? 0).toBeGreaterThanOrEqual(5);
            expect(song.sequence?.every(n => glyphs.has(n))).toBe(true);
            expect(song.revealWhen).toEqual({ has: song.id });
        }
    });
});

/* Live, 2026-11-30: a new game's Link's house stays in its opening-cutscene scene setup after the
 * cutscene, so the setup alone called the first minutes of play a cutscene. Builds that read
 * Player_InBlockingCsMode's fields use the game's own answer. */
describe('the phase when a cutscene scene setup outlives its cutscene', () => {
    const OPENING_SETUP = 4;
    it.each([
        ['Link in control', { playerInCutscene: false }, 'in_stage'],
        ['Link without control', { playerInCutscene: true }, 'cutscene'],
        ['a screen transition', { inTransition: true, playerInCutscene: true }, 'loading'],
        ['a build without the fields (the old guess stands)', {}, 'cutscene'],
    ])('%s', (_, flags, phase) => {
        const snap = snapshot({ hasValidSave: true, sceneSetupIndex: OPENING_SETUP, ...flags });
        expect(decodeSohSnapshot(snap).phase).toBe(phase);
    });
});
