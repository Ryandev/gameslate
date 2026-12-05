import type { GamePlugin } from '@gameslate/sdk/plugin';
import { MIN_HEAP_POINTER, PC_X64, readPtrAt } from '../zelda/live.js';
import { createMmSession, type MmBuild } from './mm-reader.js';
import {
    TWOSHIP_CONTROL_4_0_2,
    TWOSHIP_OFFSETS_4_0_2 as O,
    TWOSHIP_PLAY_BYTES_4_0_2,
    TWOSHIP_SUPPORTED_BUILDS,
} from './offsets.js';

/* 2 Ship 2 Harkinian on Linux x64: its own symbols say where the save and PlayState are. */

const TWOSHIP_4_0_2: MmBuild = {
    save: O.save,
    play: O.play,
    actor: { ...O.actor, bytes: 0x178, platform: PC_X64 },
    /* the save proper, then the tail from fileNum, skipping the large gap between them */
    saveHeadBytes: 0x1040,
    saveTailBytes: 0x1260,
    playBytes: TWOSHIP_PLAY_BYTES_4_0_2,
    control: TWOSHIP_CONTROL_4_0_2,
};

export const twoShipPlugin: GamePlugin = {
    gameId: '2ship2harkinian',
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    supportedBuildIds: TWOSHIP_SUPPORTED_BUILDS,
    executableHints: ['2s2h.elf'],
    wrapperMayOmitStats: ['clockMinutes', 'owlFlags'],

    createSession(reader) {
        const saveAt = reader.resolveSymbol('gSaveContext');
        const playPtrAt = reader.resolveSymbol('gPlayState');
        if (!saveAt || !playPtrAt) return null;
        return createMmSession(reader, TWOSHIP_4_0_2, {
            saveAt,
            playState() {
                const play = readPtrAt(reader, playPtrAt, PC_X64);
                return play > MIN_HEAP_POINTER && reader.isValidRange(play, TWOSHIP_4_0_2.playBytes)
                    ? play
                    : null;
            },
            saveType: head => head.readInt32LE(O.save.saveType),
        });
    },
};
