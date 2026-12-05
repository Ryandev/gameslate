import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    AssetListSchema,
    AssetResultSchema,
    type AssetList,
    type AssetOutputWire,
    type InputPick,
    type SandboxInputFile,
} from '../index.js';
import { QuickJsGuest, type HostFunction } from './quickjs-guest.js';

/*
 * A plugin's asset code in its own QuickJS runtime, for one extraction run. Its capabilities:
 * ranged reads of the files the core opened for this run, and handing back output bytes. No
 * paths, no writes: the job's writer validates and stores what comes back.
 */

export const ASSET_LIMITS = {
    /* a whole campaign's levels, textures and atlas stay parsed for the run */
    memoryBytes: 1024 * 1024 * 1024,
    stackBytes: 1024 * 1024,
    loadMs: 10_000,
    /**
     * One asset. Extraction runs in a worker thread, away from the daemon, so this is a guard
     * against a plugin that never returns, not a speed target: a Zelda map layer with an HD
     * texture pack takes 40–70 s in the interpreter on a fast machine.
     */
    callMs: 600_000,
    /** the largest single input read */
    maxReadBytes: 64 * 1024 * 1024,
    /** all output bytes of one asset */
    maxOutputBytes: 256 * 1024 * 1024,
} as const;

/** The player's files for one run, opened by the core and read by range. */
/** An input's name as the plugin sees it: relative to the folder the player picked (`mods/x.o2r`),
 * or just the file's name when files were picked one by one. */
export const inputName = (file: string, root: string | undefined): string =>
    root ? path.relative(root, file).split(path.sep).join('/') : path.basename(file);

export class InputSet {
    private readonly files: Array<{ fd: number; name: string; size: number }> = [];

    /** `named`: files from outside the picked folder, under the name the plugin sees (the core's
     * registry data for the game, `registry/manifest.json`, and its `downloads/<id>`); a picked
     * file may not share one's name */
    constructor(
        paths: readonly string[],
        root?: string,
        named: ReadonlyArray<{ path: string; name: string }> = [],
    ) {
        const picked = paths.map(p => ({ path: p, name: inputName(p, root) }));
        const clash = picked.find(f => named.some(n => n.name === f.name));
        if (clash)
            throw new Error(`a picked file is named ${clash.name}, one of the core's own inputs`);
        const all = [...picked, ...named];
        try {
            for (const { path: p, name } of all) {
                const fd = fs.openSync(p, 'r');
                this.files.push({ fd, name, size: fs.fstatSync(fd).size });
            }
        } catch (e) {
            /* the daemon runs for days: close what was opened before the one that failed */
            this.close();
            throw e;
        }
    }

    /** what the guest sees: handles, names and sizes, never paths */
    describe(): SandboxInputFile[] {
        return this.files.map((f, i) => ({ handle: i + 1, name: f.name, size: f.size }));
    }

    read(handle: number, offset: number, length: number): Uint8Array {
        const file = this.files[handle - 1];
        if (!file) throw new Error('no such input');
        if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0) {
            throw new Error('a read needs a whole-number offset and length');
        }
        if (length > ASSET_LIMITS.maxReadBytes) {
            throw new Error(`an input read of ${length} bytes is over the limit`);
        }
        if (offset + length > file.size) throw new Error(`a read past the end of ${file.name}`);
        const out = new Uint8Array(length);
        fs.readSync(file.fd, out, 0, length, offset);
        return out;
    }

    close(): void {
        for (const f of this.files) fs.closeSync(f.fd);
        this.files.length = 0;
    }
}

export interface BuiltAsset {
    outputs: AssetOutputWire[];
    /** the bytes outputs refer to by index */
    binaries: Uint8Array[];
}

export class AssetSandbox {
    private readonly guest: QuickJsGuest;
    private binaries: Uint8Array[] = [];
    private binaryBytes = 0;

    private readonly name: string;
    private readonly inputs: InputSet;

    constructor(
        quickJs: QuickJSWASMModule,
        opts: { name: string; code: string; inputs: InputSet; log: (line: string) => void },
    ) {
        const { name, code, log } = opts;
        this.name = name;
        this.inputs = opts.inputs;
        this.guest = new QuickJsGuest(quickJs, {
            name,
            code,
            file: 'assets.js',
            limits: ASSET_LIMITS,
            apiGlobal: '__gsAssets',
            host: { __gsAssetsHost: this.capabilities() },
            log,
        });
    }

    /** whether it broke a limit (out of memory, over budget) and refuses every call from now on */
    get switchedOff(): boolean {
        return this.guest.switchedOff;
    }

    games(): string[] {
        const games = this.guest.call('games', []);
        if (!Array.isArray(games) || !games.every(g => typeof g === 'string')) {
            throw new Error(`${this.name}: games() returned no list of ids`);
        }
        return games;
    }

    list(gameId: string, pick: InputPick): AssetList {
        const raw = this.guest.call('listAssets', [
            gameId,
            JSON.stringify(this.inputs.describe()),
            pick,
        ]);
        if (typeof raw !== 'string') throw new Error(`${this.name}: listAssets returned no text`);
        return AssetListSchema.parse(JSON.parse(raw));
    }

    build(gameId: string, id: string): BuiltAsset {
        this.binaries = [];
        this.binaryBytes = 0;
        const raw = this.guest.call('buildAsset', [
            gameId,
            id,
            JSON.stringify(this.inputs.describe()),
        ]);
        if (typeof raw !== 'string') throw new Error(`${this.name}: buildAsset returned no text`);
        const parsed: unknown = JSON.parse(raw);
        const { outputs } = AssetResultSchema.parse({ outputs: parsed });
        return { outputs, binaries: this.binaries };
    }

    dispose(): void {
        this.guest.dispose();
    }

    private capabilities(): Record<string, HostFunction> {
        const vm = () => this.guest.vm;
        return {
            inputRead: (handle, offset, length) => {
                const bytes = this.inputs.read(
                    vm().getNumber(handle),
                    vm().getNumber(offset),
                    vm().getNumber(length),
                );
                return vm().newArrayBuffer(bytes.buffer);
            },
            emitBinary: data => {
                const lifetime = vm().getArrayBuffer(data);
                const bytes = lifetime.value.slice();
                lifetime.dispose();
                this.binaryBytes += bytes.length;
                if (this.binaryBytes > ASSET_LIMITS.maxOutputBytes) {
                    throw new Error('this asset is over its output quota');
                }
                this.binaries.push(bytes);
                return vm().newNumber(this.binaries.length - 1);
            },
        };
    }
}
