import { Bytes } from '@gameslate/sdk';
import type { GameMemory } from '@gameslate/sdk/plugin';
import { describe, expect, it } from 'vitest';
import { TWOSHIP_CONTROL_4_0_2, TWOSHIP_OFFSETS_4_0_2 } from './offsets.js';
import { MM_N64_CONTROL, MM_N64_OFFSETS, MM_N64_SYMBOLS } from './offsets-n64.js';
import { twoShipPlugin } from './source.js';
import { mmN64Plugin } from './source-n64.js';

/*
 * Both Majora's Mask builds against synthetic memory laid out at their own offsets: 2 Ship 2
 * Harkinian on PC (little-endian, 8-byte pointers, symbols) and the N64 cartridge (big-endian,
 * 4-byte guest addresses). One gameplay scene, read the same through either.
 */

const RAM_BYTES = 8 * 1024 * 1024;

/** A memory with the save, a PlayState and Link written at a build's offsets. */
function memoryOf(build: {
    bigEndian: boolean;
    pointerBytes: 4 | 8;
    base: number;
    save: number;
    play: number;
    link: number;
    playPtrAt: number;
    offsets: typeof TWOSHIP_OFFSETS_4_0_2 | typeof MM_N64_OFFSETS;
    stateMain?: { at: number; value: number };
    symbols?: Record<string, bigint>;
}): GameMemory {
    const ram = new Uint8Array(RAM_BYTES);
    const v = new DataView(ram.buffer);
    const le = !build.bigEndian;
    const at = (address: number) => address - build.base;
    const ptr = (where: number, value: number) =>
        build.pointerBytes === 4
            ? v.setUint32(at(where), value, le)
            : v.setBigUint64(at(where), BigInt(value), le);
    const { save: s, play: p, actor: a } = build.offsets;
    ram.set(new TextEncoder().encode('ZELDA3'), at(build.save) + s.newf);
    v.setInt16(at(build.save) + s.healthCapacity, 0x60, le);
    v.setInt16(at(build.save) + s.health, 0x30, le);
    v.setInt16(at(build.save) + s.rupees, 123, le);
    v.setInt32(at(build.save) + s.day, 2, le);
    v.setInt32(at(build.save) + s.isNight, 1, le);
    ram[at(build.save) + s.playerForm] = 4;
    /* a chest opened in South Clock Town this cycle */
    v.setUint32(at(build.save) + s.cycleSceneFlags + 0x6f * s.cycleSceneStride, 0b100, le);
    ptr(build.playPtrAt, build.play);
    if (build.stateMain)
        v.setUint32(at(build.play) + build.stateMain.at, build.stateMain.value, le);
    v.setUint32(at(build.play) + p.stateFrames, 500, le);
    v.setInt16(at(build.play) + p.sceneId, 0x6f, le);
    v.setInt8(at(build.play) + p.curRoomNum, 1);
    ptr(build.play + p.playerActorFirst, build.link);
    v.setFloat32(at(build.link) + a.worldPos, 100, le);
    v.setFloat32(at(build.link) + a.worldPos + 8, -200, le);
    return {
        buildId: null,
        commandLine: [],
        moduleBase: 0n,
        read: (address, n) => {
            const i = Number(address) - build.base;
            return i >= 0 && i + n <= RAM_BYTES ? new Bytes(ram.slice(i, i + n)) : null;
        },
        isValidRange: (address, n) =>
            Number(address) >= build.base && Number(address) - build.base + n <= RAM_BYTES,
        resolveSymbol: name => build.symbols?.[name] ?? null,
        refreshMappings: () => undefined,
    };
}

const PC_BASE = 0x5550_0000_0000;
const pc = () =>
    memoryOf({
        bigEndian: false,
        pointerBytes: 8,
        base: PC_BASE,
        save: PC_BASE + 0x1000,
        play: PC_BASE + 0x40_0000,
        link: PC_BASE + 0x60_0000,
        playPtrAt: PC_BASE + 0x100,
        offsets: TWOSHIP_OFFSETS_4_0_2,
        symbols: { gSaveContext: BigInt(PC_BASE + 0x1000), gPlayState: BigInt(PC_BASE + 0x100) },
    });

const N64_BASE = 0x8000_0000;
const n64 = (main: number) =>
    memoryOf({
        bigEndian: true,
        pointerBytes: 4,
        base: N64_BASE,
        save: Number(MM_N64_SYMBOLS.gSaveContext),
        play: 0x8030_0000,
        link: 0x8038_0000,
        playPtrAt: Number(MM_N64_SYMBOLS.sCamPlayState),
        offsets: MM_N64_OFFSETS,
        stateMain: { at: MM_N64_OFFSETS.play.stateMain, value: main },
    });

describe("Majora's Mask builds", () => {
    it.each([
        ['2 Ship 2 Harkinian on PC', () => twoShipPlugin.createSession(pc())],
        ['the N64 cartridge', () => mmN64Plugin.createSession(n64(MM_N64_SYMBOLS.Play_Main))],
    ])('%s: reads the save, the scene, its flags and Link', (_, session) => {
        const state = session()?.poll();
        expect(state?.locationId).toBe('south_clock_town');
        expect(state?.difficulty).toBe('night_2');
        expect(state?.counters).toMatchObject({ rupees: 123 });
        expect(state?.position).toMatchObject({ x: 100, z: -200, roomId: 1 });
        expect(state?.variant).toBe('vanilla');
        /* the save's tail (cycle flags, after the gap): the chest opened this cycle */
        expect(state?.stats).toMatchObject({ chestFlags: 0b100 });
    });

    it('ignores the N64 PlayState pointer once gameplay has ended (another state runs it)', () => {
        const state = mmN64Plugin.createSession(n64(0x80012345))?.poll();
        expect(state?.position).toBeNull();
        expect(state?.locationId).not.toBe('south_clock_town');
    });

    /* What Player_InBlockingCsMode reads, in each build: a scripted scene and a transition. */
    it.each([
        {
            build: 'N64',
            control: MM_N64_CONTROL,
            memoryOf: () => n64(MM_N64_SYMBOLS.Play_Main),
            link: 0x80380000,
            play: 0x80300000,
            plugin: mmN64Plugin,
        },
        {
            build: 'PC',
            control: TWOSHIP_CONTROL_4_0_2,
            memoryOf: pc,
            link: PC_BASE + 0x60_0000,
            play: PC_BASE + 0x40_0000,
            plugin: twoShipPlugin,
        },
    ])(
        "$build: reads the player's control the way the game does",
        ({ control, memoryOf, link, play, plugin }) => {
            const cases: Array<[number, number, string]> = [
                [0, 0, 'in_stage'],
                [link + control.player.csAction, 7, 'cutscene'],
                [play + control.play.transitionMode, 3, 'loading'],
            ];
            for (const [address, value, phase] of cases) {
                const memory = memoryOf();
                const read = memory.read.bind(memory);
                const patched = {
                    ...memory,
                    read: (at: bigint, n: number) => {
                        const buf = read(at, n);
                        const off = address - Number(at);
                        if (buf && address && off >= 0 && off < n) buf.data[off] = value;
                        return buf;
                    },
                };
                expect(plugin.createSession(patched)?.poll()?.phase).toBe(phase);
            }
        },
    );
});
