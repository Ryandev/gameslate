import { z } from 'zod';
import { CELL_ID_PATTERN } from './cell-id.js';
import { ConditionSchema } from './condition-schema.js';

/*
 * Where the player can walk on one map floor, for routing in the browser: areas (with their
 * outline, to find which one a point is in) and one-way links between them through an opening.
 * A pack's extractor produces it from the game's level data (local-assets navs/<layerId>.json);
 * the UI plans routes over it without knowing the game. Coordinates are world x and z (the map's
 * ground plane); heights are world y.
 */

const Point = z.tuple([z.number(), z.number()]);

export const NavAreaSchema = z.object({
    /** floor height (world y) */
    floor: z.number(),
    /** closed outlines as flat [x0, z0, x1, z1, …] lists; a point is inside by the even-odd rule */
    loops: z.array(z.array(z.number())),
    /** walking here costs this many times the distance (e.g. a damaging floor); default 1 */
    costFactor: z.number().positive().optional(),
});
export type NavArea = z.infer<typeof NavAreaSchema>;

export const NavLinkSchema = z.object({
    from: z.number().int().nonnegative(),
    /** an area in this floor's graph, or in `toLayer`'s when it names another floor */
    to: z.number().int().nonnegative(),
    /** for stairs or a door between floors: the map layer id whose graph `to` indexes */
    toLayer: z.string().min(1).optional(),
    /** the map cell its near side is in, as a pin's `cell` is (MAP-99, MAP-340, sdk 0.39.0): where the
     * level holds that cell back, the floor tag for this link isn't drawn. Without it the tag is. */
    cell: z.string().regex(CELL_ID_PATTERN, 'a cell id').optional(),
    /** the opening's two ends (x, z); a route crosses somewhere along it */
    a: Point,
    b: Point,
    /** how it's crossed: walk, drop off a ledge (no way back), a door, a lift, a teleporter */
    kind: z.enum(['walk', 'drop', 'door', 'lift', 'teleport']),
    /** where it puts the player: a teleporter's exit, or the top or foot of stairs to `toLayer`
     * (without it, the player arrives at the opening's middle) */
    dest: Point.optional(),
    /** only passable while this holds (e.g. carrying the right key); the UI evaluates it live */
    requires: ConditionSchema.optional(),
    /** what `requires` means, for telling the player ("the blue key") */
    requiresLabel: z.string().optional(),
});
export type NavLink = z.infer<typeof NavLinkSchema>;

export const NavGraphSchema = z.object({
    schemaVersion: z.literal(1),
    areas: z.array(NavAreaSchema),
    links: z.array(NavLinkSchema),
});
export type NavGraph = z.infer<typeof NavGraphSchema>;

/** A link that leads nowhere: from an area not there, to a floor with no graph, or to an area
 * not there. `layer` is the floor whose graph holds the link. */
export type NavGraphFault =
    | { kind: 'no-from'; layer: string; link: number; area: number }
    | { kind: 'no-floor'; layer: string; link: number; target: string }
    | { kind: 'no-area'; layer: string; link: number; target: string; area: number };

/** What's wrong with a place's floor graphs taken together (keyed by map layer id). */
export function navGraphFaults(graphs: Readonly<Record<string, NavGraph>>): NavGraphFault[] {
    const faults: NavGraphFault[] = [];
    for (const [layer, graph] of Object.entries(graphs)) {
        graph.links.forEach((l, link) => {
            const target = l.toLayer ?? layer;
            const there = graphs[target];
            if (l.from >= graph.areas.length)
                faults.push({ kind: 'no-from', layer, link, area: l.from });
            if (!there) faults.push({ kind: 'no-floor', layer, link, target });
            else if (l.to >= there.areas.length)
                faults.push({ kind: 'no-area', layer, link, target, area: l.to });
        });
    }
    return faults;
}

/** A fault as a line for a log or a test, naming the floor by id. */
export function navGraphFaultText(f: NavGraphFault): string {
    const at = `floor "${f.layer}" link ${f.link}`;
    switch (f.kind) {
        case 'no-from':
            return `${at} leaves from area ${f.area}, which isn't there`;
        case 'no-floor':
            return `${at} leads to floor "${f.target}", which has no walk graph`;
        case 'no-area':
            return `${at} leads to area ${f.area} of floor "${f.target}", which isn't there`;
    }
}

/**
 * What's wrong with a place's floor graphs taken together (keyed by map layer id), one line per
 * problem, each naming the floor: a link from or to an area that isn't there, or to a floor with
 * no graph. Empty when every link leads somewhere. The core refuses to route over graphs with
 * problems, and fails the asset build that wrote them; a plugin's tests can check its
 * extractor's output with it.
 */
export function navGraphProblems(graphs: Readonly<Record<string, NavGraph>>): string[] {
    return navGraphFaults(graphs).map(navGraphFaultText);
}

/** A one-way door a plugin names, with why (MAP-367): link `link` of floor `layer`. */
export interface OneWayLink {
    layer: string;
    link: number;
    why: string;
}

/**
 * A way to another floor (`toLayer`) whose target floor has no link back to this one, a `drop`
 * excepted, one line each (MAP-367). `oneWay` names doors that really are one-way, each with why;
 * an entry with no reason, or naming a link that has a way back or isn't a way to another floor,
 * is a line too, so the list can't go stale. A plugin's extractor test asks it of its graphs.
 */
export function navReturnProblems(
    graphs: Readonly<Record<string, NavGraph>>,
    oneWay: readonly OneWayLink[] = [],
): string[] {
    const lines: string[] = [];
    const seen = new Set<string>();
    for (const [layer, graph] of Object.entries(graphs)) {
        graph.links.forEach((l, link) => {
            const target = l.toLayer;
            if (target === undefined || target === layer || l.kind === 'drop') return;
            const at = `floor "${layer}" link ${link}`;
            const entry = oneWay.find(o => o.layer === layer && o.link === link);
            const hasBack = graphs[target]?.links.some(b => b.toLayer === layer) ?? false;
            if (entry) seen.add(`${layer}/${link}`);
            if (entry && entry.why.trim() === '')
                lines.push(`${at} is named one-way with no reason`);
            if (entry && hasBack)
                lines.push(`${at} is named one-way but has a way back, so drop it from the list`);
            if (!hasBack && (!entry || entry.why.trim() === ''))
                lines.push(`${at} leads to floor "${target}", which has no link back`);
        });
    }
    for (const o of oneWay)
        if (!seen.has(`${o.layer}/${o.link}`))
            lines.push(
                `floor "${o.layer}" link ${o.link} is named one-way but isn't a way to another floor`,
            );
    return lines;
}
