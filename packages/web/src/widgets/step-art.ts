import type { CellView, GameState, MapLayer, SpoilerLevel } from '@mabelguide/sdk';
import type { ParsedVectorFloorplan } from '../map/floorplan.js';

/*
 * The picture of a walkthrough step (MISSIONS-42 to 44): the piece of its place's own map around
 * its pin, and who or what it is about in front. Pure, so what may be drawn is tested apart.
 */

/** What a floor that names cells needs for the Map's own cut of its picture (SPOILERS-85). */
export interface PlaceCells {
    layer: MapLayer;
    /** the floor's drawing, whose shapes tag the cells */
    planUrl: string;
    viewBox: readonly [number, number];
    state: GameState | null;
    /** the cell the step's pin is in, drawn once its directions are open */
    pinCell?: string;
    /** the level to cut by when it isn't the page's: a revealed row is drawn as "Everything" does */
    level?: SpoilerLevel;
}

/** The picture cut to the cells the Map draws now: the drawing and which cells are shown. */
export interface PlaceCut {
    plan: ParsedVectorFloorplan;
    cellView: CellView;
    layer: MapLayer;
    viewBox: readonly [number, number];
}

export interface PlacePicture {
    /** the built Render picture of a floor */
    url: string;
    /** where the step's pin is in it, as a fraction of its width and height; none: the whole
     * place's picture, the step having no pin */
    at: { fu: number; fv: number } | null;
    /** set where the floor names cells: the picture is then cut by `useCutArt` (SPOILERS-85) */
    cells?: PlaceCells;
    /** set by `useCutArt`: what to draw instead of the whole picture */
    cut?: PlaceCut;
}

export interface StepArt {
    place: PlacePicture | null;
    /** the built pictures of who or what the step is about, at most two */
    subjects: readonly string[];
}

/** Whether there is anything to draw: a step with neither is drawn as before (MISSIONS-50). */
export function hasArt(art: StepArt | null | undefined): art is StepArt {
    return art !== null && art !== undefined && (art.place !== null || art.subjects.length > 0);
}

/**
 * SPOILERS-53: a picture is a spoiler of its own. Below "Everything" only a step done, or the
 * next one, may have its picture drawn or loaded; the next one waits for its directions to be
 * open (`hinted`: Hint at "Only what I've found", Show how at "Where to go next", SPOILERS-79).
 */
export function mayShowArt(
    level: SpoilerLevel,
    step: { done: boolean; next: boolean; named?: boolean },
    hinted: boolean,
): boolean {
    /* named: the level already draws the step itself (revealed, or its pack's reveal holds), so
     * its picture is as safe as its title */
    if (level === 'all' || step.done || step.named === true) return true;
    return step.next && hinted;
}

/** A picture this tall or less is a game's small icon (Castlevania's items are 16 px): scaled up
 * without smoothing, where a large model keeps its smoothing and doesn't come out speckled. */
export const SMALL_ART_PX = 48;

/** `naturalHeight` is 0 until the picture has loaded, which is no size to judge by. */
export const isSmallArt = (naturalHeight: number): boolean =>
    naturalHeight > 0 && naturalHeight <= SMALL_ART_PX;

export type ArtAllowance = 'full' | 'place' | 'none';

/**
 * SPOILERS-53, SPOILERS-55, SPOILERS-79: how much of a step's picture is drawn. Below "Everything",
 * before its directions are open, the next step's picture is its place alone, and only once the
 * place has been visited.
 */
export function artAllowance(
    level: SpoilerLevel,
    step: { done: boolean; next: boolean; named?: boolean },
    hinted: boolean,
    placeVisited: boolean,
): ArtAllowance {
    if (mayShowArt(level, step, hinted)) return 'full';
    return step.next && placeVisited ? 'place' : 'none';
}
