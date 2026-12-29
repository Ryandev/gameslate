import type { GameState } from '@gameslate/sdk';
import {
    NetcmdUnansweredError,
    RamNotFoundError,
    type ConsoleImage,
    type ConsoleMemory,
    type NetcmdMemory,
    type OpenTry,
    type Platform,
    type ProcessEntry,
} from '@gameslate/sources';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import type { GameSlateDaemon } from '../server.js';
import { readerDaemon, writeAllow } from '../testing/consent.js';
import { NetcmdAttach } from './netcmd-attach.js';
import { PROCESS_LOOK_MS, ProcessAttach, type EmulatorAccess } from './process-attach.js';
import { ReadingBlocks } from './reading-blocks.js';

/* SETTINGS-120: the Windows emulator reader and RetroArch's network commands ask the first-time
 * question before anything of the game is read, on the daemon's own desk and answers file. Every
 * test runs over both readers, with a real daemon (not started). `touched` counts what the player
 * is asked about: an emulator opened for reading, or a memory command sent to RetroArch. */

const BUILD = { id: 'SLUS-00001.0badf00d', name: 'SLUS-00001 (Game)' };
const ADDED = { id: 'SLUS-00002.0badf00d', name: 'SLUS-00002 (Game, disc 2)' };
const DISC = '/home/user/Games/PSX/game.cue';
const EXE = 'duckstation-qt-x64-ReleaseLTCG.exe';
const NEVER = 'Not read: you chose Never for Game with Demo plugin.';

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-emu-ask-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const source = (): PinnedSource => ({
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: new Map([[BUILD.id, { region: 'US' }]]),
    executableHints: [],
    createSession: () => ({
        poll: () => ({ locationId: 'a', position: null }) as GameState,
        close: () => {},
    }),
    pins: new Map([[BUILD.id, { kind: 'unsaid' }]]),
});

const memoryOf = (): ConsoleMemory => ({
    buildId: BUILD.id,
    commandLine: [DISC],
    moduleBase: 0n,
    byteOrder: 'little',
    read: () => null,
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => {},
});

function platformWith(over: Pick<ConsoleImage, 'attach' | 'attachOverNetcmd'>): Platform {
    const platform: Platform = {
        id: 'test',
        label: 'Test console',
        identify: args => (args[0] === DISC ? image : null),
        ownsBuildId: () => true,
    };
    const image: ConsoleImage = {
        platform,
        buildId: BUILD.id,
        path: DISC,
        sha1: () => Promise.resolve('0'),
        withRamAnchor: () => image,
        unverifiedRevision: () => null,
        ...over,
    };
    return platform;
}

interface Rig {
    daemon: GameSlateDaemon;
    /** the plugin updates: it lists these builds now */
    update(builds: { id: string; name: string }[]): void;
    attach: ProcessAttach | NetcmdAttach;
    /** one look, or one sample while it streams */
    tick(): Promise<void>;
    /** emulators opened, or memory commands sent */
    touched(): number;
    /** what is held open now */
    held(): number;
    /** the emulator closes, and the reader sees it */
    exit(): Promise<void>;
    /** another start of it */
    restart(): void;
    /** the emulator holds something else than the disc's game */
    holdsOther(): void;
}

function processRig(): Rig {
    const { daemon, update } = readerDaemon(dir, [BUILD]);
    let entries: ProcessEntry[] = [{ pid: 41, parentPid: 1, exeName: EXE }];
    let startTime = 1;
    let other = false;
    let touched = 0;
    let held = 0;
    let clock = 0;
    const emulators: EmulatorAccess = {
        list: () => entries,
        identify: e => ({ startTime: String(startTime), path: `C:\\Emulators\\${e.exeName}` }),
        refusalText: () => 'refused',
        open: entry => {
            touched++;
            held++;
            return {
                pid: entry.pid,
                regions: () => [],
                read: () => null,
                running: () => entries.length > 0,
                close: () => void held--,
            };
        },
    };
    const attach = new ProcessAttach(daemon, daemon.consent, [source()], {
        disc: () => ({ path: DISC }),
        hashes: new ImageHashes({ file: null, log: () => {} }),
        emulators,
        log: () => {},
        now: () => clock,
        platforms: [
            platformWith({
                attach: () => {
                    if (other) throw new RamNotFoundError('not there');
                    return memoryOf();
                },
            }),
        ],
    });
    daemon.onUnread(gameId => attach.unread(gameId));
    const tick = () => {
        clock += PROCESS_LOOK_MS;
        attach.tick();
        return Promise.resolve();
    };
    return {
        daemon,
        update,
        attach,
        tick,
        touched: () => touched,
        held: () => held,
        exit: () => {
            entries = [];
            return tick();
        },
        restart: () => {
            startTime++;
            entries = [{ pid: 41, parentPid: 1, exeName: EXE }];
        },
        holdsOther: () => void (other = true),
    };
}

function netcmdRig(): Rig {
    const { daemon, update } = readerDaemon(dir, [BUILD]);
    let running = true;
    let other = false;
    let touched = 0;
    let held = 0;
    let clock = 0;
    const memory = (): NetcmdMemory => ({
        ...memoryOf(),
        sample: poll =>
            running
                ? Promise.resolve(poll())
                : Promise.reject(new NetcmdUnansweredError('no reply')),
        close: () => void held--,
    });
    const attach = new NetcmdAttach(daemon, daemon.consent, [source()], {
        settings: { disc: DISC, port: 55355 },
        hashes: new ImageHashes({ file: null, log: () => {} }),
        log: () => {},
        now: () => clock,
        open: () =>
            Promise.resolve({
                version: () => Promise.resolve(running ? '1.22.2' : null),
                close: () => {},
            } as unknown as Awaited<ReturnType<OpenTry>>),
        platforms: [
            platformWith({
                attach: () => null,
                attachOverNetcmd: () => {
                    touched++;
                    if (other) return Promise.resolve(null);
                    held++;
                    return Promise.resolve(memory());
                },
            }),
        ],
        exposure: () => Promise.resolve('loopback'),
    });
    daemon.onUnread(gameId => attach.unread(gameId));
    const tick = async () => {
        clock += 2000;
        await attach.tick();
    };
    return {
        daemon,
        update,
        attach,
        tick,
        touched: () => touched,
        held: () => held,
        exit: async () => {
            running = false;
            for (let i = 0; i < 3; i++) await tick();
        },
        restart: () => void (running = true),
        holdsOther: () => void (other = true),
    };
}

const shown = (daemon: GameSlateDaemon) => daemon.consent.stateFor({ canChange: true });
function answer(daemon: GameSlateDaemon, given: 'allow' | 'never' | 'not-now'): void {
    const [prompt] = shown(daemon).prompts;
    if (!prompt) throw new Error('nothing is asked');
    expect(daemon.consent.answer(prompt.promptId, given)).toBeNull();
}
/* the player allowed it, and the game streams */
async function playing(rig: Rig): Promise<void> {
    await rig.tick();
    answer(rig.daemon, 'allow');
    await rig.tick();
    await rig.tick();
    expect(rig.daemon.activeGame()).toBe('g');
    expect(rig.held()).toBe(1);
}
function setBlocked(daemon: GameSlateDaemon, blocked: boolean): void {
    new ReadingBlocks(dir, () => {}).setGame('g', blocked, true);
    daemon.consent.refresh();
}
/* the line the screens are left with: a clear that names a line takes down only that one */
const onScreen = (said: readonly (readonly [string | null, string?, ...unknown[]])[]) =>
    said.reduce<string | null>(
        (now, [line, onlyIf]) => (onlyIf === undefined || onlyIf === now ? line : now),
        null,
    );
/* nothing opened, nothing asked of the game, nothing on the screens */
async function readsNothing(rig: Rig): Promise<void> {
    const before = rig.touched();
    for (let i = 0; i < 4; i++) await rig.tick();
    expect(rig.touched()).toBe(before);
    expect(rig.held()).toBe(0);
    expect(rig.daemon.activeGame()).toBeNull();
    expect(rig.daemon.readingNow.list()).toEqual([]);
}

const READERS = [
    {
        reader: "the emulator's memory",
        rigOf: processRig,
        program: { name: EXE, pid: 41 },
        file: `…/${EXE}`,
        kinds: ['outside-game-folders'],
        how: "emulator's memory",
    },
    {
        reader: "RetroArch's network commands",
        rigOf: netcmdRig,
        program: { name: 'RetroArch', pid: null },
        file: null,
        kinds: ['path-unseen', 'found-running'],
        how: "through RetroArch's network commands",
    },
] as const;

describe.each(READERS)('SETTINGS-120: $reader', ({ rigOf, program, how, kinds }) => {
    it('SETTINGS-120: asks with the emulator as the program and the disc as the build, and reads nothing until the answer', async () => {
        const rig = rigOf();
        await readsNothing(rig);
        const { prompts, reading } = shown(rig.daemon);
        expect(prompts).toHaveLength(1);
        expect(prompts[0]).toMatchObject({
            kind: 'first',
            game: { id: 'g', name: 'Game' },
            program,
            build: { id: BUILD.id, name: BUILD.name },
            started: 'found-running',
            canAnswer: true,
        });
        expect(prompts[0]?.warnings.map(w => w.kind)).toEqual(kinds);
        expect(reading).toEqual([]);
        expect(rig.touched()).toBe(0);
    });

    it('SETTINGS-120: Allow streams the game, and is kept: the next start is read with no question', async () => {
        const rig = rigOf();
        await playing(rig);
        expect(rig.daemon.readingNow.list()).toMatchObject([
            { gameId: 'g', program: program.name, pid: program.pid, buildId: BUILD.id, how },
        ]);
        await rig.exit();
        expect(rig.daemon.activeGame()).toBeNull();
        rig.restart();
        await rig.tick();
        await rig.tick();
        expect(shown(rig.daemon).prompts).toEqual([]);
        expect(rig.daemon.activeGame()).toBe('g');
    });

    it('SETTINGS-120, SETTINGS-108: Never opens nothing, says so, and is not asked again at the next start', async () => {
        const rig = rigOf();
        const said = vi.spyOn(rig.daemon, 'reportUnsupported');
        await rig.tick();
        answer(rig.daemon, 'never');
        await readsNothing(rig);
        expect(said).toHaveBeenCalledWith(NEVER, undefined);
        await rig.exit();
        expect(said).toHaveBeenLastCalledWith(null, NEVER);
        rig.restart();
        await readsNothing(rig);
        expect(rig.touched()).toBe(0);
        expect(shown(rig.daemon).prompts).toEqual([]);
    });

    it('SETTINGS-120, SETTINGS-108: Not now opens nothing while that emulator runs, and asks again at its next start', async () => {
        const rig = rigOf();
        await rig.tick();
        answer(rig.daemon, 'not-now');
        await readsNothing(rig);
        expect(shown(rig.daemon).prompts).toEqual([]);
        expect(shown(rig.daemon).waiting).toHaveLength(1);
        await rig.exit();
        rig.restart();
        await readsNothing(rig);
        expect(shown(rig.daemon).prompts).toHaveLength(1);
        expect(rig.touched()).toBe(0);
    });

    it('SETTINGS-120, SETTINGS-117: a blocked game is neither asked about nor opened, whatever was answered', async () => {
        const rig = rigOf();
        setBlocked(rig.daemon, true);
        await readsNothing(rig);
        expect(shown(rig.daemon).prompts).toEqual([]);
        writeAllow(dir, 'g', [BUILD.id]);
        await readsNothing(rig);
        expect(rig.touched()).toBe(0);
        setBlocked(rig.daemon, false);
        await rig.tick();
        await rig.tick();
        expect(rig.daemon.activeGame()).toBe('g');
    });

    it.each([
        ['nothing answered', false, 'Not read: Game is blocked in Settings.', 0],
        ['the Allow kept', true, null, 1],
    ])(
        'SETTINGS-120, SETTINGS-75, SETTINGS-117: blocked with %s, as Settings hands it to the reader, it says so and never that the disc is missing',
        async (_what, allowed, line, though) => {
            const rig = rigOf();
            const said = vi.spyOn(rig.daemon, 'reportUnsupported');
            if (allowed) writeAllow(dir, 'g', [BUILD.id]);
            setBlocked(rig.daemon, true);
            rig.attach.setPlugins([], [source()]);
            await readsNothing(rig);
            expect(rig.touched()).toBe(0);
            expect(onScreen(said.mock.calls)).toBe(line);
            expect(shown(rig.daemon).blockedAllowed).toHaveLength(though);
            await rig.exit();
            await rig.tick();
            expect(onScreen(said.mock.calls)).toBeNull();
            expect(shown(rig.daemon).blockedAllowed).toEqual([]);
        },
    );

    it.each([
        ['Block', (d: GameSlateDaemon) => setBlocked(d, true), 0],
        ['Forget answer', (d: GameSlateDaemon) => void d.consent.forget('demo', 'g'), 1],
    ])(
        'SETTINGS-120, SETTINGS-121: %s while it plays closes the memory in that step and ends the live game',
        async (_what, take, questions) => {
            const rig = rigOf();
            await playing(rig);
            take(rig.daemon);
            expect(rig.held()).toBe(0);
            expect(rig.daemon.activeGame()).toBeNull();
            await readsNothing(rig);
            expect(shown(rig.daemon).prompts).toHaveLength(questions);
        },
    );

    it("SETTINGS-120, SETTINGS-113: an update's pause closes the memory, asks about everything, and its Allow reads again", async () => {
        const rig = rigOf();
        await playing(rig);
        rig.update([BUILD, ADDED]);
        expect(rig.held()).toBe(0);
        expect(rig.daemon.activeGame()).toBeNull();
        await readsNothing(rig);
        const [prompt] = shown(rig.daemon).prompts;
        expect(prompt?.kind).toBe('update');
        expect(prompt?.builds.map(b => [b.id, b.isNew])).toEqual([
            [BUILD.id, false],
            [ADDED.id, true],
        ]);
        answer(rig.daemon, 'allow');
        await rig.tick();
        await rig.tick();
        expect(rig.daemon.activeGame()).toBe('g');
    });

    it('SETTINGS-120: an answer changed in the file by hand stops the next sample', async () => {
        const rig = rigOf();
        await playing(rig);
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), '{not json');
        const taken = vi.spyOn(rig.daemon, 'ingestGameState');
        await rig.tick();
        expect(taken).not.toHaveBeenCalled();
        expect(rig.held()).toBe(0);
        await readsNothing(rig);
    });

    it('SETTINGS-120: the question goes with the emulator: an answer after it closed is refused', async () => {
        const rig = rigOf();
        await rig.tick();
        const [prompt] = shown(rig.daemon).prompts;
        await rig.exit();
        expect(shown(rig.daemon).prompts).toEqual([]);
        expect(rig.daemon.consent.answer(prompt?.promptId ?? '', 'allow')).not.toBeNull();
    });

    it('SETTINGS-120, NETCMD-15: a launch wrapper takes the question over, and mid-play no game is said to have stopped', async () => {
        const asking = rigOf();
        await asking.tick();
        asking.attach.wrapperConnected();
        expect(shown(asking.daemon).prompts).toEqual([]);

        const rig = rigOf();
        await playing(rig);
        const stopped = vi.spyOn(rig.daemon, 'ingestGameStopped');
        rig.attach.wrapperConnected();
        expect(rig.held()).toBe(0);
        expect(stopped).not.toHaveBeenCalled();
        expect(rig.daemon.activeGame()).toBe('g');
    });

    it('SETTINGS-120: allowed before, an emulator holding another game is asked about nothing and shows nothing', async () => {
        writeAllow(dir, 'g', [BUILD.id]);
        const rig = rigOf();
        rig.holdsOther();
        await rig.tick();
        await rig.tick();
        expect(rig.touched()).toBeGreaterThan(0);
        expect(shown(rig.daemon)).toMatchObject({ prompts: [], reading: [] });
        expect(rig.daemon.activeGame()).toBeNull();
    });
});

/* the emulator reader alone: several emulators, and the run it opens */
describe("SETTINGS-120: the emulator's memory, which run is asked about", () => {
    const RETRO: ProcessEntry = { pid: 40, parentPid: 1, exeName: 'retroarch.exe' };
    const DUCK: ProcessEntry = { pid: 41, parentPid: 1, exeName: EXE };

    function rig(entries: ProcessEntry[], startTimes: Map<number, string[]> = new Map()) {
        const { daemon } = readerDaemon(dir, [BUILD]);
        const opened: number[] = [];
        const closed: number[] = [];
        let clock = 0;
        const attach = new ProcessAttach(daemon, daemon.consent, [source()], {
            disc: () => ({ path: DISC }),
            hashes: new ImageHashes({ file: null, log: () => {} }),
            emulators: {
                list: () => entries,
                identify: e => ({
                    startTime: startTimes.get(e.pid)?.shift() ?? '1',
                    path: `C:\\Emulators\\${e.exeName}`,
                }),
                refusalText: () => 'refused',
                open: e => {
                    opened.push(e.pid);
                    return {
                        pid: e.pid,
                        regions: () => [],
                        read: () => null,
                        running: () => true,
                        close: () => void closed.push(e.pid),
                    };
                },
            },
            log: () => {},
            now: () => clock,
            platforms: [platformWith({ attach: () => memoryOf() })],
        });
        const tick = () => {
            clock += PROCESS_LOOK_MS;
            attach.tick();
        };
        return { daemon, tick, opened, closed, entries };
    }

    it('SETTINGS-120: two emulators are one question, about the first; when it closes the other is asked about', () => {
        const r = rig([RETRO, DUCK]);
        r.tick();
        const [first] = shown(r.daemon).prompts;
        expect(first?.program).toEqual({ name: 'retroarch.exe', pid: 40 });
        /* listed the other way round, the question stays the one the player is reading */
        r.entries.reverse();
        r.tick();
        expect(shown(r.daemon).prompts.map(p => p.promptId)).toEqual([first?.promptId]);
        r.entries.splice(r.entries.indexOf(RETRO), 1);
        r.tick();
        expect(shown(r.daemon).prompts.map(p => p.program.pid)).toEqual([41]);
        expect(r.opened).toEqual([]);
    });

    it('SETTINGS-120: another emulator started under the same process id between the look and the open is let go unread', () => {
        writeAllow(dir, 'g', [BUILD.id]);
        const r = rig([DUCK], new Map([[41, ['1', '2']]]));
        r.tick();
        expect(r.opened).toEqual([41]);
        expect(r.closed).toEqual([41]);
        expect(r.daemon.readingNow.list()).toEqual([]);
    });
});
