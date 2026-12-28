/* What the demo's Ocarina save has done, in the sets the OoT decoder streams. */

/* Collected, as the OoT decoder streams them: Gold Skulltulas in Deku Tree x4, Kokiri Forest
 * x3, Water Temple Behind Gate + Central Pillar; Pieces of Heart from the Gerudo Fortress
 * chest, Lake Hylia freestanding and the Skull Kid (itemGetInf 22). */
export const SOH_FLAG_SETS = {
    gs: [0x0f, 0, 0, 0, 0, 0x05, 0, 0, 0, 0, 0, 0, 0x07, ...Array(11).fill(0)],
    chests: Array.from({ length: 101 * 4 }, (_, i) => (i === 93 * 4 ? 0x01 : 0)),
    collect: Array.from({ length: 101 * 4 }, (_, i) => (i === 87 * 4 + 3 ? 0x40 : 0)),
    itemGetInf: [0, 0, 0x40, 0, 0, 0, 0, 0],
    /* read in every real game: without them each dungeon's steps read as unknown (MISSIONS-14).
     * The dungeons behind the player (scenes 0 to 4) have every lock open and room entered */
    switches: Array.from({ length: 101 * 4 }, (_, i) => (i < 5 * 4 ? 0xff : 0)),
    rooms: Array.from({ length: 101 * 4 }, (_, i) => (i < 5 * 4 ? 0xff : 0)),
    dungeonItems: Array.from({ length: 20 }, (_, i) => (i < 5 ? 0x07 : 0)),
};
