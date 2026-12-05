import type { GamePlugin } from '@gameslate/sdk/plugin';
import { MIN_HEAP_POINTER, PC_X64, readPtrAt } from '../zelda/live.js';
import { createOotSession, type OotBuild } from './oot-reader.js';
import { SOH_CONTROL_9_1_2, SOH_OFFSETS_9_1_2 as O, SOH_SUPPORTED_BUILDS } from './offsets.js';

const SOH_9_1_2: OotBuild = {
    save: O.save,
    play: O.play,
    actor: { ...O.actor, bytes: 0x170, platform: PC_X64 },
    saveBytes: 0x1430,
    playBytes: 0x21100,
    control: SOH_CONTROL_9_1_2,
};

export const shipOfHarkinianPlugin: GamePlugin = {
    gameId: 'ship-of-harkinian',
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    supportedBuildIds: SOH_SUPPORTED_BUILDS,
    executableHints: ['soh.elf'],

    createSession(reader) {
        const saveAt = reader.resolveSymbol('gSaveContext');
        const playPtrAt = reader.resolveSymbol('gPlayState');
        if (!saveAt || !playPtrAt) return null;
        return createOotSession(reader, SOH_9_1_2, {
            saveAt,
            playState() {
                const play = readPtrAt(reader, playPtrAt, PC_X64);
                return play > MIN_HEAP_POINTER && reader.isValidRange(play, SOH_9_1_2.playBytes)
                    ? play
                    : null;
            },
            /* SoH's own field: vanilla, Master Quest or randomizer */
            questId: () => reader.read(saveAt + BigInt(O.save.shipQuestId), 1)?.readUInt8(0) ?? 0,
        });
    },
};
