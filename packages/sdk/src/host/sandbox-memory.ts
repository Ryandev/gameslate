import type { QuickJSContext, QuickJSHandle } from 'quickjs-emscripten-core';
import { guard } from '../guard.js';
import {
    MAX_READ_MANY,
    MONO_LIMITS,
    monoAnswerJson,
    MonoQuerySchema,
    SignatureSchema,
    type MonoAnswer,
    type SandboxHostApi,
} from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import type { HostFunction } from './quickjs-guest-core.js';

/** What the plugin's memory hooks need of the sandbox they serve. */
interface MemoryHost {
    /** the runtime of now: a plugin that broke a limit gets a fresh one */
    vm: () => QuickJSContext;
    /** the game a handle stands for; throws on one it was never given */
    memory: (handle: QuickJSHandle) => GameMemory;
    /** counts bytes against the read budget; throws, and switches the plugin off, when over */
    spend: (byteLength: number) => void;
    maxReadBytes: number;
    log: (handle: number, line: string) => void;
    /** what a Mono lookup says now; null when it found everything */
    logMono: (handle: number, query: string, line: string | null) => void;
}

/* characters of one line in a plugin's log */
const MAX_LOG_CHARS = 500;
const ADDRESS_BYTES = 8;
const MONO_NAMES_LOGGED = 3;

/* what the plugin's log says of a lookup (MONO-14); a found one needs no line */
function monoLogLine(answer: MonoAnswer): string | null {
    if (answer.kind === 'found') return null;
    if (answer.kind === 'refused') return `Mono: ${answer.reason}`.slice(0, MAX_LOG_CHARS);
    const more = answer.for.length - MONO_NAMES_LOGGED;
    const names = answer.for.slice(0, MONO_NAMES_LOGGED).join('; ');
    return `Mono: waiting for ${names}${more > 0 ? ` and ${more} more` : ''}`.slice(
        0,
        MAX_LOG_CHARS,
    );
}

function addressesIn(vm: QuickJSContext, handle: QuickJSHandle): bigint[] {
    const lifetime = vm.getArrayBuffer(handle);
    try {
        const { buffer, byteOffset, byteLength } = lifetime.value;
        const count = byteLength / ADDRESS_BYTES;
        guard(Number.isInteger(count) && count > 0, 'readMany takes 64-bit addresses');
        guard(
            count <= MAX_READ_MANY,
            () => `${count} addresses at once, over the limit of ${MAX_READ_MANY}`,
        );
        const words = new DataView(buffer, byteOffset, byteLength);
        return Array.from({ length: count }, (_, i) => words.getBigUint64(i * ADDRESS_BYTES, true));
    } finally {
        lifetime.dispose();
    }
}

/* one byte an address, 1 where it was read, then every address's bytes (MONO-13) */
function readMany(
    host: MemoryHost,
    memory: GameMemory,
    { addresses, byteLength }: { addresses: readonly bigint[]; byteLength: number },
): ArrayBuffer {
    guard(Number.isInteger(byteLength) && byteLength > 0, 'readMany reads whole bytes');
    const total = addresses.length * byteLength;
    guard(total <= host.maxReadBytes, () => `a read of ${total} bytes is over the limit`);
    host.spend(total);
    const answer = new Uint8Array(addresses.length + total);
    addresses.forEach((address, i) => {
        const bytes = memory.read(address, byteLength);
        if (!bytes) return;
        answer[i] = 1;
        answer.set(bytes.data, addresses.length + i * byteLength);
    });
    return answer.buffer;
}

/** `__gsHost`: the plugin's only capabilities, memory reads on the games it was given. */
export function memoryCapabilities(host: MemoryHost): Record<string, HostFunction> {
    const { vm } = host;
    return {
        read: (handle, address, length) => {
            const memory = host.memory(handle);
            const byteLength = vm().getNumber(length);
            if (!Number.isInteger(byteLength) || byteLength <= 0) return vm().undefined;
            guard(
                byteLength <= host.maxReadBytes,
                () => `a read of ${byteLength} bytes is over the limit`,
            );
            host.spend(byteLength);
            const bytes = memory.read(BigInt(vm().getString(address)), byteLength);
            /* a copy of just the view: `data` may be a Node Buffer, whose `slice()` shares
             * memory, so its `.buffer` was the whole 8 KB allocation pool and the guest read
             * the pool's first bytes (every PlayStation game read as booting, 2026-12-12) */
            return bytes ? vm().newArrayBuffer(new Uint8Array(bytes.data).buffer) : vm().undefined;
        },
        isValidRange: (handle, address, length) =>
            host
                .memory(handle)
                .isValidRange(BigInt(vm().getString(address)), vm().getNumber(length))
                ? vm().true
                : vm().false,
        resolveSymbol: (handle, name) => {
            const at = host.memory(handle).resolveSymbol(vm().getString(name));
            return at === null ? vm().null : vm().newString(at.toString());
        },
        refreshMappings: handle => {
            host.memory(handle).refreshMappings();
        },
        readMany: (handle, addresses, length) =>
            vm().newArrayBuffer(
                readMany(host, host.memory(handle), {
                    addresses: addressesIn(vm(), addresses),
                    byteLength: vm().getNumber(length),
                }),
            ),
        /* the query is untrusted: its size is held before it is parsed, then its shape */
        findMono: (handle, query) => {
            const { mono } = host.memory(handle);
            guard(mono, 'classes are looked up only in a game read by itself');
            const text = vm().getString(query);
            guard(text.length <= MONO_LIMITS.queryChars, 'a Mono query that is too long');
            const answer = mono.find(MonoQuerySchema.parse(JSON.parse(text)));
            host.logMono(vm().getNumber(handle), text, monoLogLine(answer));
            return vm().newString(monoAnswerJson(answer));
        },
        /* the guest's signature is untrusted: parsed here, before the core scans anything */
        scan: (handle, signature) => {
            const memory = host.memory(handle);
            guard(memory.scan !== undefined, 'signature scans are not available for this game');
            const sig = SignatureSchema.parse(JSON.parse(vm().getString(signature)));
            const at = memory.scan(sig);
            return at === null ? vm().null : vm().newString(at.toString());
        },
        log: (handle, message) => {
            const clean = vm()
                .getString(message)
                .replace(/[\r\n]+/g, ' ')
                .slice(0, MAX_LOG_CHARS);
            host.log(vm().getNumber(handle), clean);
        },
    } satisfies { [K in keyof SandboxHostApi]-?: HostFunction };
}
