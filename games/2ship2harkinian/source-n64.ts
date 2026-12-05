import type { GamePlugin } from '@gameslate/sdk/plugin';
import { N64, readPtrAt } from '../zelda/live.js';
import { createMmSession, type MmBuild } from './mm-reader.js';
import {
    MM_N64_ACTOR_BYTES,
    MM_N64_CONTROL,
    MM_N64_OFFSETS as O,
    MM_N64_PLAY_BYTES,
    MM_N64_SAVE_BYTES,
    MM_N64_SUPPORTED_BUILDS,
    MM_N64_SYMBOLS as S,
} from './offsets-n64.js';

/*
 * Majora's Mask on an N64 emulator. The core finds the console's RAM and hands over guest
 * addresses (0x80…) in big-endian order; the game is the same as 2 Ship 2 Harkinian's, so it
 * reports as that game and shares its pack (catalogue, maps, schedules).
 */

const MM_N64_US: MmBuild = {
    save: O.save,
    play: O.play,
    actor: { ...O.actor, bytes: MM_N64_ACTOR_BYTES, platform: N64 },
    saveHeadBytes: O.save.fileNum,
    saveTailBytes: MM_N64_SAVE_BYTES - O.save.fileNum,
    playBytes: MM_N64_PLAY_BYTES,
    control: MM_N64_CONTROL,
};

/* the cartridge has no randomizer saves */
const VANILLA = 0;

export const mmN64Plugin: GamePlugin = {
    gameId: '2ship2harkinian',
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    supportedBuildIds: MM_N64_SUPPORTED_BUILDS,
    /* found by its ROM on an emulator's command line, not by an executable */
    executableHints: [],

    createSession(reader) {
        return createMmSession(reader, MM_N64_US, {
            saveAt: S.gSaveContext,
            playState() {
                const play = readPtrAt(reader, S.sCamPlayState, N64);
                if (!reader.isValidRange(play, MM_N64_PLAY_BYTES)) return null;
                /* the pointer outlives the PlayState: trust it only while Play_Main runs it */
                const main = reader.read(play + BigInt(O.play.stateMain), 4)?.readUInt32BE(0);
                return main === S.Play_Main ? play : null;
            },
            saveType: () => VANILLA,
        });
    },
};
