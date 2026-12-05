import type { GamePlugin } from '@gameslate/sdk/plugin';
import { N64, readPtrAt } from '../zelda/live.js';
import { createOotSession, type OotBuild } from './oot-reader.js';
import {
    OOT_N64_ACTOR_BYTES,
    OOT_N64_CONTROL,
    OOT_N64_OFFSETS as O,
    OOT_N64_PLAY_BYTES,
    OOT_N64_SAVE_BYTES,
    OOT_N64_SUPPORTED_BUILDS,
    OOT_N64_SYMBOLS as S,
} from './offsets-n64.js';

/*
 * Ocarina of Time on an N64 emulator. The core finds the console's RAM and hands over guest
 * addresses (0x80…) in big-endian order; the game is the same as Ship of Harkinian's, so it
 * reports as that game and shares its pack (catalogue, maps, checklist).
 */

const OOT_N64_US_1_2: OotBuild = {
    save: O.save,
    play: O.play,
    actor: { ...O.actor, bytes: OOT_N64_ACTOR_BYTES, platform: N64 },
    saveBytes: OOT_N64_SAVE_BYTES,
    playBytes: OOT_N64_PLAY_BYTES,
    control: OOT_N64_CONTROL,
};

/* the cartridge has no quest switch: Master Quest is a different ROM */
const VANILLA = 0;

export const ootN64Plugin: GamePlugin = {
    gameId: 'ship-of-harkinian',
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    supportedBuildIds: OOT_N64_SUPPORTED_BUILDS,
    /* found by its ROM on an emulator's command line, not by an executable */
    executableHints: [],

    createSession(reader) {
        return createOotSession(reader, OOT_N64_US_1_2, {
            saveAt: S.gSaveContext,
            playState() {
                const play = readPtrAt(reader, S.cameraPlayState, N64);
                if (!reader.isValidRange(play, OOT_N64_PLAY_BYTES)) return null;
                /* the pointer outlives the PlayState: trust it only while Play_Main runs it */
                const main = reader.read(play + BigInt(O.play.stateMain), 4)?.readUInt32BE(0);
                return main === S.Play_Main ? play : null;
            },
            questId: () => VANILLA,
        });
    },
};
