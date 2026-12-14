/*! Derived from zeldaret/tww (CC0-1.0): the CARD library's card layout and mount checks (CARDCheck.c, CARDDir.c, CARDOpen.c) */
/*
 * Putting a shared GameCube save (`.gci`) on a raw memory card image (`MemoryCardA.USA.raw`, what
 * Dolphin keeps for a card in Slot A), so a headless run can load it (memory-offsets.md, GameCube:
 * shared saves first). The card's layout is the console's CARD library's: 0x2000-byte blocks; block
 * 0 the card's id (its size in megabits at 0x22), blocks 1 and 2 two copies of the directory (127
 * 0x40-byte entries, then a check code and two checksums), blocks 3 and 4 two copies of the block
 * map (checksums, check code, free count, last block given out, then one u16 per block: 0 free,
 * 0xffff a file's last, else the next block). A `.gci` is one directory entry and its blocks.
 * The checks are the ones the console runs on mount (zeldaret/tww's libs/dolphin/src/card/
 * CARDCheck.c, CC0): a card that fails them is refused, and the card written passes them.
 */

export const CARD_BLOCK = 0x2000;
const SYSTEM_BLOCKS = 5;
const DIR_ENTRY = 0x40;
const MAX_FILES = 127;
const GCI_HEADER = DIR_ENTRY;

/* directory entry fields (CARDDir) */
const ENTRY_START_BLOCK = 0x36;
const ENTRY_LENGTH = 0x38;
const ENTRY_CODE_END = 6; /* game code (4) and maker (2): __CARDAccess compares these */
const ENTRY_FILENAME = 8;
const ENTRY_NAME_END = 0x28; /* the 32-byte file name, NUL-terminated unless it fills them */
const ENTRY_FREE = 0xff;

/* the check block at the end of a directory copy (CARDDirCheck), from the block's start */
const DIR_CHECK_CODE = MAX_FILES * DIR_ENTRY + 0x3a;
const DIR_CHECKSUM = MAX_FILES * DIR_ENTRY + 0x3c;

/* block map words (CARD_FAT_*) */
const FAT_CHECKSUM = 0;
const FAT_CHECKCODE = 2;
const FAT_FREEBLOCKS = 3;
const FAT_LASTSLOT = 4;
const FAT_AVAIL = 0x0000;
const FAT_LAST = 0xffff;

const CARD_ID_SIZE = 0x22;
const CARD_ID_CHECKSUM = 0x1fc;
const CARD_ID_BYTES = 0x200;
/* blocks per megabit of card */
const BLOCKS_PER_MBIT = (1024 * 1024) / 8 / CARD_BLOCK;

/** __CARDCheckSum: the u16 sum and the sum of complements, big-endian, 0xffff read as 0. */
export function cardChecksums(bytes: Uint8Array): [number, number] {
    if (bytes.length % 2 !== 0) throw new Error('a checksum covers whole u16s');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let sum = 0;
    let inv = 0;
    for (let i = 0; i < bytes.length; i += 2) {
        const v = view.getUint16(i);
        sum = (sum + v) & 0xffff;
        inv = (inv + (~v & 0xffff)) & 0xffff;
    }
    return [sum === 0xffff ? 0 : sum, inv === 0xffff ? 0 : inv];
}

const u16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
function setU16(b: Uint8Array, at: number, v: number): void {
    b[at] = (v >>> 8) & 0xff;
    b[at + 1] = v & 0xff;
}
const s16 = (v: number) => (v << 16) >> 16;

function checksumsHold(b: Uint8Array, from: number, length: number, at: number): boolean {
    const [sum, inv] = cardChecksums(b.subarray(from, from + length));
    return u16(b, at) === sum && u16(b, at + 2) === inv;
}

function sealChecksums(b: Uint8Array, from: number, length: number, at: number): void {
    const [sum, inv] = cardChecksums(b.subarray(from, from + length));
    setU16(b, at, sum);
    setU16(b, at + 2, inv);
}

/** What a card holds: its size in blocks and which directory and map copies are current. */
interface CardLayout {
    blocks: number;
    dir: number; /* byte offset of the current directory copy */
    fat: number; /* byte offset of the current block map copy */
}

/* the copy the console would mount: both must check, then the one with the newer check code.
 * VerifyDir and VerifyFAT subtract the two codes as s16s promoted to int, so the difference
 * doesn't wrap: 0x7fff is newer than 0x8000 (-32768), which a wrapped s16 difference gets
 * backwards */
const currentCopy = (codes: [number, number], first: number): number =>
    first + (s16(codes[0]) - s16(codes[1]) < 0 ? CARD_BLOCK : 0);

function readLayout(card: Uint8Array): CardLayout {
    const mbits = u16(card, CARD_ID_SIZE);
    const blocks = mbits * BLOCKS_PER_MBIT;
    if (blocks <= SYSTEM_BLOCKS || card.length !== blocks * CARD_BLOCK)
        throw new Error(
            `not a raw memory card: its id says ${mbits} Mbit, ${card.length} bytes on disk`,
        );
    if (!checksumsHold(card, 0, CARD_ID_BYTES - 4, CARD_ID_CHECKSUM))
        throw new Error("the card's id block fails its checksum");
    for (const copy of [1, 2])
        if (
            !checksumsHold(
                card,
                copy * CARD_BLOCK,
                CARD_BLOCK - 4,
                copy * CARD_BLOCK + DIR_CHECKSUM,
            )
        )
            throw new Error(`the card's directory copy ${copy} fails its checksum`);
    for (const copy of [3, 4]) {
        const at = copy * CARD_BLOCK;
        if (!checksumsHold(card, at + 4, CARD_BLOCK - 4, at))
            throw new Error(`the card's block map copy ${copy - 2} fails its checksum`);
        /* VerifyFAT also counts the free blocks against the map's own count */
        let free = 0;
        for (let b = SYSTEM_BLOCKS; b < blocks; b++)
            if (u16(card, at + b * 2) === FAT_AVAIL) free++;
        if (free !== u16(card, at + FAT_FREEBLOCKS * 2))
            throw new Error(
                `the card's block map copy ${copy - 2} counts ${u16(card, at + FAT_FREEBLOCKS * 2)} free blocks, it has ${free}`,
            );
    }
    const dirCodes: [number, number] = [
        u16(card, CARD_BLOCK + DIR_CHECK_CODE),
        u16(card, 2 * CARD_BLOCK + DIR_CHECK_CODE),
    ];
    const fatCodes: [number, number] = [
        u16(card, 3 * CARD_BLOCK + FAT_CHECKCODE * 2),
        u16(card, 4 * CARD_BLOCK + FAT_CHECKCODE * 2),
    ];
    return {
        blocks,
        dir: currentCopy(dirCodes, CARD_BLOCK),
        fat: currentCopy(fatCodes, 3 * CARD_BLOCK),
    };
}

/* the console's own match: game code and maker (__CARDAccess), then the file name as a C string
 * of at most 32 bytes (__CARDCompareFileName); the padding and banner bytes between aren't the
 * name, and neither is anything after the name's NUL */
function sameName(a: Uint8Array, b: Uint8Array): boolean {
    for (let i = 0; i < ENTRY_CODE_END; i++) if (a[i] !== b[i]) return false;
    for (let i = ENTRY_FILENAME; i < ENTRY_NAME_END; i++) {
        if (a[i] !== b[i]) return false;
        if (a[i] === 0) return true;
    }
    return true;
}

/** The file's game code and name, as a person reads them (`GZLE01 gczelda`). */
export function gciName(entry: Uint8Array): string {
    const text = (from: number, to: number) =>
        String.fromCharCode(...entry.subarray(from, to)).replace(/\0.*$/s, '');
    return `${text(0, 6)} ${text(8, ENTRY_NAME_END)}`;
}

/* the directory slot for `entry`: the file of the same name (its blocks freed), else the first
 * free one */
function claimSlot(card: Uint8Array, layout: CardLayout, entry: Uint8Array) {
    let free = -1;
    for (let i = 0; i < MAX_FILES; i++) {
        const old = card.subarray(layout.dir + i * DIR_ENTRY, layout.dir + (i + 1) * DIR_ENTRY);
        if (old[0] === ENTRY_FREE) {
            if (free < 0) free = i;
        } else if (sameName(old, entry)) {
            freeChain(card, layout, old);
            return { slot: i, replaced: true };
        }
    }
    if (free < 0) throw new Error('the card has no free directory entry');
    return { slot: free, replaced: false };
}

/* frees the old file's blocks, checking its own chain as CARDCheckEx does: every block in the
 * card, none free or visited twice, and the last one marked last after exactly its length. Unlike
 * CARDCheckEx it doesn't walk the other files' chains, so a block two files share isn't caught */
function freeChain(card: Uint8Array, layout: CardLayout, old: Uint8Array): void {
    const broken = (why: string) =>
        new Error(`${gciName(old)} on the card: its block chain ${why}`);
    let block = u16(old, ENTRY_START_BLOCK);
    for (let n = u16(old, ENTRY_LENGTH); n > 0; n--) {
        if (block < SYSTEM_BLOCKS || block >= layout.blocks)
            throw broken(`runs off the card's blocks at ${block}`);
        const next = u16(card, layout.fat + block * 2);
        /* a freed block reads as free, so a loop back is caught here too */
        if (next === FAT_AVAIL) throw broken(`reaches block ${block}, which is free`);
        if (next === FAT_LAST && n > 1) throw broken(`ends at block ${block}, short of its length`);
        setU16(card, layout.fat + block * 2, FAT_AVAIL);
        block = next;
    }
    if (block !== FAT_LAST) throw broken('runs on past its length');
}

/* both copies of each table become the current one, with the next check code */
function sealTables(card: Uint8Array, layout: CardLayout, lastBlock: number): void {
    const fat = (i: number) => u16(card, layout.fat + i * 2);
    const setFat = (i: number, v: number) => setU16(card, layout.fat + i * 2, v);
    let freeCount = 0;
    for (let b = SYSTEM_BLOCKS; b < layout.blocks; b++) if (fat(b) === FAT_AVAIL) freeCount++;
    setFat(FAT_FREEBLOCKS, freeCount);
    setFat(FAT_LASTSLOT, lastBlock);
    setFat(FAT_CHECKCODE, (fat(FAT_CHECKCODE) + 1) & 0xffff);
    sealChecksums(card, layout.fat + 4, CARD_BLOCK - 4, layout.fat + FAT_CHECKSUM);
    const code = layout.dir + DIR_CHECK_CODE;
    setU16(card, code, (u16(card, code) + 1) & 0xffff);
    sealChecksums(card, layout.dir, CARD_BLOCK - 4, layout.dir + DIR_CHECKSUM);
    const dir = card.slice(layout.dir, layout.dir + CARD_BLOCK);
    const map = card.slice(layout.fat, layout.fat + CARD_BLOCK);
    for (const copy of [1, 2]) card.set(dir, copy * CARD_BLOCK);
    for (const copy of [3, 4]) card.set(map, copy * CARD_BLOCK);
}

/**
 * The card with `gci` on it, replacing a file of the same game code and name. Throws on a card
 * or `.gci` that doesn't check, and when the card has no room.
 */
export function putGciOnCard(
    cardIn: Uint8Array,
    gci: Uint8Array,
): { card: Uint8Array; replaced: boolean } {
    const card = new Uint8Array(cardIn);
    const layout = readLayout(card);
    const entry = gci.subarray(0, GCI_HEADER);
    /* 0xff in the game code's first byte marks a directory entry free: written, the save would
     * vanish and its blocks be lost to the map */
    if (entry[0] === ENTRY_FREE) throw new Error('not a .gci: its directory entry is a free one');
    const length = gci.length < GCI_HEADER ? 0 : u16(entry, ENTRY_LENGTH);
    if (length === 0 || gci.length !== GCI_HEADER + length * CARD_BLOCK)
        throw new Error(
            `not a .gci: its entry says ${length} blocks, the file holds ${gci.length} bytes`,
        );
    const { slot, replaced } = claimSlot(card, layout, entry);
    const free: number[] = [];
    for (let b = SYSTEM_BLOCKS; b < layout.blocks && free.length < length; b++)
        if (u16(card, layout.fat + b * 2) === FAT_AVAIL) free.push(b);
    const first = free[0];
    const last = free.at(-1);
    if (free.length < length || first === undefined || last === undefined)
        throw new Error(
            `the card has ${free.length} free blocks, ${gciName(entry)} needs ${length}`,
        );
    free.forEach((b, i) => {
        setU16(card, layout.fat + b * 2, free[i + 1] ?? FAT_LAST);
        card.set(
            gci.subarray(GCI_HEADER + i * CARD_BLOCK, GCI_HEADER + (i + 1) * CARD_BLOCK),
            b * CARD_BLOCK,
        );
    });
    const at = layout.dir + slot * DIR_ENTRY;
    card.set(entry, at);
    setU16(card, at + ENTRY_START_BLOCK, first);
    sealTables(card, layout, last);
    return { card, replaced };
}

/** The files on a card that checks, as `gciName`s with their lengths in blocks; throws on one
 * that doesn't. */
export function listCardFiles(card: Uint8Array): Array<{ name: string; blocks: number }> {
    const layout = readLayout(card);
    const out: Array<{ name: string; blocks: number }> = [];
    for (let i = 0; i < MAX_FILES; i++) {
        const entry = card.subarray(layout.dir + i * DIR_ENTRY, layout.dir + (i + 1) * DIR_ENTRY);
        if (entry[0] !== ENTRY_FREE)
            out.push({ name: gciName(entry), blocks: u16(entry, ENTRY_LENGTH) });
    }
    return out;
}

/** The raw card file a `.gci` goes on, by its game code's region letter (Dolphin's names). */
export function cardFileFor(gci: Uint8Array): string {
    const region = String.fromCharCode(gci[3] ?? 0);
    const name: Record<string, string> = { E: 'USA', J: 'JAP', P: 'EUR' };
    const r = name[region];
    if (r === undefined)
        throw new Error(`a .gci for region "${region}": only E (USA), J and P cards are known`);
    return `MemoryCardA.${r}.raw`;
}
