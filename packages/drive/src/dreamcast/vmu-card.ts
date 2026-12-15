/*
 * Putting a shared Dreamcast save (a `.VMS` and the `.VMI` that names it, as save sites share
 * them) on a raw VMU image (Flycast's `vmu_save_A1.bin`), so a headless run can load it
 * (memory-offsets.md, Dreamcast: shared saves). The layout is the VMU's flash file system, as
 * Marcus Comstedt's VMU documentation describes it (facts only, no code): 256 blocks of 512 bytes;
 * the root block last (block 255: sixteen 0x55 bytes, then at 0x46 the FAT's block and size, at
 * 0x4a the directory's last block and size, at 0x50 the count of user blocks); the FAT one block
 * of little-endian u16s, one per block (0xfffc free, 0xfffa a chain's last block, else the next);
 * the directory 32-byte entries (type 0x33 data or 0xcc game, copy-protect byte, first block,
 * 12-byte name, BCD time, size in blocks, header offset). The BIOS gives a data file the highest
 * free user blocks, chained downward. A `.VMI` (108 bytes) holds the file's VMU name at 0x58,
 * its mode at 0x64 (bit 0 copy-protected, bit 1 a game) and its size in bytes at 0x68.
 */

export const VMU_BLOCK = 512;
export const VMU_BLOCKS = 256;
const ROOT_BLOCK = 255;
const ROOT_MAGIC = 0x55;
const ROOT_MAGIC_BYTES = 16;
const ROOT_FAT_BLOCK = 0x46;
const ROOT_FAT_SIZE = 0x48;
const ROOT_DIR_BLOCK = 0x4a;
const ROOT_DIR_SIZE = 0x4c;
const ROOT_USER_BLOCKS = 0x50;

const FAT_FREE = 0xfffc;
const FAT_LAST = 0xfffa;

const DIR_ENTRY = 32;
const ENTRY_TYPE = 0x00;
const ENTRY_COPY = 0x01;
const ENTRY_FIRST = 0x02;
const ENTRY_NAME = 0x04;
const NAME_BYTES = 12;
const ENTRY_TIME = 0x10;
const ENTRY_SIZE = 0x18;
const ENTRY_HEADER = 0x1a;
const TYPE_NONE = 0x00;
const TYPE_DATA = 0x33;
const TYPE_GAME = 0xcc;
const COPY_PROTECTED = 0xff;

export const VMI_BYTES = 108;
const VMI_DATE = 0x44;
const VMI_NAME = 0x58;
const VMI_MODE = 0x64;
const VMI_SIZE = 0x68;
const MODE_COPY_PROTECTED = 1;
const MODE_GAME = 2;

const u16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const setU16 = (b: Uint8Array, at: number, v: number) => {
    b[at] = v & 0xff;
    b[at + 1] = v >> 8;
};
const u32 = (b: Uint8Array, at: number) => (u16(b, at) | (u16(b, at + 2) << 16)) >>> 0;
const bcd = (n: number) => ((Math.floor(n / 10) % 10) << 4) | (n % 10);

/** What a `.VMI` says of its `.VMS`. */
export interface VmiInfo {
    /** the file's name on the VMU (12 bytes, as the VMI holds it) */
    name: Uint8Array;
    /** the name as text, for messages */
    label: string;
    sizeBytes: number;
    copyProtected: boolean;
    /** the directory entry's time: century, year, month, day, hour, minute, second, weekday (BCD) */
    time: Uint8Array;
}

const nameLabel = (name: Uint8Array) =>
    String.fromCharCode(...name)
        .replace(/[\0 ]+$/, '')
        .replace(/[^\x20-\x7e]/g, '?');

/** Reads a `.VMI`; throws on one that isn't 108 bytes, names no file or describes a game. */
export function parseVmi(vmi: Uint8Array): VmiInfo {
    if (vmi.length !== VMI_BYTES)
        throw new Error(`not a .VMI: ${vmi.length} bytes, not ${VMI_BYTES}`);
    const name = vmi.slice(VMI_NAME, VMI_NAME + NAME_BYTES);
    const label = nameLabel(name);
    if (label === '') throw new Error('not a .VMI: it names no file on the VMU');
    const mode = u16(vmi, VMI_MODE);
    if (mode & MODE_GAME)
        throw new Error(`${label} is a VMU game, which goes at block 0: only data files import`);
    const year = u16(vmi, VMI_DATE);
    const [month, day, hour, minute, second, weekday] = [
        ...vmi.subarray(VMI_DATE + 2, VMI_DATE + 8),
    ];
    const time = Uint8Array.from([
        bcd(Math.floor(year / 100)),
        bcd(year % 100),
        bcd(month!),
        bcd(day!),
        bcd(hour!),
        bcd(minute!),
        bcd(second!),
        /* a VMI counts the weekday from Sunday, a directory entry from Monday */
        bcd((weekday! + 6) % 7),
    ]);
    return {
        name,
        label,
        sizeBytes: u32(vmi, VMI_SIZE),
        copyProtected: (mode & MODE_COPY_PROTECTED) !== 0,
        time,
    };
}

interface CardLayout {
    fat: number;
    dirBlocks: readonly number[];
    userBlocks: number;
}

/* the FAT's entry for block `b` */
const fatAt = (card: Uint8Array, fat: number, b: number) => u16(card, fat * VMU_BLOCK + b * 2);
const setFat = (card: Uint8Array, fat: number, b: number, v: number) =>
    setU16(card, fat * VMU_BLOCK + b * 2, v);

/** A chain's blocks from `first`, checked: every block below `limit`, no loops, ending in
 * FAT_LAST; throws naming `what` otherwise. */
function chain(
    card: Uint8Array,
    fat: number,
    { first, limit, what }: { first: number; limit: number; what: string },
): number[] {
    const out: number[] = [];
    for (let b = first; ;) {
        if (b >= limit || out.includes(b))
            throw new Error(`${what}: its block chain runs to block ${b}, which it can't`);
        out.push(b);
        const next = fatAt(card, fat, b);
        if (next === FAT_LAST) return out;
        b = next;
    }
}

/** The card's layout from its root block; throws on an image that isn't a formatted VMU. */
function readLayout(card: Uint8Array): CardLayout {
    if (card.length !== VMU_BLOCKS * VMU_BLOCK)
        throw new Error(`not a VMU image: ${card.length} bytes, not ${VMU_BLOCKS * VMU_BLOCK}`);
    const root = card.subarray(ROOT_BLOCK * VMU_BLOCK, (ROOT_BLOCK + 1) * VMU_BLOCK);
    if (!root.subarray(0, ROOT_MAGIC_BYTES).every(b => b === ROOT_MAGIC))
        throw new Error("the VMU isn't formatted: its root block doesn't start with 0x55s");
    const fat = u16(root, ROOT_FAT_BLOCK);
    const dirLast = u16(root, ROOT_DIR_BLOCK);
    const dirSize = u16(root, ROOT_DIR_SIZE);
    const userBlocks = u16(root, ROOT_USER_BLOCKS);
    if (u16(root, ROOT_FAT_SIZE) !== 1 || fat >= VMU_BLOCKS || userBlocks > dirLast - dirSize + 1)
        throw new Error(
            `the VMU's root block doesn't add up (FAT at ${fat}, directory ${dirLast} for ${dirSize}, ${userBlocks} user blocks)`,
        );
    const dirBlocks = chain(card, fat, {
        first: dirLast,
        limit: VMU_BLOCKS,
        what: 'the VMU directory',
    });
    if (dirBlocks.length !== dirSize)
        throw new Error(
            `the VMU directory chains ${dirBlocks.length} blocks, its root says ${dirSize}`,
        );
    return { fat, dirBlocks, userBlocks };
}

/* each directory entry's byte offset in the card, in the directory's order */
const entryOffsets = (layout: CardLayout) =>
    layout.dirBlocks.flatMap(b =>
        Array.from({ length: VMU_BLOCK / DIR_ENTRY }, (_, i) => b * VMU_BLOCK + i * DIR_ENTRY),
    );

const sameName = (card: Uint8Array, at: number, name: Uint8Array) =>
    name.every((c, i) => card[at + ENTRY_NAME + i] === c);

/** The data files on a card that checks, as names with their sizes in blocks. */
export function listVmuFiles(card: Uint8Array): { name: string; blocks: number }[] {
    const layout = readLayout(card);
    return entryOffsets(layout)
        .filter(at => card[at + ENTRY_TYPE] !== TYPE_NONE)
        .map(at => ({
            name: nameLabel(card.subarray(at + ENTRY_NAME, at + ENTRY_NAME + NAME_BYTES)),
            blocks: u16(card, at + ENTRY_SIZE),
        }));
}

/** Frees the blocks of the card's file named as `vmi` names it, after checking its chain;
 * returns its directory entry's offset, or undefined when there's none. Throws on a game of
 * that name, two files of it, or a chain that doesn't check. */
function freeSameName(card: Uint8Array, layout: CardLayout, vmi: VmiInfo): number | undefined {
    const { fat, userBlocks } = layout;
    const named = entryOffsets(layout).filter(
        at => card[at + ENTRY_TYPE] !== TYPE_NONE && sameName(card, at, vmi.name),
    );
    if (named.length > 1)
        throw new Error(`the VMU holds ${named.length} files named ${vmi.label}: not choosing one`);
    const old = named[0];
    if (old === undefined) return undefined;
    if (card[old + ENTRY_TYPE] === TYPE_GAME)
        throw new Error(`${vmi.label} on the VMU is a game, not a save: not replacing it`);
    const blocks = chain(card, fat, {
        first: u16(card, old + ENTRY_FIRST),
        limit: userBlocks,
        what: `${vmi.label} on the VMU`,
    });
    if (blocks.length !== u16(card, old + ENTRY_SIZE))
        throw new Error(
            `${vmi.label} on the VMU: its chain holds ${blocks.length} blocks, its entry says ${u16(card, old + ENTRY_SIZE)}`,
        );
    for (const b of blocks) setFat(card, fat, b, FAT_FREE);
    return old;
}

/**
 * The card with the `.VMS` on it as the `.VMI` names it, replacing a file of the same name.
 * Throws on a card or pair that doesn't check, and when the card has no room.
 */
export function putVmsOnCard(
    cardIn: Uint8Array,
    vmiBytes: Uint8Array,
    vms: Uint8Array,
): { card: Uint8Array; replaced: boolean; name: string } {
    const vmi = parseVmi(vmiBytes);
    if (vms.length !== vmi.sizeBytes || vms.length === 0 || vms.length % VMU_BLOCK !== 0)
        throw new Error(
            `${vmi.label}: the .VMS holds ${vms.length} bytes, its .VMI says ${vmi.sizeBytes} (whole ${VMU_BLOCK}-byte blocks)`,
        );
    const card = Uint8Array.from(cardIn);
    const layout = readLayout(card);
    const { fat, userBlocks } = layout;
    const entries = entryOffsets(layout);
    const old = freeSameName(card, layout, vmi);
    const at = old ?? entries.find(e => card[e + ENTRY_TYPE] === TYPE_NONE);
    if (at === undefined) throw new Error(`the VMU's directory is full: no entry for ${vmi.label}`);
    const need = vms.length / VMU_BLOCK;
    const free: number[] = [];
    for (let b = userBlocks - 1; b >= 0 && free.length < need; b--)
        if (fatAt(card, fat, b) === FAT_FREE) free.push(b);
    if (free.length < need)
        throw new Error(`the VMU has ${free.length} free blocks, ${vmi.label} needs ${need}`);
    free.forEach((b, i) => {
        card.set(vms.subarray(i * VMU_BLOCK, (i + 1) * VMU_BLOCK), b * VMU_BLOCK);
        setFat(card, fat, b, i === need - 1 ? FAT_LAST : free[i + 1]!);
    });
    card.fill(0, at, at + DIR_ENTRY);
    card[at + ENTRY_TYPE] = TYPE_DATA;
    card[at + ENTRY_COPY] = vmi.copyProtected ? COPY_PROTECTED : 0;
    setU16(card, at + ENTRY_FIRST, free[0]!);
    card.set(vmi.name, at + ENTRY_NAME);
    card.set(vmi.time, at + ENTRY_TIME);
    setU16(card, at + ENTRY_SIZE, need);
    setU16(card, at + ENTRY_HEADER, 0);
    return { card, replaced: old !== undefined, name: vmi.label };
}
