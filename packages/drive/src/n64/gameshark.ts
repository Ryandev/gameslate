/*
 * N64 GameShark / Action Replay codes as address leads for `gameslate drive codes`: what each
 * type byte of a `TTAAAAAA VVVV` line means (common/code-lines.ts reads the lines). Enablers and
 * boot patches are listed as skipped. docs/emulator-driving.md, "Leads from cheat codes".
 */

import type { Cheat } from '../common/cheats.js';
import {
    addDeviceLine,
    parseDeviceList,
    type CodeDevice,
    type LineType,
} from '../common/code-lines.js';

/* 0xA0/0xA1 write through KSEG1 (uncached); the same RAM as 0x80 */
const RAM_TYPES: ReadonlyMap<number, LineType> = new Map<number, LineType>([
    [0x80, { kind: 'write', width: 1 }],
    [0x81, { kind: 'write', width: 2 }],
    [0xa0, { kind: 'write', width: 1 }],
    [0xa1, { kind: 'write', width: 2 }],
    [0x88, { kind: 'button-write', width: 1 }],
    [0x89, { kind: 'button-write', width: 2 }],
    [0xd0, { kind: 'condition', width: 1, compare: '==' }],
    [0xd1, { kind: 'condition', width: 2, compare: '==' }],
    [0xd2, { kind: 'condition', width: 1, compare: '!=' }],
    [0xd3, { kind: 'condition', width: 2, compare: '!=' }],
]);

const SKIPPED_TYPES: ReadonlyMap<number, string> = new Map([
    [0xde, "an enabler (the game's entry point), not data"],
    [0xf0, 'a write before boot (usually a code patch)'],
    [0xf1, 'a write before boot (usually a code patch)'],
    [0xee, 'an enabler (Expansion Pak off), not data'],
    [0xff, "an enabler (the GameShark's own store), not data"],
    [0xcc, 'an enabler (exception handler), not data'],
]);

const N64_GAMESHARK: CodeDevice = {
    ramTypes: RAM_TYPES,
    skippedTypes: SKIPPED_TYPES,
    writeTypes: '80/81',
};

/** Files one N64 code line into `cheat` (addDeviceLine); Project64's files use it too. */
export const addCodeLine = (cheat: Cheat, text: string, next: string | undefined) =>
    addDeviceLine(N64_GAMESHARK, cheat, text, next);

/** An N64 GameShark / Action Replay list (parseDeviceList). */
export const parseCheats = (text: string): Cheat[] => parseDeviceList(N64_GAMESHARK, text);
