import type { CellView, CloseUp, CloseUpImage } from '@mabelguide/sdk';
import { retryDelayMs } from '../session/retryDelay.js';
import type { MapMode } from './map-mode.js';

/*
 * MAP-606 to MAP-613: which close pictures of a floor's rooms to draw, load and drop. One pure
 * choice: no React, DOM, network or clock (`nowMs` comes in), so every branch is a table row.
 */

/** What the close pictures held may add up to: width x height x 4, leaving an iPad on iPadOS 16.7
 * room for the flat picture and its stand-in (MAP-569). */
export const CLOSE_UP_BUDGET_BYTES = 64 * 1024 * 1024;
/** Loads in flight at once. */
export const CLOSE_UP_MAX_LOADING = 4;
/** Once drawn, a picture stays until the zoom is under this share of `from`. */
export const CLOSE_UP_STEP_BACK = 0.9;
/** The smallest share of the device pixels a box covers that a picture must have. */
export const CLOSE_UP_MIN_PIXEL_SHARE = 0.75;

export interface CloseUpPick {
    cell: string;
    imageId: string;
}

export interface CloseUpHeld extends CloseUpPick {
    floorKey: string;
    /** decoding: asked for and not on the screen yet; drawn: decoded */
    state: 'decoding' | 'drawn';
}

export interface CloseUpInput {
    /** the floor shown: what is held for another floor is dropped */
    floorKey: string;
    closeUp: CloseUp;
    /** MAP-19: only a cell this says is `shown` gets a picture, or is named anywhere */
    cellView: CellView;
    zoom: number;
    /** the part of the floor on the screen, in the floor's viewBox units */
    view: { x: number; y: number; width: number; height: number };
    cssPixelsPerUnit: number;
    devicePixelRatio: number;
    /** a pinch is going on */
    zooming: boolean;
    mode: MapMode;
    /** the map is tilted or turned */
    tilted: boolean;
    /** `active` of the call before, for the step back */
    wasActive: boolean;
    held: readonly CloseUpHeld[];
    /** the ids `assets-manifest.json` lists as built; one not here is not asked for */
    built: ReadonlySet<string>;
    /** an id the PC didn't answer: how many tries failed, and when the last did */
    failed: Readonly<Record<string, { failures: number; atMs: number }>>;
    nowMs: number;
    /** left out: 64 MB */
    budgetBytes?: number;
}

export interface CloseUpPlan {
    /** to hand back as `wasActive` */
    active: boolean;
    /** decoded pictures to show; the flat drawing of these cells is not drawn */
    draw: CloseUpPick[];
    /** to start loading now, nearest the middle first, at most 4 at a time */
    load: CloseUpPick[];
    /** out of the page, `src` cleared */
    drop: CloseUpPick[];
}

type Cell = CloseUp['cells'][string];
type Rect = CloseUpInput['view'];

const NO_IMAGE: CloseUpImage = { id: '', width: 0, height: 0 };

export const imageBytes = (image: Pick<CloseUpImage, 'width' | 'height'>): number =>
    image.width * image.height * 4;

const touches = (box: Cell['box'], r: Rect): boolean =>
    box[0] <= r.x + r.width &&
    box[0] + box[2] >= r.x &&
    box[1] <= r.y + r.height &&
    box[1] + box[3] >= r.y;

const distanceToMiddle = (box: Cell['box'], view: Rect): number =>
    Math.hypot(
        box[0] + box[2] / 2 - (view.x + view.width / 2),
        box[1] + box[3] / 2 - (view.y + view.height / 2),
    );

const key = (pick: CloseUpPick): string => `${pick.cell}\n${pick.imageId}`;
const asPick = (h: CloseUpPick): CloseUpPick => ({ cell: h.cell, imageId: h.imageId });

/** MAP-609: the place in `images` of the smallest picture with at least 0.75 of the device pixels
 * the box covers, else of the biggest. */
function sizeChoice(cell: Cell, deviceUnits: number): number {
    const covered = cell.box[2] * deviceUnits * (cell.box[3] * deviceUnits);
    const enough = cell.images.findIndex(
        image => image.width * image.height >= CLOSE_UP_MIN_PIXEL_SHARE * covered,
    );
    return enough === -1 ? cell.images.length - 1 : enough;
}

/** MAP-606, MAP-612: whether close pictures are in use now. */
function isActive(input: CloseUpInput): boolean {
    if (input.mode === 'outline' || input.tilted) return false;
    if (input.zooming) return input.wasActive;
    const { from } = input.closeUp;
    return input.zoom >= from || (input.wasActive && input.zoom >= CLOSE_UP_STEP_BACK * from);
}

interface Candidate {
    cell: string;
    distance: number;
    inView: boolean;
    /** the chosen picture's place in the cell's images */
    index: number;
}

/** MAP-607, MAP-608: the shown cells whose box touches the screen or half a screen round it,
 * nearest the middle first. */
function candidatesOf(input: CloseUpInput): Candidate[] {
    const { view } = input;
    const around = {
        x: view.x - view.width / 2,
        y: view.y - view.height / 2,
        width: view.width * 2,
        height: view.height * 2,
    };
    const deviceUnits = input.cssPixelsPerUnit * input.devicePixelRatio;
    return Object.entries(input.closeUp.cells)
        .filter(([cell, c]) => input.cellView(cell) === 'shown' && touches(c.box, around))
        .map(([cell, c]) => ({
            cell,
            distance: distanceToMiddle(c.box, view),
            inView: touches(c.box, view),
            index: sizeChoice(c, deviceUnits),
        }))
        .sort((a, b) => a.distance - b.distance);
}

/**
 * MAP-610: the built pictures in view must fit by themselves. While they don't, the biggest takes its
 * smaller image; when every one is at its smallest and still too much, the one furthest from the
 * middle keeps its flat drawing (it is left out of what is returned).
 */
function fitInView(
    candidates: readonly Candidate[],
    cells: CloseUp['cells'],
    built: ReadonlySet<string>,
    budgetBytes: number,
): Candidate[] {
    const kept = candidates.map(c => ({ ...c }));
    const chosenOf = (c: Candidate): CloseUpImage | undefined => cells[c.cell]?.images[c.index];
    const bytesOf = (c: Candidate): number => imageBytes(chosenOf(c) ?? NO_IMAGE);
    /* a chosen picture that is not built is never loaded: it takes no budget and gives way to no
     * one, and its room keeps its flat drawing whatever smaller size is built (MAP-613) */
    const inView = (): Candidate[] =>
        kept.filter(c => c.inView && built.has(chosenOf(c)?.id ?? ''));
    while (inView().reduce((n, c) => n + bytesOf(c), 0) > budgetBytes) {
        const biggest = inView()
            .filter(c => c.index > 0)
            .sort((a, b) => bytesOf(b) - bytesOf(a) || b.distance - a.distance)[0];
        if (biggest) {
            biggest.index -= 1;
            continue;
        }
        const furthest = inView().sort((a, b) => b.distance - a.distance)[0];
        if (!furthest) break;
        kept.splice(kept.indexOf(furthest), 1);
    }
    return kept;
}

/** What is held now, and what is to go: the plan changes both as it decides. */
class Ledger {
    readonly held: Array<CloseUpPick & { state: CloseUpHeld['state'] }>;
    readonly drop: CloseUpPick[] = [];

    constructor(
        held: readonly CloseUpHeld[],
        readonly sizeOf: (pick: CloseUpPick) => number,
    ) {
        this.held = [...held];
    }

    release(h: CloseUpPick): void {
        const at = this.held.findIndex(x => key(x) === key(h));
        if (at !== -1) this.held.splice(at, 1);
        this.drop.push(asPick(h));
    }

    has(pick: CloseUpPick): boolean {
        return this.held.some(h => key(h) === key(pick));
    }

    bytes(): number {
        return this.held.reduce((n, h) => n + this.sizeOf(h), 0);
    }
}

/** MAP-611: what is held for another floor, a cell not shown now, an image the layer no longer
 * names, or any of it while nothing is drawn, goes. */
function releaseStale(ledger: Ledger, input: CloseUpInput, active: boolean): void {
    const cells = input.closeUp.cells;
    const otherFloor = new Set(input.held.filter(h => h.floorKey !== input.floorKey).map(key));
    for (const h of [...ledger.held]) {
        const names = cells[h.cell]?.images.some(i => i.id === h.imageId) ?? false;
        const stays =
            active && !otherFloor.has(key(h)) && names && input.cellView(h.cell) === 'shown';
        if (!stays) ledger.release(h);
    }
}

/** The held pictures of a cell the plan wants `image` for: what to show, and what else to let go
 * (the old size stays on the screen only until the wanted one is decoded). */
function settleCell(ledger: Ledger, cell: string, image: CloseUpImage | undefined): CloseUpPick[] {
    const own = ledger.held.filter(h => h.cell === cell);
    const ready = own.find(h => h.imageId === image?.id && h.state === 'drawn');
    const bridge = own
        .filter(h => h.state === 'drawn')
        .sort((a, b) => ledger.sizeOf(b) - ledger.sizeOf(a))[0];
    const shownOne = ready ?? bridge;
    for (const h of own) if (h !== shownOne && h.imageId !== image?.id) ledger.release(h);
    return shownOne ? [asPick(shownOne)] : [];
}

/** MAP-613: one that failed is asked again only at the existing retry pace. */
function dueAgain(imageId: string, input: CloseUpInput): boolean {
    const failed = input.failed[imageId];
    return !failed || input.nowMs - failed.atMs >= retryDelayMs(failed.failures);
}

/**
 * MAP-608, MAP-610: what to start loading, nearest first, with at most 4 in flight and held
 * never past the budget. Pictures held out of reach of the screen go first, the furthest first;
 * then the old size of the room itself, so its flat drawing shows until the new one is there.
 */
function chooseLoads(
    ledger: Ledger,
    input: CloseUpInput,
    wanted: ReadonlyMap<string, CloseUpImage | undefined>,
    { inViewCells, budgetBytes }: { inViewCells: ReadonlySet<string>; budgetBytes: number },
): CloseUpPick[] {
    const cells = input.closeUp.cells;
    const inFlight = ledger.held.filter(h => h.state === 'decoding').length;
    const load: CloseUpPick[] = [];
    for (const [cell, image] of wanted) {
        if (!image || inFlight + load.length >= CLOSE_UP_MAX_LOADING) break;
        const next = { cell, imageId: image.id };
        if (ledger.has(next) || !input.built.has(image.id) || !dueAgain(image.id, input)) continue;
        const bytes = imageBytes(image);
        /* only what is out of view can make room, the furthest first; a load in the ring takes
         * none that is nearer the middle than itself, or the two would trade places for ever */
        const distanceOf = (pick: CloseUpPick): number =>
            distanceToMiddle(cells[pick.cell]?.box ?? [0, 0, 0, 0], input.view);
        const own = distanceOf(next);
        const far = ledger.held
            .filter(
                h =>
                    h.cell !== cell &&
                    !inViewCells.has(h.cell) &&
                    (inViewCells.has(cell) || distanceOf(h) > own),
            )
            .sort((a, b) => distanceOf(b) - distanceOf(a));
        for (const f of far) {
            if (ledger.bytes() + bytes <= budgetBytes) break;
            ledger.release(f);
        }
        if (ledger.bytes() + bytes > budgetBytes) {
            const old = ledger.held.find(h => h.cell === cell);
            const without = ledger.bytes() - (old ? imageBytes(imageOf(cells, old)) : 0);
            if (!old || without + bytes > budgetBytes) continue;
            ledger.release(old);
        }
        load.push(next);
        ledger.held.push({ ...next, state: 'decoding' });
    }
    return load;
}

const imageOf = (cells: CloseUp['cells'], pick: CloseUpPick): CloseUpImage =>
    cells[pick.cell]?.images.find(i => i.id === pick.imageId) ?? NO_IMAGE;

export function closeUpPlan(input: CloseUpInput): CloseUpPlan {
    const active = isActive(input);
    const cells = input.closeUp.cells;
    const ledger = new Ledger(input.held, pick => imageBytes(imageOf(cells, pick)));
    releaseStale(ledger, input, active);
    const drawnHeld = (): CloseUpPick[] => ledger.held.filter(h => h.state === 'drawn').map(asPick);
    if (input.zooming) return { active, draw: drawnHeld(), load: [], drop: ledger.drop };
    if (!active) return { active, draw: [], load: [], drop: ledger.drop };

    const reach = candidatesOf(input);
    const budgetBytes = input.budgetBytes ?? CLOSE_UP_BUDGET_BYTES;
    const chosen = fitInView(reach, cells, input.built, budgetBytes);
    const wanted = new Map(chosen.map(c => [c.cell, cells[c.cell]?.images[c.index]] as const));
    /* a room left to its flat drawing holds nothing */
    for (const h of [...ledger.held])
        if (reach.some(c => c.cell === h.cell) && !wanted.has(h.cell)) ledger.release(h);
    const settled = [...wanted].flatMap(([cell, image]) => settleCell(ledger, cell, image));
    const inViewCells = new Set(reach.filter(c => c.inView).map(c => c.cell));
    /* MAP-606: in the step back, under `from`, what is held stays and nothing new is asked for */
    const load =
        input.zoom < input.closeUp.from
            ? []
            : chooseLoads(ledger, input, wanted, { inViewCells, budgetBytes });
    /* a picture held for a room out of reach is still drawn, while it is held */
    const far = ledger.held.filter(h => h.state === 'drawn' && !wanted.has(h.cell)).map(asPick);
    const draw = [...settled, ...far].filter(p => ledger.has(p));
    return { active, draw, load, drop: ledger.drop };
}
