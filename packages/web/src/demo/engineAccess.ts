import { EngineMemory } from './engineMemory.js';
import type { RunningEngine } from './engineBridge.js';
import { guard } from '@mabelguide/sdk';

/** The slice of the engine's exports this page uses (shell.js loads them into its own window). */
interface EngineModule {
    HEAPU8: unknown;
    _gs_mobj_thinker: unknown;
}

const isBytes = (v: unknown): v is Uint8Array =>
    Object.prototype.toString.call(v) === '[object Uint8Array]';

function moduleOf(win: Window): EngineModule | null {
    const m: unknown = Reflect.get(win, 'Module');
    if (typeof m !== 'object' || m === null) return null;
    return {
        HEAPU8: Reflect.get(m, 'HEAPU8'),
        _gs_mobj_thinker: Reflect.get(m, '_gs_mobj_thinker'),
    };
}

/**
 * The engine's memory for the plugin, or null while the engine has not started (no memory yet).
 * The memory is the engine's one fixed block, looked up on every read; the function index that
 * marks a map object is asked of the engine, which is the only one that knows it.
 */
export function engineMemoryOf(engine: RunningEngine): EngineMemory | null {
    const m = moduleOf(engine.window);
    if (!m || !isBytes(m.HEAPU8) || typeof m._gs_mobj_thinker !== 'function') return null;
    const index: unknown = Reflect.apply(
        m._gs_mobj_thinker,
        Reflect.get(engine.window, 'Module'),
        [],
    );
    if (typeof index !== 'number' || !Number.isInteger(index) || index <= 0) return null;
    const memory = (): Uint8Array => {
        const now = moduleOf(engine.window)?.HEAPU8;
        guard(isBytes(now), 'the engine has no memory');
        return new Uint8Array(now.buffer, now.byteOffset, now.byteLength);
    };
    return new EngineMemory(memory, engine.info, { P_MobjThinker: index });
}
