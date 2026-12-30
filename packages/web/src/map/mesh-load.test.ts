import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetKeptMeshes, loadMeshAndAtlas } from './mesh-gl.js';
import { keepLoadingMesh } from './mesh-load.js';

/* a GS3D mesh of no triangles: a whole file, and small */
function emptyMesh(): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(32);
    bytes.set([...'GS3D'].map(c => c.charCodeAt(0)));
    new DataView(bytes.buffer).setUint32(4, 1, true);
    return bytes;
}

const images: FakeImage[] = [];
class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decoding = '';
    constructor() {
        images.push(this);
    }
    set src(_url: string) {
        queueMicrotask(() => this.onload?.());
    }
}
const fetched = vi.fn<() => Promise<Response>>();
const settle = () => new Promise<void>(done => setTimeout(done, 20));
const load = () => loadMeshAndAtlas('game', 'f1', 'r1');

beforeEach(() => {
    images.length = 0;
    fetched.mockReset().mockImplementation(() => Promise.resolve(new Response(emptyMesh())));
    vi.stubGlobal('fetch', fetched);
    vi.stubGlobal('Image', FakeImage);
    forgetKeptMeshes();
});
afterEach(() => vi.unstubAllGlobals());

describe('MAP-585: a floor’s mesh is read once, however many ask', () => {
    it('two callers at once share one request and one picture', async () => {
        const [a, b] = await Promise.all([load(), load()]);
        expect(a).not.toBeNull();
        expect(b).toBe(a);
        expect([fetched.mock.calls.length, images.length]).toEqual([1, 1]);
        expect(await load()).toBe(a);
        expect(fetched).toHaveBeenCalledTimes(1);
    });

    it('a load that failed, or gave a damaged file, is asked for afresh', async () => {
        fetched.mockRejectedValueOnce(new Error('lost'));
        expect(await Promise.all([load(), load()])).toEqual([null, null]);
        fetched.mockResolvedValueOnce(new Response('no mesh'));
        const damaged = await Promise.allSettled([load(), load()]);
        expect(damaged.map(r => r.status)).toEqual(['rejected', 'rejected']);
        expect(fetched).toHaveBeenCalledTimes(2);
        expect(await load()).not.toBeNull();
        expect(fetched).toHaveBeenCalledTimes(3);
    });

    it('PAIRING-72: a load in flight when the device was unpaired is not kept, nor joined', async () => {
        const old = load();
        forgetKeptMeshes();
        const next = load();
        expect(fetched).toHaveBeenCalledTimes(2);
        expect(await next).not.toBe(await old);
        forgetKeptMeshes();
        const late = load();
        forgetKeptMeshes();
        await late;
        await load();
        expect(fetched).toHaveBeenCalledTimes(4);
    });
});

describe('MAP-586: only a damaged file is said to need a rebuild', () => {
    const at = { gameId: 'game', layerId: 'f1', assetRev: 'r1', imageExt: 'webp' } as const;

    it('says so of a file that is no mesh', async () => {
        fetched.mockResolvedValueOnce(new Response('no mesh'));
        const problem = vi.fn();
        keepLoadingMesh(at, { loaded: () => undefined, problem });
        await settle();
        expect(problem.mock.calls).toEqual([['unreadable']]);
    });

    it('an error while it is drawn is not one: it goes to the page’s own problem log', async () => {
        const thrown: unknown[] = [];
        const onThrown = (e: unknown) => thrown.push(e);
        const others = process.listeners('unhandledRejection');
        process.removeAllListeners('unhandledRejection');
        process.on('unhandledRejection', onThrown);
        const problem = vi.fn();
        const broken = new Error('upload failed');
        keepLoadingMesh(at, {
            loaded: () => {
                throw broken;
            },
            problem,
        });
        await settle();
        process.off('unhandledRejection', onThrown);
        others.forEach(l => process.on('unhandledRejection', l));
        expect(problem).not.toHaveBeenCalled();
        expect(thrown).toEqual([broken]);
    });
});
