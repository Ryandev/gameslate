import { evaluate } from '../condition.js';
import type { GameManifest, MapLayer } from '../registry-schema.js';
import { spoilerView, type SpoilerView } from '../spoilers.js';
import { type SpoilerLevel } from '../spoilers-schema.js';
import type { CollectibleEntry } from '../catalogue/catalogue-schema.js';
import type { CollectibleStatus } from '../status.js';
import type { NavGraph } from '../navigation-schema.js';
import type { GameState } from '../types-schema.js';

/*
 * MAP-19: which cells of a map layer's drawing the spoiler level draws. A cell its layer's
 * `exploredWhen` says is explored is drawn; one not explored is a flat fog at level 2 and left
 * out at level 1, drawn at level 3; a cell it doesn't name, or whose condition isn't read, is
 * drawn (unknown is never "not explored", fail-loud.md).
 *
 * The web's map draws by it, and a plugin's test asks it what a level draws of its own layers, so
 * the rule has one copy (mabelguide-ps1 copied it into a test until sdk 0.7.3).
 */

export type CellView = (cell: string | undefined) => SpoilerView;

const DRAWN: CellView = () => 'shown';

type CellLayer = Pick<MapLayer, 'exploredWhen' | 'secretWhen' | 'drawnWhen'>;

export function cellViewFor(
    layer: CellLayer,
    state: GameState | null,
    level: SpoilerLevel,
): CellView {
    const spoilers = spoilerCellView(layer, state, level);
    const drawn = layer.drawnWhen;
    if (!drawn) return spoilers;
    /* MAP-580: a mark the game makes is its state, not a spoiler, so it is read first, at every
     * level, and an unread one draws nothing */
    return cell => {
        const needs = cell !== undefined && Object.hasOwn(drawn, cell) ? drawn[cell] : undefined;
        if (needs && (!state || evaluate(needs, state) !== 'met')) return 'withheld';
        return spoilers(cell);
    };
}

function spoilerCellView(layer: CellLayer, state: GameState | null, level: SpoilerLevel): CellView {
    const when = layer.exploredWhen;
    const secret = layer.secretWhen;
    if ((!when && !secret) || level === 'all') return DRAWN;
    return cell => {
        /* MAP-170: a shut secret cell is nothing, never a fog, and an unread one stays shut */
        const shut =
            cell !== undefined && secret && Object.hasOwn(secret, cell) ? secret[cell] : undefined;
        if (shut && (!state || evaluate(shut, state) !== 'met')) return 'withheld';
        const explored =
            cell !== undefined && when && Object.hasOwn(when, cell) ? when[cell] : undefined;
        if (!explored) return 'shown';
        return spoilerView(level, {
            found: state ? evaluate(explored, state) : 'unknown',
            kind: 'find',
        });
    };
}

/** Whether the layer says anything of when this cell is drawn. */
export const layerNamesCell = (layer: CellLayer, cell: string): boolean =>
    [layer.exploredWhen, layer.secretWhen, layer.drawnWhen].some(
        when => when !== undefined && Object.hasOwn(when, cell),
    );

/** Whether spoilers hold cells back now (MAP-19, MAP-170): `exploredWhen` or `secretWhen`, below Everything. */
export function layerHoldsCellsBack(layer: CellLayer, level: SpoilerLevel) {
    return (layer.exploredWhen !== undefined || layer.secretWhen !== undefined) && level !== 'all';
}

/**
 * Whether the layer hides cells now: then only the vector drawing, which can, may draw it. That is
 * what spoilers hold back, and `drawnWhen` at every level (MAP-581); a caller that asks whether
 * spoilers are hidden asks `layerHoldsCellsBack`.
 */
export function layerHidesCells(layer: CellLayer, level: SpoilerLevel) {
    return layer.drawnWhen !== undefined || layerHoldsCellsBack(layer, level);
}

/** A row of a list whose rows are map cells, as its checklist reads it. */
export interface MapCellRow {
    entry: Pick<CollectibleEntry, 'mapCell'>;
    /** `collectibleRowStatus`: null while the row is out of the list */
    status: CollectibleStatus | null;
    /** what the spoiler level draws of the row in its list (SPOILERS-09) */
    view: SpoilerView;
}

/** What a list's rows mark on the map (MAP-29). */
export interface MapCellMarks {
    /** cells left to find: veiled */
    left: Set<string>;
    /** cells whose state isn't read: edged as not tracked, never drawn as found (fail-loud.md) */
    untracked: Set<string>;
    /** rows left that the level keeps back unmarked (level 1): a count can't name a number */
    keptBack: number;
}

/**
 * MAP-29: what Map Options' "<list> left" marks: each row's cell while it's missing, and apart
 * from them each row's cell whose state isn't read. A mark is a shape with no name, so at levels
 * 3 and 2 every row is marked; at level 1 only a row its list names, the rest counted as kept
 * back.
 */
export function mapCellMarks(rows: Iterable<MapCellRow>, level: SpoilerLevel): MapCellMarks {
    const marks: MapCellMarks = { left: new Set(), untracked: new Set(), keptBack: 0 };
    for (const { entry, status, view } of rows) {
        if (entry.mapCell === undefined || status === null || status === 'collected') continue;
        if (level === 'found' && view !== 'shown') {
            if (status === 'missing') marks.keptBack++;
            continue;
        }
        (status === 'missing' ? marks.left : marks.untracked).add(entry.mapCell);
    }
    return marks;
}

/**
 * Pins whose `cell` is no key of their own layer's `exploredWhen` (MAP-124): the map draws such
 * a pin (unknown is never "not explored"), so a typo shows what the author meant to hide. One
 * line for the game, naming how many pins and the first; none when every named cell is declared.
 */
export function pinCellProblems(gameId: string, locations: GameManifest['locations']): string[] {
    const found: string[] = [];
    for (const [locationId, location] of Object.entries(locations)) {
        for (const layer of location.map?.layers ?? []) {
            for (const pin of layer.landmarks) {
                if (
                    pin.cell === undefined ||
                    (layer.exploredWhen && Object.hasOwn(layer.exploredWhen, pin.cell))
                )
                    continue;
                found.push(
                    `"${pin.label}" (${pin.id}) names cell "${pin.cell}" in ${locationId}/${layer.id}`,
                );
            }
        }
    }
    const [first] = found;
    if (first === undefined) return [];
    return [
        `${gameId}: ${found.length} pin(s) name a cell their layer's exploredWhen doesn't, so the map draws them whatever the level; first: ${first}`,
    ];
}

/** Whether the level holds a cell back (MAP-99): a pin's and a walk link's shared test. No view, or
 * no cell, holds nothing back (unknown is never "not explored"). */
export function cellWithheld(view: CellView | undefined, cell: string | undefined): boolean {
    return cell !== undefined && view?.(cell) === 'withheld';
}

/**
 * MAP-341: walk links naming a cell their own floor's `exploredWhen` doesn't, as `pinCellProblems`
 * does for pins. One line for the game naming how many links and the first; none when every named
 * cell is declared. `graphs` are keyed by layer id, as `navGraphProblems`' are.
 */
export function navLinkCellProblems(
    gameId: string,
    graphs: Readonly<Record<string, NavGraph>>,
    layers: ReadonlyArray<Pick<MapLayer, 'id' | 'exploredWhen'>>,
): string[] {
    const found: string[] = [];
    for (const [layerId, graph] of Object.entries(graphs)) {
        const when = layers.find(l => l.id === layerId)?.exploredWhen;
        graph.links.forEach((l, i) => {
            if (l.cell === undefined || (when && Object.hasOwn(when, l.cell))) return;
            found.push(`link ${i} names cell "${l.cell}" on ${layerId}`);
        });
    }
    const [first] = found;
    if (first === undefined) return [];
    return [
        `${gameId}: ${found.length} walk link(s) name a cell their floor's exploredWhen doesn't, so the map draws their tags whatever the level; first: ${first}`,
    ];
}
