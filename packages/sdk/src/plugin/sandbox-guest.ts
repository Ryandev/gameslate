/* Values come from leaf modules that hold no schema, never from the index: a schema in the guest's
 * reach takes zod into every plugin's live.js (TEMPLATE-31). Types may come from anywhere. */
import { Bytes } from '../bytes.js';
import { packToData, packViewsFor } from '../pack/pack-code.js';
import { readMonoAnswer } from './mono-answer-read.js';
import { readSandboxInputFiles, readSandboxMemoryInfo } from './sandbox-answers-read.js';
import type {
    GamePack,
    GameState,
    AssetOutput,
    AssetOutputWire,
    InputFile,
    MissionLabels,
    SandboxAssetsGuestApi,
    SandboxAssetsHostApi,
    SandboxDescription,
    SandboxGuestApi,
    SandboxHostApi,
    SandboxMemoryInfo,
} from '../index.js';
import type {
    AssetExtractor,
    GameMemory,
    GamePlugin,
    PluginAssetsModule,
    PluginModule,
    PluginSession,
    WrapperMayOmit,
} from './contract.js';
import { guard, guardNotNull } from '../guard.js';

/*
 * The guest side of the plugin sandbox: runs inside QuickJS with the plugin's own code, and is the
 * only thing the core calls. It turns the core's memory-read capability into a GameMemory, and the
 * plugin's sessions, states and views into JSON (docs/plugin-architecture.md § The sandbox).
 */

declare global {
    var __gs: SandboxGuestApi | undefined;
    var __gsHost: SandboxHostApi | undefined;
    var __gsAssets: SandboxAssetsGuestApi | undefined;
    var __gsAssetsHost: SandboxAssetsHostApi | undefined;
}

/** What the plugin's log says when MAP-11 lets a position off (the guest and the host alike). */
export const UNREAD_POSITION_LOG = 'position reads as no number: shown as no position';

/*
 * MAP-11: while a game loads, its position can read as NaN. That is no position (null), an
 * expected absent state, not a bad reading: as JSON the NaN became null, and the core refused the
 * whole state over it, counters and all. Only the player's position is let off; an actor's bad
 * coordinate still reaches the core's check and is refused there. An infinite coordinate is let
 * off too: JSON makes it null like NaN, so the core's host (live-sandbox.ts), which catches a
 * plugin built before this, can't tell them apart, and one rule is simpler than two.
 */
export function unreadPositionToNone(state: GameState): GameState {
    const p = state.position;
    const coordinates = p ? [p.x, p.y, p.z, p.headingDeg] : [];
    if (!coordinates.some(v => v !== undefined && !Number.isFinite(v))) return state;
    return { ...state, position: null };
}

const wrapperMayOmitData = (w: WrapperMayOmit) => ({
    ...(w.counters ? { counters: [...w.counters] } : {}),
    ...(w.flagSets ? { flagSets: [...w.flagSets] } : {}),
    ...(w.flagSetPrefixes ? { flagSetPrefixes: [...w.flagSetPrefixes] } : {}),
});

/* `readMany` over the wire: the addresses as 64-bit words, then one byte each and their bytes */
function readMany(
    ask: (addresses: ArrayBuffer) => ArrayBuffer,
    addresses: readonly bigint[],
    byteLength: number,
): Array<Bytes | null> {
    if (addresses.length === 0) return [];
    const wanted = new DataView(new ArrayBuffer(addresses.length * 8));
    addresses.forEach((address, i) => wanted.setBigUint64(i * 8, address, true));
    const answer = new Uint8Array(ask(wanted.buffer));
    return addresses.map((_address, i) => {
        const from = addresses.length + i * byteLength;
        return answer[i] === 1 ? new Bytes(answer.subarray(from, from + byteLength)) : null;
    });
}

function memoryFor(host: SandboxHostApi, handle: number, info: SandboxMemoryInfo): GameMemory {
    const { readMany: many, findMono } = host;
    return {
        buildId: info.buildId,
        commandLine: info.commandLine,
        moduleBase: BigInt(info.moduleBase),
        read: (address, byteLength) => {
            const buf = host.read(handle, address.toString(), byteLength);
            return buf ? new Bytes(new Uint8Array(buf)) : null;
        },
        isValidRange: (address, byteLength) =>
            host.isValidRange(handle, address.toString(), byteLength),
        resolveSymbol: name => {
            const at = host.resolveSymbol(handle, name);
            return at === null ? null : BigInt(at);
        },
        refreshMappings: () => host.refreshMappings(handle),
        scan: signature => {
            const at = host.scan(handle, JSON.stringify(signature));
            return at === null ? null : BigInt(at);
        },
        log: message => {
            host.log?.(handle, message);
        },
        ...(many && {
            readMany: (addresses, byteLength) =>
                readMany(wanted => many(handle, wanted, byteLength), addresses, byteLength),
        }),
        ...(findMono && {
            mono: {
                find: query => readMonoAnswer(JSON.parse(findMono(handle, JSON.stringify(query)))),
            },
        }),
    };
}

function describe(plugin: PluginModule): SandboxDescription {
    return {
        id: plugin.id,
        packs: plugin.packs.map(packToData),
        sources: plugin.sources.map(s => ({
            gameId: s.gameId,
            stateSchemaVersion: s.stateSchemaVersion,
            capabilities: [...s.capabilities],
            supportedBuildIds: [...s.supportedBuildIds],
            executableHints: [...s.executableHints],
            ...(s.wrapperMayOmit ? { wrapperMayOmit: wrapperMayOmitData(s.wrapperMayOmit) } : {}),
            ...(s.unsupportedExecutables
                ? { unsupportedExecutables: [...s.unsupportedExecutables] }
                : {}),
        })),
    };
}

/* A state the core validated before handing it in. Re-checking it with zod here cost ~4 ms per
 * call in the interpreter (most of a views call), so the guard only narrows its type. */
function isStateShaped(value: unknown): value is GameState {
    return typeof value === 'object' && value !== null && 'phase' in value && 'locationId' in value;
}

function trustedState(json: string): GameState {
    const value: unknown = JSON.parse(json);
    guard(isStateShaped(value), 'the core sent no game state');
    return value;
}

/* Labels the core read and checked (mission-labels.ts); a core before sdk 0.3.31 sends none, and
 * then the catalogue's titles are the ones it shows too. Like the state, they are only narrowed
 * here, not re-parsed with zod: the core validated them, and this runs on every views call. */
function trustedLabels(json: string | undefined): MissionLabels {
    return trustedTexts(json, 'mission labels');
}

/* Location names, the same way (a core before sdk 0.31.0 sends none). */
function trustedLocationNames(json: string | undefined): Record<string, string> {
    return trustedTexts(json, 'location names');
}

function trustedTexts(json: string | undefined, what: string): Record<string, string> {
    if (json === undefined) return {};
    const value: unknown = JSON.parse(json);
    guard(isStringRecord(value), `the core sent ${what} that are not text`);
    return value;
}

function isStringRecord(value: unknown): value is Record<string, string> {
    return (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        Object.values(value).every(v => typeof v === 'string')
    );
}

function find<T>(list: readonly T[], match: (t: T) => boolean, what: string): T {
    const found = list.find(match);
    guard(found, `no ${what}`);
    return found;
}

/** Makes `plugin` callable by the core. A plugin bundle's entry calls this once. */
export function exposeToHost(plugin: PluginModule): void {
    const sessions = new Map<number, PluginSession>();
    /* One game can have a source per kind of build (Ocarina of Time on PC and in an N64
     * emulator): the one that verified this build. No other: its offsets would be guesses. */
    const source = (gameId: string, buildId: string | null): GamePlugin =>
        find(
            plugin.sources,
            s => s.gameId === gameId && buildId !== null && s.supportedBuildIds.has(buildId),
            `source for ${gameId} that verified build ${buildId ?? '(none)'}`,
        );
    const pack = (gameId: string): GamePack =>
        find(plugin.packs, p => p.id === gameId, `pack for ${gameId}`);
    globalThis.__gs = {
        describe: () => JSON.stringify(describe(plugin)),
        createSession: (gameId, handle, memoryInfo) => {
            const host = globalThis.__gsHost;
            guard(host, 'the core gave no memory capability');
            const info = readSandboxMemoryInfo(JSON.parse(memoryInfo));
            const session = source(gameId, info.buildId).createSession(
                memoryFor(host, handle, info),
            );
            if (session) sessions.set(handle, session);
            return session !== null;
        },
        poll: handle => {
            const state = sessions.get(handle)?.poll() ?? null;
            if (state === null) return null;
            const shown = unreadPositionToNone(state);
            /* so a position that never reads (a wrong offset) is in the log, not only an arrow
             * that never shows; the host drops a line the same as the session's last, so a
             * session says it once unless the plugin logged something else in between */
            if (shown !== state) globalThis.__gsHost?.log?.(handle, UNREAD_POSITION_LOG);
            return JSON.stringify(shown);
        },
        closeSession: handle => {
            sessions.get(handle)?.close();
            sessions.delete(handle);
        },
        views: (gameId, state, labels, locationNames) =>
            JSON.stringify(
                packViewsFor(
                    pack(gameId),
                    trustedState(state),
                    trustedLabels(labels),
                    trustedLocationNames(locationNames),
                ),
            ),
    };
}

/* the asset capabilities, which the core installs only in an asset sandbox */
function assetsHost(): SandboxAssetsHostApi {
    const host = globalThis.__gsAssetsHost;
    guard(host, 'the core gave no input capability');
    return host;
}

/*
 * The same input arrives as the same object on every call, so an extractor can keep what it read
 * from a file between assets by comparing files (`cached.file === file`). Without this each call
 * made new objects and every such cache missed: a 104-place build re-read a 16 MB ROM 104 times.
 * Keyed on all three fields: a handle belongs to one job's file, and a sandbox lives for one job.
 */
const inputs = new Map<string, InputFile>();

function inputFiles(host: SandboxAssetsHostApi, json: string): InputFile[] {
    const files = readSandboxInputFiles(JSON.parse(json));
    return files.map(f => {
        const key = JSON.stringify([f.handle, f.name, f.size]);
        const known = inputs.get(key);
        if (known) return known;
        const file: InputFile = {
            name: f.name,
            size: f.size,
            handle: f.handle,
            read: (offset, length) => new Uint8Array(host.inputRead(f.handle, offset, length)),
        };
        inputs.set(key, file);
        return file;
    });
}

/* an exact-size copy, so only the output's own bytes cross */
const bufferOf = (data: Uint8Array): ArrayBuffer => data.slice().buffer;

function toWire(host: SandboxAssetsHostApi, out: AssetOutput): AssetOutputWire {
    if (out.kind === 'mesh') return { ...out, data: host.emitBinary(bufferOf(out.data)) };
    if (out.kind === 'image') return { ...out, pixels: host.emitBinary(bufferOf(out.pixels)) };
    if (out.kind === 'floorplan') {
        const { heights, ...drawing } = out.drawing;
        if (!heights) return { ...out, drawing };
        const sent = { data: host.emitBinary(bufferOf(heights.data)), reach: heights.reach };
        return { ...out, drawing: { ...drawing, heights: sent } };
    }
    return out;
}

/** Makes a plugin's asset extractors callable by the core. An asset bundle's entry calls this. */
export function exposeAssetsToHost(plugin: PluginAssetsModule): void {
    const running = new Map<string, AssetExtractor>();
    const extractor = (gameId: string): AssetExtractor => {
        const existing = running.get(gameId);
        if (existing) return existing;
        const make = plugin.extractors.get(gameId);
        guardNotNull(make, `no extractor for ${gameId}`);
        const made = make();
        running.set(gameId, made);
        return made;
    };
    globalThis.__gsAssets = {
        games: () => [...plugin.extractors.keys()],
        listAssets: (gameId, inputs, pick) =>
            JSON.stringify(
                extractor(gameId).listAssets(
                    inputFiles(assetsHost(), inputs),
                    pick === 'folder' ? 'folder' : 'files',
                ),
            ),
        buildAsset: (gameId, id, inputs) => {
            const host = assetsHost();
            const outputs = extractor(gameId).buildAsset(id, inputFiles(host, inputs));
            return JSON.stringify(outputs.map(o => toWire(host, o)));
        },
    };
}
