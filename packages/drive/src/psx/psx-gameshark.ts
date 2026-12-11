import type { Cheat } from '../common/cheats.js';
import { parseDeviceList, type CodeDevice, type LineType } from '../common/code-lines.js';

/*
 * PlayStation GameShark / Action Replay / Xploder codes as address leads for `gameslate drive
 * codes`: what each type byte of a `TTAAAAAA VVVV` line means (common/code-lines.ts reads the
 * lines). The address is the low 24 bits of a KSEG0 address (0x80AAAAAA) in the 2 MB main RAM.
 * The types are the PlayStation GameShark's published code types (the device's manual, GSCentral's
 * code type list): facts about the device, no list copied.
 */

const RAM_TYPES: ReadonlyMap<number, LineType> = new Map<number, LineType>([
    [0x30, { kind: 'write', width: 1 }],
    [0x80, { kind: 'write', width: 2 }],
    [0x10, { kind: 'step', by: 'add', width: 2 }],
    [0x11, { kind: 'step', by: 'subtract', width: 2 }],
    [0x20, { kind: 'step', by: 'add', width: 1 }],
    [0x21, { kind: 'step', by: 'subtract', width: 1 }],
    [0xd0, { kind: 'condition', width: 2, compare: '==' }],
    [0xd1, { kind: 'condition', width: 2, compare: '!=' }],
    [0xd2, { kind: 'condition', width: 2, compare: '<' }],
    [0xd3, { kind: 'condition', width: 2, compare: '>' }],
    [0xe0, { kind: 'condition', width: 1, compare: '==' }],
    [0xe1, { kind: 'condition', width: 1, compare: '!=' }],
    [0xe2, { kind: 'condition', width: 1, compare: '<' }],
    [0xe3, { kind: 'condition', width: 1, compare: '>' }],
    /* the master code: every code after it runs while this 16-bit value holds */
    [0xc0, { kind: 'condition', width: 2, compare: '==' }],
]);

const SKIPPED_TYPES: ReadonlyMap<number, string> = new Map([
    [0xc1, 'a delay before the codes start, not data'],
    [0xc2, 'a copy of bytes to the address on the next line, not a value'],
    [0xd4, 'a button combination (joker), not data'],
    [0xd5, 'turns every code on by a button combination, not data'],
    [0xd6, 'turns every code off by a button combination, not data'],
]);

const PSX_GAMESHARK: CodeDevice = {
    ramTypes: RAM_TYPES,
    skippedTypes: SKIPPED_TYPES,
    /* a copy's next line names where it copies to, in a write's form: not a write of its value */
    skipsNext: new Set([0xc2]),
    writeTypes: '30/80',
};

/** A PlayStation GameShark / Action Replay list (parseDeviceList). */
export const parsePsxCheats = (text: string): Cheat[] => parseDeviceList(PSX_GAMESHARK, text);
