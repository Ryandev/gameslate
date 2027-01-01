// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, meshWithCells } from '@mabelguide/sdk';
import { useBaseMap } from './useBaseMap.js';
import { meshBuffers, type ParsedMeshData } from './mesh-gl.js';
import type * as MeshGl from './mesh-gl.js';
import { SpoilersProvider } from '../widgets/Spoilers.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { PAPER, sheetMesh } from '../testing/sheetMesh.js';
import { render } from '../testing/render.js';

const h = vi.hoisted(() => ({
    log: vi.fn(),
    load: vi.fn<() => Promise<ParsedMeshData | null>>(),
}));
vi.mock('debug', () => ({ default: () => h.log }));
vi.mock('./mesh-gl.js', async importActual => ({
    ...(await importActual<typeof MeshGl>()),
    loadMeshAndAtlas: h.load,
}));

/* a version 3 mesh by hand: one triangle, 3 vertices, in a cell */
function cellMesh(): ParsedMeshData {
    const bytes = new Uint8Array(32 + 3 * 36);
    bytes.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(bytes.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, 3, true);
    view.setUint32(12, 0, true);
    return {
        ...meshBuffers(meshWithCells(bytes, ['hall'])),
        atlasBitmap: { naturalWidth: 8, naturalHeight: 8 } as HTMLImageElement,
    };
}

const firstLayer = mapPanelProps().mapConfig.layers[0];
guardNotNull(firstLayer, 'the map has no floors');
const layer = {
    ...firstLayer,
    exploredWhen: { hall: { bit: { set: 'castleMap', index: 0, mask: 1 } } },
};
/* a tilted map whose layer hides cells and has a local mesh, and no vector plan to fall back on */
const view = {
    base: { hasMeshLayer: true, showRendered3d: true, renderedMapUrl: '', rawSvgUrl: 'x.svg' },
    isTiltedOrRotated: true,
    angles3d: { pitchDeg: 45 },
    vectorFloorplan: null,
} as unknown as Parameters<typeof useBaseMap>[1];

function Probe(props: { out: { kind?: string } }) {
    props.out.kind = useBaseMap(mapPanelProps(), view, layer, layer).kind;
    return null;
}
const mount = (out: { kind?: string }) =>
    render(
        <SpoilersProvider
            value={{ scope: { ...EVERYTHING_SCOPE, level: 'found' }, reveal: () => {} }}
        >
            <Probe out={out} />
        </SpoilersProvider>,
    );
const settle = () => act(() => new Promise<void>(done => setTimeout(done, 20)));

beforeEach(() => {
    h.log.mockClear();
    h.load.mockReset();
});

/* MAP-580, MAP-581: Mapville's door, scribbled shut and open, at Everything */
describe('MAP-581: a layer with drawnWhen is drawn by the cells it names, at Everything too', () => {
    const marked = { ...firstLayer, drawnWhen: { door_open: { flag: 'doorOpen' } } };
    it('hides cells and withholds the open door while its flag is off', async () => {
        h.load.mockResolvedValue(cellMesh());
        const out: { kind?: string; view?: string } = {};
        function Marks() {
            const base = useBaseMap(mapPanelProps(), view, marked, marked);
            out.kind = base.kind;
            out.view = base.cellView('door_open');
            return null;
        }
        render(
            <SpoilersProvider value={{ scope: EVERYTHING_SCOPE, reveal: () => {} }}>
                <Marks />
            </SpoilersProvider>,
        );
        await settle();
        expect(out.view).toBe('withheld');
        expect(out.kind).toBe('mesh');
    });
});

describe('MAP-97: a layer that hides cells is drawn by its mesh only once it is read as naming cells', () => {
    it('a mesh that names cells draws the mesh, and logs nothing', async () => {
        h.load.mockResolvedValue(cellMesh());
        const out: { kind?: string } = {};
        mount(out);
        await settle();
        expect(out.kind).toBe('mesh');
        expect(h.log).not.toHaveBeenCalled();
    });

    it('an unreadable mesh is logged under mabel:map, not rejected, and leaves the plan drawn', async () => {
        const boom = new Error('GS3D: cut short');
        h.load.mockRejectedValue(boom);
        const unhandled = vi.fn();
        process.on('unhandledRejection', unhandled);
        const out: { kind?: string } = {};
        mount(out);
        await settle();
        process.off('unhandledRejection', unhandled);
        expect(h.log).toHaveBeenCalledWith('mesh unreadable for %s: %O', 'f1', boom);
        expect(unhandled).not.toHaveBeenCalled();
        /* meshCells stayed null: not the mesh, which a layer hiding cells needs to know names them */
        expect(out.kind).toBe('none');
    });
});

/* a flat sheet that is only a mesh, in Render: Silent Hill's paper map (2026-12-29) */
describe('MAP-585, MAP-586: a picture that does not load is asked for again, and said', () => {
    const flat = {
        ...view,
        base: { hasMeshLayer: true, showRendered3d: true, renderedMapUrl: null, rawSvgUrl: 'x' },
        isTiltedOrRotated: false,
        angles3d: { pitchDeg: 90 },
    } as typeof view;
    const outlined = { ...flat, base: { ...flat.base, showRendered3d: false } } as typeof view;
    const watch = (v: typeof view) => {
        const out: { base?: ReturnType<typeof useBaseMap> } = {};
        function Sheet() {
            out.base = useBaseMap(mapPanelProps(), v, layer, layer);
            return null;
        }
        const r = render(
            <SpoilersProvider value={{ scope: EVERYTHING_SCOPE, reveal: () => {} }}>
                <Sheet />
            </SpoilersProvider>,
        );
        return { out, unmount: r.unmount };
    };
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('one failed request: says so, asks again, then draws and says nothing', async () => {
        h.load.mockResolvedValueOnce(null).mockResolvedValue(cellMesh());
        const { out, unmount } = watch(flat);
        await pass(0);
        expect(out.base?.pictureProblem?.text).toMatch(/couldn’t be loaded from the PC/);
        await pass(1000);
        expect(h.load).toHaveBeenCalledTimes(2);
        expect(out.base?.kind).toBe('mesh');
        expect(out.base?.pictureProblem).toBeNull();
        unmount();
    });

    it('keeps asking while it fails, and stops when the Map goes', async () => {
        h.load.mockResolvedValue(null);
        const { unmount } = watch(flat);
        await pass(60_000);
        const asked = h.load.mock.calls.length;
        expect(asked).toBeGreaterThan(5);
        expect(asked).toBeLessThan(10);
        unmount();
        await pass(60_000);
        expect(h.load).toHaveBeenCalledTimes(asked);
    });

    it('a damaged file is said, and not asked for again', async () => {
        h.load.mockRejectedValue(new Error('GS3D: cut short'));
        const { out, unmount } = watch(flat);
        await pass(60_000);
        expect(h.load).toHaveBeenCalledTimes(1);
        expect(out.base?.pictureProblem?.text).toMatch(/can’t be read/);
        unmount();
    });

    it('makes no 3D canvas for a floor it could not read, so a device with none says the true reason (MAP-598)', async () => {
        h.load.mockResolvedValueOnce(null).mockResolvedValue(cellMesh());
        const { out, unmount } = watch(flat);
        await pass(0);
        /* not "being read": the floor before it isn't held through every retry */
        expect(out.base).toMatchObject({ kind: 'mesh', meshUnread: true, meshPending: false });
        await pass(1000);
        expect(out.base).toMatchObject({ kind: 'mesh', meshUnread: false, meshPending: false });
        unmount();
    });

    it('says nothing of the picture in Outline, which draws none', async () => {
        h.load.mockResolvedValue(null);
        const { out, unmount } = watch(outlined);
        await pass(3000);
        expect(out.base?.pictureProblem).toBeNull();
        unmount();
    });

    it('a device that draws no 3D gets the plan, the reason and a Retry (MAP-587)', async () => {
        h.load.mockResolvedValue(cellMesh());
        const { out, unmount } = watch(flat);
        await pass(0);
        act(() => out.base?.onNoGraphics('no-context'));
        expect(out.base?.kind).not.toBe('mesh');
        expect(out.base?.pictureProblem?.text).toMatch(/This device can’t draw/);
        act(() => out.base?.pictureProblem?.retry?.());
        expect(out.base?.kind).toBe('mesh');
        expect(out.base?.pictureProblem).toBeNull();
        unmount();
    });
});

/* Silent Hill on an old iPad showed Next's mark and no map: a 3D canvas that drew nothing and said
 * nothing (2026-12-30) */
describe('MAP-598: a mesh that is a flat picture is drawn as one, never by the 3D canvas', () => {
    const paper = (): ParsedMeshData => ({
        ...meshBuffers(sheetMesh(PAPER)),
        atlasBitmap: { src: 's.webp', naturalWidth: 200, naturalHeight: 170 } as HTMLImageElement,
    });
    const seenAs = (over: object) => {
        const v = {
            ...view,
            base: { hasMeshLayer: true, showRendered3d: true, renderedMapUrl: null },
            isTiltedOrRotated: false,
            angles3d: { pitchDeg: 90 },
            ...over,
        } as unknown as typeof view;
        const all: ReturnType<typeof useBaseMap>[] = [];
        function Sheet() {
            all.push(useBaseMap(mapPanelProps(), v, layer, layer));
            return null;
        }
        render(
            <SpoilersProvider value={{ scope: EVERYTHING_SCOPE, reveal: () => {} }}>
                <Sheet />
            </SpoilersProvider>,
        );
        return all;
    };

    it.each([
        ['from above', {}],
        ['tilted', { isTiltedOrRotated: true, angles3d: { pitchDeg: 45 } }],
    ])('%s: no canvas while it is read, then the sheet', async (_how, over) => {
        h.load.mockResolvedValue(paper());
        const all = seenAs(over);
        await settle();
        for (const b of all) expect(b.kind === 'mesh' && !b.meshPending).toBe(false);
        expect(all.at(-1)).toMatchObject({ kind: 'sheet', meshPending: false });
        expect(all.at(-1)?.sheet?.pieces).toHaveLength(3);
    });

    it('stays on a device that has just refused 3D graphics, with nothing to say', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}'))),
        );
        h.load.mockResolvedValue(paper());
        const all = seenAs({});
        await settle();
        act(() => all.at(-1)?.onNoGraphics('gl-error'));
        expect(all.at(-1)).toMatchObject({ kind: 'sheet', pictureProblem: null });
        vi.unstubAllGlobals();
    });

    it('any other mesh is still the 3D canvas, once it is read', async () => {
        h.load.mockResolvedValue(cellMesh());
        const all = seenAs({});
        await settle();
        expect(all.at(-1)).toMatchObject({ kind: 'mesh', meshPending: false, sheet: null });
    });
});

describe('MAP-600: a refused picture is that floor\u2019s alone, a device without 3D every floor\u2019s', () => {
    const v = {
        ...view,
        base: { hasMeshLayer: true, showRendered3d: true, renderedMapUrl: null },
        isTiltedOrRotated: false,
        angles3d: { pitchDeg: 90 },
    } as unknown as typeof view;
    type Shown = { layer: typeof firstLayer; gameId: string };
    const home: Shown = { layer: firstLayer, gameId: 'g1' };
    const otherFloor: Shown = { ...home, layer: { ...firstLayer, id: 'f2' } };
    const otherGame: Shown = { ...home, gameId: 'g2' };

    async function shownAt() {
        const out: { base?: ReturnType<typeof useBaseMap> } = {};
        const go: { to?: (s: Shown) => void } = {};
        function Floor() {
            const [at, setAt] = useState(home);
            go.to = setAt;
            out.base = useBaseMap(mapPanelProps({ gameId: at.gameId }), v, at.layer, at.layer);
            return null;
        }
        render(
            <SpoilersProvider value={{ scope: EVERYTHING_SCOPE, reveal: () => {} }}>
                <Floor />
            </SpoilersProvider>,
        );
        await settle();
        return {
            out,
            show: async (s: Shown) => {
                act(() => go.to?.(s));
                await settle();
            },
        };
    }
    beforeEach(() => {
        h.load.mockImplementation(() => Promise.resolve(cellMesh()));
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}'))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it.each([
        ['upload-refused', 'floor', otherFloor],
        ['gl-error', 'floor', otherFloor],
        ['upload-refused', 'game', otherGame],
        ['gl-error', 'game', otherGame],
    ] as const)('%s: another %s is drawn in 3D', async (why, _what, other) => {
        const { out, show } = await shownAt();
        act(() => out.base?.onNoGraphics(why));
        expect(out.base?.kind).not.toBe('mesh');
        expect(out.base?.pictureProblem?.text).toMatch(/This device can’t draw/);
        await show(other);
        expect(out.base).toMatchObject({ kind: 'mesh', pictureProblem: null });
        /* back on the floor that was refused: still said, and Retry clears it */
        await show(home);
        expect(out.base?.kind).not.toBe('mesh');
        act(() => out.base?.pictureProblem?.retry?.());
        expect(out.base).toMatchObject({ kind: 'mesh', pictureProblem: null });
    });

    it.each(['no-context', 'no-shader', 'contexts-lost'] as const)(
        '%s: every floor says so until Retry',
        async why => {
            const { out, show } = await shownAt();
            act(() => out.base?.onNoGraphics(why));
            await show(otherFloor);
            expect(out.base?.kind).not.toBe('mesh');
            expect(out.base?.pictureProblem?.text).toMatch(/This device can’t draw/);
            act(() => out.base?.pictureProblem?.retry?.());
            expect(out.base).toMatchObject({ kind: 'mesh', pictureProblem: null });
        },
    );
});

describe('MAP-598: after another floor was refused, a paper map being read says nothing of the device (#1165)', () => {
    const v = {
        ...view,
        base: { hasMeshLayer: true, showRendered3d: true, renderedMapUrl: null },
        isTiltedOrRotated: false,
        angles3d: { pitchDeg: 90 },
    } as unknown as typeof view;
    const paperRead = (): ParsedMeshData => ({
        ...meshBuffers(sheetMesh(PAPER)),
        atlasBitmap: { src: 's.webp', naturalWidth: 200, naturalHeight: 170 } as HTMLImageElement,
    });
    const paperFloor = { ...layer, id: 'paper' };
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    async function refusedThenPaper(paperLoads: () => Promise<ParsedMeshData | null>) {
        const out: { base?: ReturnType<typeof useBaseMap> } = {};
        const go: { to?: (l: typeof layer) => void } = {};
        function Floor() {
            const [at, setAt] = useState(layer);
            go.to = setAt;
            out.base = useBaseMap(mapPanelProps(), v, at, at);
            return null;
        }
        h.load.mockImplementation(() => Promise.resolve(cellMesh()));
        const r = render(
            <SpoilersProvider value={{ scope: EVERYTHING_SCOPE, reveal: () => {} }}>
                <Floor />
            </SpoilersProvider>,
        );
        await pass(0);
        act(() => out.base?.onNoGraphics('no-context'));
        expect(out.base?.pictureProblem?.text).toMatch(/This device can’t draw/);
        h.load.mockImplementation(paperLoads);
        act(() => go.to?.(paperFloor));
        return { out, unmount: r.unmount };
    }
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('says nothing of the device while the sheet is being read, then draws it', async () => {
        let give: (d: ParsedMeshData) => void = () => {};
        const { out, unmount } = await refusedThenPaper(
            () => new Promise<ParsedMeshData>(done => (give = done)),
        );
        await pass(0);
        expect(out.base?.pictureProblem).toBeNull();
        give(paperRead());
        await pass(0);
        expect(out.base).toMatchObject({ kind: 'sheet', pictureProblem: null });
        unmount();
    });

    it('a sheet whose request fails once says the PC’s words, asks again and draws', async () => {
        let asked = 0;
        const { out, unmount } = await refusedThenPaper(() =>
            Promise.resolve(++asked === 1 ? null : paperRead()),
        );
        await pass(0);
        expect(out.base?.pictureProblem?.text).toMatch(/couldn’t be loaded from the PC/);
        await pass(1000);
        expect(out.base).toMatchObject({ kind: 'sheet', pictureProblem: null });
        unmount();
    });

    it('a map that is read and is no sheet still says the device can’t draw it', async () => {
        const { out, unmount } = await refusedThenPaper(() => Promise.resolve(cellMesh()));
        await pass(0);
        expect(out.base?.pictureProblem?.text).toMatch(/This device can’t draw/);
        unmount();
    });
});

describe('MAP-586: a drawing that did not come leaves no blank Map unsaid', () => {
    const hiding = (settled: boolean) =>
        ({
            ...view,
            base: { hasMeshLayer: false, showRendered3d: false, renderedMapUrl: null },
            isTiltedOrRotated: false,
            floorplanSettled: settled,
        }) as unknown as typeof view;
    it.each([
        [false, null],
        [true, 'This map couldn’t be loaded from the PC.'],
    ])('its fetch finished: %s', (settled, text) => {
        const out: { said?: string | null } = {};
        function Drawing() {
            const said = useBaseMap(mapPanelProps(), hiding(settled), layer, layer).pictureProblem;
            out.said = said?.text ?? null;
            return null;
        }
        render(
            <SpoilersProvider
                value={{ scope: { ...EVERYTHING_SCOPE, level: 'found' }, reveal: () => {} }}
            >
                <Drawing />
            </SpoilersProvider>,
        );
        expect(out.said).toBe(text);
    });
});
