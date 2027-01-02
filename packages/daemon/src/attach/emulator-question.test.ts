import type { GameState } from '@mabelguide/sdk';
import {
    NetcmdUnansweredError,
    RamNotFoundError,
    type ConsoleImage,
    type ConsoleMemory,
    type NetcmdMemory,
    type OpenTry,
    type Platform,
    type ProcessEntry,
} from '@mabelguide/sources';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';
import type { MabelDaemon } from '../server.js';
import { readerDaemon, writeAllow } from '../testing/consent.js';
import { NetcmdAttach } from './netcmd-attach.js';
import type { EmulatorAccess } from './emulator-access.js';
import { PROCESS_LOOK_MS, ProcessAttach } from './process-attach.js';
import { ReadingBlocks } from './reading-blocks.js';
import { FakeOpener } from '../testing/fake-opener.js';
import { windowsHost } from '../game-folders/windows-rule.js';

/* SETTINGS-120: the Windows emulator reader and RetroArch's network commands ask the first-time
 * question before anything of the game is read, on the daemon's own desk and answers file. Every
 * test runs over both readers, with a real daemon (not started). `touched` counts what the player
 * is asked about: an emulator opened for reading, or a memory command sent to RetroArch. */

const BUILD = {
    id: 'SLUS-00001.0badf00d',
    name: 'SLUS-00001 (Game)',
    kind: 'image' as const,
    sha1: IMAGE_SHA1,
};
const ADDED = { id: 'SLUS-00002.0badf00d', name: 'SLUS-00002 (Game, disc 2)' };
const DISC = '/home/user/Games/PSX/game.cue';
const EXE = 'duckstation-qt-x64-ReleaseLTCG.exe';
const NEVER = 'Not read: you chose Never for Game with Demo plugin.';

let dir = '';
/* the plugin's reads of the game's memory */
let polls = 0;
beforeEach(() => {
    polls = 0;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-emu-ask-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const source = (): PinnedSource => ({
    gameId: 'g',
    pluginId: 'p',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: new Map([[BUILD.id, { region: 'US' }]]),
    executableHints: [],
    createSession: () => ({
        poll: () => {
            polls++;
            return { locationId: 'a', position: null } as GameState;
        },
        close: () => {},
    }),
    pins: new Map([[BUILD.id, { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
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

function platformWith(over: Pick<ConsoleImage, 'attach'> & Partial<ConsoleImage>): Platform {
    const platform: Platform = {
        id: 'test',
        label: 'Test console',
        identify: args => (args[0] === DISC ? image : null),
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
    daemon: MabelDaemon;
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
    /** the search for the game's memory goes on, with no answer yet (the emulator reader's) */
    stillSearching?(): void;
    /** the disc goes away, the emulator running on (the emulator reader's) */
    loseDisc?(): void;
    /** RetroArch answers, or doesn't (its reader's) */
    answering?(on: boolean): void;
    /** a file only the readers' gate reads (the agreed-folders record) can't be used, or can */
    damaged(reason: string | null): void;
}

/* the gate's reason: the daemon's own, or a file the desk doesn't read */
function gateOf(control: { gate(): { problem(): string | null } }) {
    let reason: string | null = null;
    return {
        problem: () => reason ?? control.gate().problem(),
        damaged: (why: string | null) => void (reason = why),
    };
}

function processRig(): Rig {
    const { daemon, control, update } = readerDaemon(dir, [BUILD]);
    const gate = gateOf(control);
    let entries: ProcessEntry[] = [{ pid: 41, parentPid: 1, exeName: EXE }];
    let startTime = 1;
    let other = false;
    let searching = false;
    let lost = false;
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
        opener: new FakeOpener(),
        disc: () => (lost ? { notice: 'No disc found.' } : { path: DISC }),
        hashes: new KnownImageHashes(),
        problem: gate.problem,
        emulators,
        log: () => {},
        now: () => clock,
        platforms: [
            platformWith({
                attach: () => {
                    if (other) throw new RamNotFoundError('not there');
                    return searching ? null : memoryOf();
                },
            }),
        ],
    });
    daemon.onUnread(gameId => attach.unread(gameId));
    daemon.onAnswersChanged(() => attach.answersChanged());
    const tick = async () => {
        clock += PROCESS_LOOK_MS;
        await attach.tick();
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
        stillSearching: () => void (searching = true),
        loseDisc: () => void (lost = true),
        damaged: gate.damaged,
    };
}

function netcmdRig(): Rig {
    const { daemon, control, update } = readerDaemon(dir, [BUILD]);
    const gate = gateOf(control);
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
        opener: new FakeOpener(),
        settings: { disc: DISC, port: 55355 },
        problem: gate.problem,
        hashes: new KnownImageHashes(),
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
        answering: on => void (running = on),
        holdsOther: () => void (other = true),
        damaged: gate.damaged,
    };
}

const shown = (daemon: MabelDaemon) => daemon.consent.stateFor({ canChange: true });
function answer(daemon: MabelDaemon, given: 'allow' | 'never' | 'not-now'): void {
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
function setBlocked(daemon: MabelDaemon, blocked: boolean): void {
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
        ['nothing answered', false],
        ['the Allow kept', true],
    ])(
        'SETTINGS-120, SETTINGS-367: a file only the gate reads is damaged, with %s: it gives the reason, asks nothing and waits for nothing',
        async (_what, allowed) => {
            const rig = rigOf();
            const said = vi.spyOn(rig.daemon, 'reportUnsupported');
            if (allowed) writeAllow(dir, 'g', [BUILD.id]);
            rig.damaged('The agreed folders are damaged');
            rig.attach.setPlugins([], [source()]);
            await readsNothing(rig);
            expect(rig.touched()).toBe(0);
            expect(onScreen(said.mock.calls)).toBe(
                'Not read: Game. The agreed folders are damaged.',
            );
            expect(shown(rig.daemon)).toMatchObject({ prompts: [], reading: [] });
        },
    );

    it("SETTINGS-120, SETTINGS-78: a damaged block file with the Allow kept gives the file's reason, not the player's own block", async () => {
        writeAllow(dir, 'g', [BUILD.id]);
        fs.writeFileSync(path.join(dir, 'reading-blocks.json'), '{not json');
        const rig = rigOf();
        const said = vi.spyOn(rig.daemon, 'reportUnsupported');
        rig.attach.setPlugins([], [source()]);
        await readsNothing(rig);
        expect(onScreen(said.mock.calls)).toMatch(/^Not read: Game\. .*(damaged|read)/);
        expect(shown(rig.daemon).blockedAllowed).toEqual([]);
    });

    it('SETTINGS-120, FIRSTRUN-22: just allowed, an emulator found to hold another game is not listed as being read', async () => {
        const rig = rigOf();
        await rig.tick();
        rig.holdsOther();
        answer(rig.daemon, 'allow');
        expect(shown(rig.daemon).reading).toHaveLength(1);
        await rig.tick();
        expect(shown(rig.daemon).reading).toEqual([]);
    });

    it.each([
        [
            'Block',
            (r: Rig) => {
                setBlocked(r.daemon, true);
                expect(r.held()).toBe(0);
                /* and Settings hands the reader the game as a blocked one */
                r.attach.setPlugins([], [source()]);
            },
            0,
        ],
        ['Forget answer', (r: Rig) => void r.daemon.consent.forget('demo', 'g'), 1],
    ])(
        'SETTINGS-120, SETTINGS-121: %s while it plays closes the memory in that step and ends the live game',
        async (_what, take, questions) => {
            const rig = rigOf();
            await playing(rig);
            take(rig);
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
        const before = polls;
        expect(before).toBeGreaterThan(0);
        await rig.tick();
        /* not read once more before the answer is looked at */
        expect(polls).toBe(before);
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

    it.each([
        ['a launch wrapper connecting', (r: Rig) => r.attach.wrapperConnected()],
        ['Forget answer', (r: Rig) => void r.daemon.consent.forget('demo', 'g')],
    ])('REPORTS-25: %s takes the stopped line down with the reading', async (_what, take) => {
        const rig = rigOf();
        await playing(rig);
        rig.daemon.reading.failed(
            {
                source: 'plugin',
                plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
                problem: { kind: 'over-time', gameId: 'g' },
            },
            1,
        );
        expect(rig.daemon.reading.now()).not.toBeNull();
        take(rig);
        expect(rig.daemon.reading.now()).toBeNull();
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

describe("SETTINGS-120: the emulator's memory, while the game is searched for", () => {
    it.each([
        ['Block', (r: Rig) => setBlocked(r.daemon, true)],
        ['Forget answer', (r: Rig) => void r.daemon.consent.forget('demo', 'g')],
        ["an update's pause", (r: Rig) => r.update([BUILD, ADDED])],
        ['a launch wrapper connecting', (r: Rig) => r.attach.wrapperConnected()],
        ['live reading switched off', (r: Rig) => r.attach.setPlugins([])],
    ])(
        'SETTINGS-120, SETTINGS-121: %s during the search closes the emulator in that step',
        async (_what, take) => {
            /* allowed at an earlier start: the player was asked nothing in this one */
            writeAllow(dir, 'g', [BUILD.id]);
            const rig = processRig();
            rig.stillSearching?.();
            await rig.tick();
            expect(rig.held()).toBe(1);
            take(rig);
            expect(rig.held()).toBe(0);
        },
    );

    it('SETTINGS-120: the disc going away while the player is asked takes the question with it', async () => {
        const rig = processRig();
        await rig.tick();
        expect(shown(rig.daemon).prompts).toHaveLength(1);
        rig.loseDisc?.();
        await rig.tick();
        expect(shown(rig.daemon).prompts).toEqual([]);
    });

    it('SETTINGS-120: an answer about nothing to do with the search leaves it going', async () => {
        writeAllow(dir, 'g', [BUILD.id]);
        const rig = processRig();
        rig.stillSearching?.();
        await rig.tick();
        rig.daemon.consent.refresh();
        expect(rig.held()).toBe(1);
        await rig.tick();
        expect(rig.touched()).toBe(1);
    });
});

const wrapperComes = (_a: NetcmdAttach, _p: PinnedSource, daemon: MabelDaemon) =>
    void vi.spyOn(daemon, 'hasIpcBridge').mockReturnValue(true);

/* what changes while RetroArch is being asked */
describe("SETTINGS-120: RetroArch's network commands, while RetroArch is asked", () => {
    async function asked(
        change: (attach: NetcmdAttach, plugin: PinnedSource, daemon: MabelDaemon) => void,
    ) {
        writeAllow(dir, 'g', [BUILD.id]);
        const { daemon } = readerDaemon(dir, [BUILD]);
        const plugin = source();
        const close = vi.fn();
        let give: (m: NetcmdMemory) => void = () => {};
        let attaching = false;
        const attach = new NetcmdAttach(daemon, daemon.consent, [plugin], {
            opener: new FakeOpener(),
            settings: { disc: DISC, port: 55355 },
            hashes: new KnownImageHashes(),
            problem: () => null,
            log: () => {},
            now: () => 2000,
            open: () => Promise.reject(new Error('not asked')),
            platforms: [
                platformWith({
                    attach: () => null,
                    attachOverNetcmd: () =>
                        new Promise(resolve => {
                            attaching = true;
                            give = resolve;
                        }),
                }),
            ],
            exposure: () => Promise.resolve('loopback'),
        });
        const looking = attach.tick();
        /* the plugin is opened first: RetroArch is asked for its memory after */
        await vi.waitFor(() => expect(attaching).toBe(true));
        change(attach, plugin, daemon);
        give({ ...memoryOf(), sample: poll => Promise.resolve(poll()), close });
        await looking;
        return { close, reading: daemon.readingNow.list() };
    }

    it.each([
        ['live reading switched off', (a: NetcmdAttach) => a.setPlugins([])],
        ['the game blocked', (a: NetcmdAttach, p: PinnedSource) => a.setPlugins([], [p])],
        ['the reader closed', (a: NetcmdAttach) => a.close()],
        ['a launch wrapper connecting', wrapperComes],
    ])('SETTINGS-120, NETCMD-13: %s meanwhile: it is let go and not read', async (_w, change) => {
        const { close, reading } = await asked(change);
        expect(close).toHaveBeenCalledTimes(1);
        expect(reading).toEqual([]);
    });

    it('SETTINGS-120, SETTINGS-108: a kept Never keeps its line when the reader takes its own notice down', async () => {
        const { daemon, control } = readerDaemon(dir, [BUILD]);
        const said = vi.spyOn(daemon, 'reportUnsupported');
        let clock = 0;
        writeAllow(dir, 'g', [BUILD.id]);
        const attach = new NetcmdAttach(daemon, daemon.consent, [source()], {
            opener: new FakeOpener(),
            settings: { disc: DISC, port: 55355 },
            hashes: new KnownImageHashes(),
            problem: () => control.gate().problem(),
            log: () => {},
            now: () => (clock += 2000),
            open: () =>
                Promise.resolve({
                    version: () => Promise.resolve('1.22.2'),
                    close: () => {},
                } as unknown as Awaited<ReturnType<OpenTry>>),
            platforms: [
                platformWith({
                    attach: () => null,
                    attachOverNetcmd: () => Promise.reject(new Error('no RAM')),
                }),
            ],
        });
        await attach.tick();
        expect(onScreen(said.mock.calls)).toBe('g: no RAM');
        const file = path.join(dir, 'reading-consents.json');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"allow"', '"never"'));
        await attach.tick();
        await attach.tick();
        expect(onScreen(said.mock.calls)).toBe(NEVER);
    });

    it('SETTINGS-108, SETTINGS-120: its question outlasts two missed answers, an answer starts the count again, and the third in a row takes it down', async () => {
        const rig = netcmdRig();
        const asked = () => shown(rig.daemon).prompts.map(p => p.promptId);
        await rig.tick();
        const first = asked();
        expect(first).toHaveLength(1);
        for (const _round of [1, 2]) {
            rig.answering?.(false);
            await rig.tick();
            await rig.tick();
            expect(asked()).toEqual(first);
            rig.answering?.(true);
            await rig.tick();
            expect(asked()).toEqual(first);
        }
        rig.answering?.(false);
        for (let i = 0; i < 3; i++) await rig.tick();
        expect(asked()).toEqual([]);
    });

    it('SETTINGS-108, SETTINGS-120: RetroArch holding another game has answered: missed answers are counted afresh', async () => {
        writeAllow(dir, 'g', [BUILD.id]);
        const { daemon } = readerDaemon(dir, [BUILD]);
        const mayReadRun = vi.spyOn(daemon.consent, 'mayReadRun');
        let clock = 0;
        const missed = () => Promise.reject(new NetcmdUnansweredError('no answer'));
        /* two misses, an answer, two misses: never three together, so it is still one run */
        const looks = [
            missed,
            missed,
            () => Promise.resolve(null),
            missed,
            missed,
            () => Promise.resolve({ ...memoryOf(), sample: missed, close: () => {} }),
        ] as Array<() => Promise<NetcmdMemory | null>>;
        const attach = new NetcmdAttach(daemon, daemon.consent, [source()], {
            opener: new FakeOpener(),
            settings: { disc: DISC, port: 55355 },
            hashes: new KnownImageHashes(),
            problem: () => null,
            log: () => {},
            now: () => (clock += 2000),
            open: () => Promise.reject(new Error('not asked')),
            platforms: [
                platformWith({
                    attach: () => null,
                    attachOverNetcmd: () => looks.shift()?.() ?? missed(),
                }),
            ],
            exposure: () => Promise.resolve('loopback'),
        });
        while (looks.length > 0) await attach.tick();
        expect(mayReadRun.mock.calls[0]?.[0].startTime).toBe('1');
    });

    it.each([
        ['live reading switched off', false, (a: NetcmdAttach) => a.setPlugins([])],
        ['the reader closed', false, (a: NetcmdAttach) => a.close()],
        ['a launch wrapper connecting', false, wrapperComes],
        ['a launch wrapper connecting, the game blocked,', true, wrapperComes],
    ])(
        'SETTINGS-120: %s while its version is asked: nothing is asked or said',
        async (_w, blocked, change) => {
            const { daemon } = readerDaemon(dir, [BUILD]);
            const plugin = source();
            const said = vi.spyOn(daemon, 'reportUnsupported');
            if (blocked) setBlocked(daemon, true);
            let give: (version: string) => void = () => {};
            const version = () => new Promise<string>(resolve => (give = resolve));
            const attach = new NetcmdAttach(daemon, daemon.consent, [source()], {
                opener: new FakeOpener(),
                settings: { disc: DISC, port: 55355 },
                hashes: new KnownImageHashes(),
                problem: () => null,
                log: () => {},
                now: () => 2000,
                open: () =>
                    Promise.resolve({ version, close: () => {} } as unknown as Awaited<
                        ReturnType<OpenTry>
                    >),
                platforms: [
                    platformWith({
                        attach: () => null,
                        attachOverNetcmd: () => Promise.resolve(null),
                    }),
                ],
            });
            attach.setPlugins(blocked ? [] : [plugin], blocked ? [plugin] : []);
            const looking = attach.tick();
            await Promise.resolve();
            change(attach, plugin, daemon);
            give('1.22.2');
            await looking;
            expect(shown(daemon).prompts).toEqual([]);
            expect(onScreen(said.mock.calls)).toBeNull();
        },
    );

    it.each([
        ['blocked', true, 'Not read: Game is blocked in Settings.'],
        ['blocked, with RetroArch closed', false, null],
    ])(
        'SETTINGS-120, SETTINGS-75: a game of a console it cannot read, %s',
        async (_what, running, line) => {
            writeAllow(dir, 'g', [BUILD.id]);
            const { daemon, control } = readerDaemon(dir, [BUILD]);
            setBlocked(daemon, true);
            const said = vi.spyOn(daemon, 'reportUnsupported');
            const attach = new NetcmdAttach(daemon, daemon.consent, [], {
                opener: new FakeOpener(),
                settings: { disc: DISC, port: 55355 },
                hashes: new KnownImageHashes(),
                problem: () => control.gate().problem(),
                log: () => {},
                now: () => 2000,
                open: () =>
                    Promise.resolve({
                        version: () => Promise.resolve(running ? '1.22.2' : null),
                        close: () => {},
                    } as unknown as Awaited<ReturnType<OpenTry>>),
                platforms: [platformWith({ attach: () => null })],
            });
            attach.setPlugins([], [source()]);
            await attach.tick();
            expect(onScreen(said.mock.calls)).toBe(line);
            expect(shown(daemon).prompts).toEqual([]);
        },
    );
});

/* the emulator reader alone: several emulators, and the run it opens */
describe("SETTINGS-120: the emulator's memory, which run is asked about", () => {
    const RETRO: ProcessEntry = { pid: 40, parentPid: 1, exeName: 'retroarch.exe' };
    const DUCK: ProcessEntry = { pid: 41, parentPid: 1, exeName: EXE };
    const at = (startTime: string) => ({ startTime, path: `C:\\Emulators\\${EXE}` });
    const FAILED: Identity = { refused: 'failed', code: 31 };
    const RECORDED = {
        source: 'reader',
        kind: 'game-not-identified',
        reason: 'attach-failed',
    };

    type Identity = ReturnType<EmulatorAccess['identify']>;
    /* `identities`: what Windows says of a process id, look after look; then an ordinary file */
    function rig(entries: ProcessEntry[], identities: Map<number, Identity[]> = new Map()) {
        const { daemon, control } = readerDaemon(dir, [BUILD]);
        const onProblem = vi.fn();
        const said = vi.spyOn(daemon, 'reportUnsupported');
        const opened: number[] = [];
        const closed: number[] = [];
        /* the emulators holding another game */
        const elsewhere = new Set<number>();
        let clock = 0;
        const attach = new ProcessAttach(daemon, daemon.consent, [source()], {
            opener: new FakeOpener(),
            disc: () => ({ path: DISC }),
            hashes: new KnownImageHashes(),
            problem: () => control.gate().problem(),
            onProblem,
            emulators: {
                list: () => entries,
                identify: e =>
                    identities.get(e.pid)?.shift() ?? {
                        startTime: '1',
                        path: `C:\\Emulators\\${e.exeName}`,
                    },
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
            platforms: [
                platformWith({
                    attach: (_mem, _args, search) => {
                        if (elsewhere.has(Number(search.memPath.split(':')[1])))
                            throw new RamNotFoundError('not there');
                        return memoryOf();
                    },
                }),
            ],
        });
        const tick = async () => {
            clock += PROCESS_LOOK_MS;
            await attach.tick();
        };
        return {
            daemon,
            control,
            attach,
            tick,
            opened,
            closed,
            entries,
            elsewhere,
            onProblem,
            said,
        };
    }

    it('SETTINGS-120: two emulators are one question, about the first; when it closes the other is asked about', async () => {
        const r = rig([RETRO, DUCK]);
        await r.tick();
        const [first] = shown(r.daemon).prompts;
        expect(first?.program).toEqual({ name: 'retroarch.exe', pid: 40 });
        /* listed the other way round, the question stays the one the player is reading */
        r.entries.reverse();
        await r.tick();
        expect(shown(r.daemon).prompts.map(p => p.promptId)).toEqual([first?.promptId]);
        r.entries.splice(r.entries.indexOf(RETRO), 1);
        await r.tick();
        expect(shown(r.daemon).prompts.map(p => p.program.pid)).toEqual([41]);
        expect(r.opened).toEqual([]);
    });

    it('SETTINGS-120: another emulator started under the same process id between the look and the open is let go unread', async () => {
        writeAllow(dir, 'g', [BUILD.id]);
        const r = rig([DUCK], new Map([[41, [at('1'), at('1'), at('2')]]]));
        await r.tick();
        expect(r.opened).toEqual([41]);
        expect(r.closed).toEqual([41]);
        expect(r.daemon.readingNow.list()).toEqual([]);
    });

    describe('an emulator run from a network share', () => {
        const SHARED = { startTime: '1', path: '\\\\nas\\share\\retroarch.exe' };
        const onWindows = (r: ReturnType<typeof rig>) =>
            vi.spyOn(r.control, 'pcFolders').mockReturnValue({
                home: 'C:\\Users\\Bob',
                homePath: 'C:\\Users\\Bob',
                folders: [],
                steamLibraries: [],
                never: [],
                dropped: [],
                host: windowsHost({}),
                buildFoldersProblem: null,
            });

        it('SETTINGS-120, SETTINGS-368: is asked about as a file Mabel can’t see', async () => {
            const r = rig([RETRO, DUCK], new Map([[40, [SHARED]]]));
            onWindows(r);
            await r.tick();
            const [prompt] = shown(r.daemon).prompts;
            expect(prompt?.program.pid).toBe(40);
            expect(prompt?.file).toBeNull();
            expect(prompt?.warnings).toEqual([{ kind: 'path-unseen' }]);
        });

        it('SETTINGS-120: with the Allow kept, a local emulator after it is still looked in', async () => {
            writeAllow(dir, 'g', [BUILD.id]);
            const r = rig([RETRO, DUCK], new Map([[40, [SHARED, SHARED]]]));
            onWindows(r);
            r.elsewhere.add(40);
            await r.tick();
            expect(r.opened).toEqual([40, 41]);
            expect(r.daemon.readingNow.list()).toMatchObject([{ pid: 41 }]);
            expect(r.closed).toEqual([40]);
        });

        it('SETTINGS-120: with the Allow kept, the game found in it is read', async () => {
            writeAllow(dir, 'g', [BUILD.id]);
            const r = rig([RETRO], new Map([[40, [SHARED, SHARED]]]));
            onWindows(r);
            await r.tick();
            expect(r.daemon.readingNow.list()).toMatchObject([{ pid: 40 }]);
        });
    });

    it('SETTINGS-120, WINMEM-07: Windows refusing the second look at an opened emulator is said and recorded, and it is let go', async () => {
        writeAllow(dir, 'g', [BUILD.id]);
        const r = rig([DUCK], new Map([[41, [at('1'), at('1'), FAILED]]]));
        await r.tick();
        expect(r.closed).toEqual([41]);
        expect(onScreen(r.said.mock.calls)).toBe('g: refused');
        expect(r.onProblem).toHaveBeenCalledWith(RECORDED);
    });

    it('SETTINGS-120, WINMEM-07: Windows refusing the first look is said and recorded; an emulator that has gone is neither', async () => {
        const r = rig([DUCK], new Map([[41, [FAILED, { refused: 'gone', code: 87 }]]]));
        await r.tick();
        expect(onScreen(r.said.mock.calls)).toBe('g: refused');
        expect(r.onProblem).toHaveBeenCalledWith(RECORDED);
        r.onProblem.mockClear();
        await r.tick();
        expect(onScreen(r.said.mock.calls)).toBeNull();
        expect(r.onProblem).not.toHaveBeenCalled();
    });

    it.each([
        ['nothing answered', false],
        ['the Allow kept', true],
    ])(
        'SETTINGS-120, SETTINGS-75: a blocked game says it is blocked though Windows refuses the emulator, with %s',
        async (_what, allowed) => {
            if (allowed) writeAllow(dir, 'g', [BUILD.id]);
            const r = rig([DUCK], new Map([[41, [FAILED]]]));
            setBlocked(r.daemon, true);
            r.attach.setPlugins([], [source()]);
            await r.tick();
            expect(onScreen(r.said.mock.calls)).toBe('Not read: Game is blocked in Settings.');
        },
    );

    it('SETTINGS-120, SETTINGS-108: a kept Never keeps its line when the reader takes its own notice down', async () => {
        const r = rig([DUCK], new Map([[41, [FAILED]]]));
        await r.tick();
        expect(onScreen(r.said.mock.calls)).toBe('g: refused');
        fs.writeFileSync(
            path.join(dir, 'reading-consents.json'),
            JSON.stringify({
                entries: [
                    {
                        pluginId: 'demo',
                        gameId: 'g',
                        builds: [BUILD.id],
                        listed: [BUILD.id],
                        answer: 'never',
                    },
                ],
            }),
        );
        await r.tick();
        await r.tick();
        expect(onScreen(r.said.mock.calls)).toBe(NEVER);
    });
});
