import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { Bytes, LIVE_FILES_SDK, SDK_API, type GameState } from '@mabelguide/sdk';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { LIVE_ENGINE_MAX_BYTES, loadQuickJs } from '@mabelguide/sdk/host';
import { posixHost } from '../game-folders/folder-host.js';
import {
    EnginePluginOpener,
    type EngineOpenerDeps,
    type OpenClock,
} from '../plugins/engine-opener.js';
import { loadPlugins, type LoadedPlugins, type LoadOptions } from '../plugins/loader.js';
import type { SessionRoute } from '../plugins/plugin-opener.js';

/* A real plugin folder with a small script, loaded as the daemon loads it, and an opener over it on
 * a clock the test steps, making real engines it can count (docs/specs/plugin-loading.md, step 2). */

const sha = (data: string) => createHash('sha256').update(data).digest('hex');

export const RIG_STATE: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

export interface RigCode {
    /** statements run once when the file loads, before `__gs` is set */
    top?: string;
    /** the body of `createSession(gameId, handle, info)`; it may `return false` to decline */
    createSession?: string;
    /** the body of `poll(handle)`; it returns the state's JSON text */
    poll?: string;
    /** the body of `closeSession(handle)` */
    closeSession?: string;
    /** the body of `views(gameId, state)`; it returns the views' JSON text. Given, the game has a pack */
    views?: string;
    /** extra text in `describe`'s executable hints, so the description differs */
    hint?: string;
}

/** The body of `views` that says `fact`. */
export const rigViews = (fact: string): string =>
    `return '{"facts":["${fact}"],"statusStrip":null,"timelines":[]}';`;

const rigPack = (id: string) => ({
    id,
    title: id,
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
});

const rigSource = (gameId: string, hint?: string) => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: [],
    executableHints: hint ? [hint] : [],
});

/** The live code of a plugin of one game, which reads one byte of memory in `createSession`. */
export function rigLiveCode(id: string, game: string, code: RigCode = {}): string {
    const description = {
        id,
        packs: code.views === undefined ? [] : [rigPack(game)],
        sources: [rigSource(game, code.hint)],
    };
    const pollBody = code.poll ?? `return JSON.stringify(${JSON.stringify(RIG_STATE)});`;
    return `${code.top ?? ''}
globalThis.__gs = {
    describe: () => ${JSON.stringify(JSON.stringify(description))},
    createSession: (gameId, h, info) => { ${code.createSession ?? 'return true;'} },
    poll: h => { ${pollBody} },
    closeSession: h => { ${code.closeSession ?? ''} },
    views: (gameId, state) => { ${code.views ?? rigViews('')} },
};
`;
}

/** Writes one plugin folder under `root`; returns its folder. */
export function writeRigPlugin(
    root: string,
    opts: {
        id?: string;
        game?: string;
        version?: string;
        code?: RigCode;
        /** WebAssembly modules beside the code, by file name */
        wasm?: Record<string, Uint8Array>;
        /** the asset code, as a script */
        assets?: string;
    } = {},
): string {
    const id = opts.id ?? 'demo';
    const game = opts.game ?? 'demo-game';
    const dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    const live = rigLiveCode(id, game, opts.code);
    fs.writeFileSync(path.join(dir, 'live.js'), live);
    const manifest = {
        id,
        name: 'Demo',
        version: opts.version ?? '1.0.0',
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: sha(live) },
        ...(opts.assets === undefined
            ? {}
            : { assets: { file: 'assets.js', sha256: sha(opts.assets) } }),
        ...(opts.wasm
            ? {
                  wasm: Object.entries(opts.wasm).map(([file, bytes]) => ({
                      file,
                      sha256: createHash('sha256').update(bytes).digest('hex'),
                  })),
              }
            : {}),
        games: [{ id: game, title: game, builds: [] }],
    };
    if (opts.assets !== undefined) fs.writeFileSync(path.join(dir, 'assets.js'), opts.assets);
    for (const [file, bytes] of Object.entries(opts.wasm ?? {}))
        fs.writeFileSync(path.join(dir, file), bytes);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    return dir;
}

/** Writes a plugin by game under `root`: a file for each game, whose code has `views`. */
export function writeRigByGame(root: string, id: string, games: Record<string, RigCode>): void {
    const dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    const manifest = {
        id,
        name: 'Demo',
        version: '1.0.0',
        sdkApi: SDK_API,
        minSdk: LIVE_FILES_SDK,
        testedWith: ['9.9.9'],
        games: Object.entries(games).map(([game, code]) => {
            const live = rigLiveCode(id, game, code);
            fs.writeFileSync(path.join(dir, `${game}.js`), live);
            return {
                id: game,
                title: game,
                builds: [],
                live: {
                    file: `${game}.js`,
                    sha256: sha(live),
                    sources: [rigSource(game, code.hint)],
                    pinCategories: [],
                },
            };
        }),
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
}

export const newRigRoot = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-open-rig-'));

const GAME_FOLDERS = {
    home: '/home/user',
    folders: ['/home/user/Games'],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: '/home/user',
    host: posixHost,
    buildFoldersProblem: null,
};

export const loadRigPlugins = (
    root: string,
    previous?: LoadedPlugins,
    route?: SessionRoute,
    more: Partial<Pick<LoadOptions, 'gamesOpenHere' | 'log'>> = {},
) =>
    loadPlugins([root], {
        coreVersion: '9.9.9',
        log: () => undefined,
        gameFolders: GAME_FOLDERS,
        ...(previous ? { previous } : {}),
        ...(route ? { route } : {}),
        ...more,
    });

/** A memory that reads one byte at any address. */
export const rigMemory = (over: Partial<GameMemory> = {}): GameMemory => ({
    buildId: 'abc',
    commandLine: ['game'],
    moduleBase: 0x400000n,
    read: (_address, length) => new Bytes(new Uint8Array(length)),
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
    ...over,
});

/** A clock that moves only when the test says, and runs the timers it passes. */
export class StepClock implements OpenClock {
    private time = 0;
    private readonly timers = new Map<number, { at: number; run: () => void }>();
    private seq = 0;

    now(): number {
        return this.time;
    }

    after(ms: number, run: () => void): () => void {
        const id = this.seq++;
        this.timers.set(id, { at: this.time + ms, run });
        return () => this.timers.delete(id);
    }

    get waiting(): number {
        return this.timers.size;
    }

    /** runs every timer now without moving the time: a timer that falls due inside a call, which
     * the sandbox's own budget (read from this clock) must not see as a call that ran long */
    fireAll(): void {
        for (const [id, timer] of [...this.timers]) {
            this.timers.delete(id);
            timer.run();
        }
    }

    advance(ms: number): void {
        const end = this.time + ms;
        for (;;) {
            const due = [...this.timers]
                .filter(([, t]) => t.at <= end)
                .sort((a, b) => a[1].at - b[1].at);
            const first = due[0];
            if (!first) break;
            this.timers.delete(first[0]);
            this.time = Math.max(this.time, first[1].at);
            first[1].run();
        }
        this.time = end;
    }
}

export interface OpenRig {
    opener: EnginePluginOpener;
    clock: StepClock;
    /** the engines made, in order */
    engines: QuickJSWASMModule[];
    /** the collections asked for */
    collected: { count: number };
    lines: string[];
    problems: string[];
    /** what the opener told the player, in order: a notice, or null when it was taken back */
    notices: Array<string | null>;
}

/** An opener over `loaded`, with real engines it counts. */
export function openRigOver(
    loaded: () => LoadedPlugins,
    extra: Pick<EngineOpenerDeps, 'sdkVersion'> = {},
): OpenRig {
    const clock = new StepClock();
    const engines: QuickJSWASMModule[] = [];
    const collected = { count: 0 };
    const lines: string[] = [];
    const problems: string[] = [];
    const notices: Array<string | null> = [];
    const opener = new EnginePluginOpener({
        loaded,
        log: line => lines.push(line),
        say: notice => notices.push(notice),
        onProblem: (record, _said, call) => problems.push(`${record.source}:${call}`),
        clock,
        ...extra,
        collect: () => {
            collected.count++;
        },
        makeEngine: async () => {
            const engine = await loadQuickJs({ maxBytes: LIVE_ENGINE_MAX_BYTES });
            engines.push(engine);
            return engine;
        },
    });
    return { opener, clock, engines, collected, lines, problems, notices };
}
