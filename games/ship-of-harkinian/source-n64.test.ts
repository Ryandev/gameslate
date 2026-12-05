import { Bytes } from '@gameslate/sdk';
import type { GameMemory } from '@gameslate/sdk/plugin';
import { describe, expect, it } from 'vitest';
import { OOT_N64_CONTROL as C, OOT_N64_OFFSETS as O, OOT_N64_SYMBOLS as S } from './offsets-n64.js';
import { ootN64Plugin } from './source-n64.js';

/*
 * The N64 reader against a synthetic console memory (big-endian, guest addresses), laid out at
 * the probe's offsets: a loaded file, and gameplay running or not.
 */

const RAM_BYTES = 8 * 1024 * 1024;
const PLAY = 0x80200000;
const LINK = 0x80300000;

function console64() {
    const ram = new Uint8Array(RAM_BYTES);
    const v = new DataView(ram.buffer);
    const phys = (a: number | bigint) => Number(BigInt(a) & 0x1fffffffn);
    const memory: GameMemory = {
        buildId: 'CZLE.2',
        commandLine: [],
        moduleBase: 0n,
        read: (address, n) => {
            const at = phys(address);
            return at + n <= RAM_BYTES ? new Bytes(ram.slice(at, at + n)) : null;
        },
        isValidRange: (address, n) => address >= 0x80000000n && phys(address) + n <= RAM_BYTES,
        resolveSymbol: () => null,
        refreshMappings: () => undefined,
    };
    const save = phys(S.gSaveContext);
    ram.set(new TextEncoder().encode('ZELDAZ'), save + O.save.newf);
    v.setInt16(save + O.save.healthCapacity, 0x60);
    v.setInt16(save + O.save.health, 0x30);
    v.setInt16(save + O.save.rupees, 123);
    v.setInt16(save + O.save.savedSceneNum, 0x51);
    v.setInt32(save + O.save.linkAge, 1);
    return { ram, v, memory, phys };
}

/* Gameplay in Kokiri Forest with Link at (100, 0, -200); `main` is what GameState.main holds. */
function startGameplay(c: ReturnType<typeof console64>, main: number) {
    const { v, phys } = c;
    v.setUint32(phys(S.cameraPlayState), PLAY);
    v.setUint32(phys(PLAY) + O.play.stateMain, main);
    v.setUint32(phys(PLAY) + O.play.stateFrames, 500);
    v.setInt16(phys(PLAY) + O.play.sceneNum, 0x55);
    v.setInt8(phys(PLAY) + O.play.curRoomNum, 2);
    v.setUint32(phys(PLAY) + O.play.playerActorHead, LINK);
    v.setFloat32(phys(LINK) + O.actor.worldPos, 100);
    v.setFloat32(phys(LINK) + O.actor.worldPos + 8, -200);
}

describe('Ocarina of Time on the N64', () => {
    it('reads the save big-endian, and the scene and Link while gameplay runs', () => {
        const c = console64();
        startGameplay(c, S.Play_Main);
        const state = ootN64Plugin.createSession(c.memory)?.poll();
        expect(state?.locationId).toBe('kokiri_forest');
        expect(state?.counters).toMatchObject({ rupees: 123, healthPct: 50 });
        expect(state?.position).toMatchObject({ x: 100, z: -200, roomId: 2 });
        expect(state?.variant).toBe('vanilla');
    });

    it('ignores the PlayState pointer once gameplay has ended (another state runs it)', () => {
        const c = console64();
        startGameplay(c, 0x80012345);
        const state = ootN64Plugin.createSession(c.memory)?.poll();
        expect(state?.position).toBeNull();
        expect(state?.locationId).not.toBe('kokiri_forest');
    });

    /* Live, 2026-11-30: Link's house in the opening's scene setup, Link in control. */
    it("follows Link's control rather than the scene setup", () => {
        const c = console64();
        startGameplay(c, S.Play_Main);
        c.v.setInt32(c.phys(S.gSaveContext) + O.save.sceneSetupIndex, 4);
        expect(ootN64Plugin.createSession(c.memory)?.poll()?.phase).toBe('in_stage');
        c.ram[c.phys(LINK) + C.player.csAction] = 7;
        expect(ootN64Plugin.createSession(c.memory)?.poll()?.phase).toBe('cutscene');
        c.ram[c.phys(LINK) + C.player.csAction] = 0;
        c.ram[c.phys(PLAY) + C.play.transitionTrigger] = C.transTriggerStart;
        expect(ootN64Plugin.createSession(c.memory)?.poll()?.phase).toBe('loading');
    });
});
