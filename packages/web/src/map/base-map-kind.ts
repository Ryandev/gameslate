/* 'sheet': a mesh that is a flat picture (MAP-598), which useBaseMap knows once it is read */
export type BaseMapKind =
    'mesh' | 'sheet' | 'rendered' | 'rendered-cells' | 'vector' | 'raw' | 'none';

interface BaseMapFacts {
    hasMesh: boolean;
    tilted: boolean;
    showRendered: boolean;
    pitchDeg: number;
    hasRenderedUrl: boolean;
    hasVector: boolean;
    hidesCells?: boolean;
    /** the layer names close pictures of its rooms (MAP-614): the render is then drawn by its cells, whatever the level */
    hasCloseUp?: boolean;
    /** whether its mesh names cells (GS3D version 3): null until the mesh has been read (MAP-97) */
    meshCells?: boolean | null;
}

/* The mesh is the view: tilted or turned, or the 3D view below flat. */
const meshIsView = (o: BaseMapFacts) =>
    o.hasMesh && (o.tilted || (o.showRendered && o.pitchDeg < 89.2));

/* A layer hiding cells: the mesh when it names its cells, else the vector plan or the render cut to it. */
function hiddenCellsKind(o: BaseMapFacts): BaseMapKind {
    if (
        o.meshCells === true &&
        (meshIsView(o) || (o.hasMesh && o.showRendered && !o.hasRenderedUrl))
    )
        return 'mesh';
    if (!o.hasVector) return 'none';
    return o.showRendered && o.hasRenderedUrl && !o.tilted ? 'rendered-cells' : 'vector';
}

/**
 * The 3D mesh while tilted/rotated (or for the 3D view), else the render, the vector plan, the SVG.
 * A layer hiding cells (MAP-19) is drawn by the vector plan, the one drawing that knows its cells,
 * or by the render cut to the plan's drawn cells (MAP-27), and by nothing until the plan has
 * loaded; by the mesh only when it names its cells (MAP-97), never by one that doesn't.
 */
export function baseMapKind(o: BaseMapFacts): BaseMapKind {
    if (o.hidesCells) return hiddenCellsKind(o);
    if (meshIsView(o)) return 'mesh';
    /* a floor with close pictures draws its render through the cells too, at the level that holds none back: it is where the pictures go */
    if (o.showRendered && o.hasRenderedUrl)
        return o.hasCloseUp === true && o.hasVector ? 'rendered-cells' : 'rendered';
    /* A mesh but no pre-rendered image (Doom): the mesh, seen from above, is the textured view */
    if (o.hasMesh && o.showRendered) return 'mesh';
    return o.hasVector ? 'vector' : 'raw';
}
