// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, meshWithCells } from '@gameslate/sdk';
import { useBaseMap } from './useBaseMap.js';
import { meshBuffers, type ParsedMeshData } from './mesh-gl.js';
import type * as MeshGl from './mesh-gl.js';
import { SpoilersProvider } from '../widgets/Spoilers.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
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

    it('an unreadable mesh is logged under gameslate:map, not rejected, and leaves the plan drawn', async () => {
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
