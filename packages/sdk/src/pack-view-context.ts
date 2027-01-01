import type { Catalogue } from './catalogue/catalogue-schema.js';
import { guard } from './guard.js';
import type { LocationNames } from './mission-labels.js';
import type { MissionLabels } from './mission-labels-schema.js';

/*
 * What a mission's labels do to a catalogue, and the context a pack's code gets (`mission-labels.ts`
 * holds the schemas). Apart from them because the sandbox guest runs this, and a module that holds a
 * schema takes zod into every plugin's live.js with it (TEMPLATE-31): this one imports types only.
 */

/* every id a label may name, and how many things the catalogue gives it to: a mission's id, and
 * each of its steps' ids (MISSIONS-29) */
function labelTargets(catalogue: Catalogue): Map<string, number> {
    const targets = new Map<string, number>();
    const add = (id: string) => targets.set(id, (targets.get(id) ?? 0) + 1);
    for (const m of catalogue.missions) {
        add(m.id);
        for (const step of m.steps ?? []) add(step.id);
    }
    return targets;
}

/** The labelled ids that name no mission and no step of the catalogue: labels built for another
 * version (MISSIONS-30). */
export function unknownMissionLabels(catalogue: Catalogue, labels: MissionLabels): string[] {
    const known = labelTargets(catalogue);
    return Object.keys(labels).filter(id => !known.has(id));
}

/** The labelled ids that name more than one thing: a mission and a step, or steps of two
 * missions (MISSIONS-30). A label would have to pick one. */
export function ambiguousMissionLabels(catalogue: Catalogue, labels: MissionLabels): string[] {
    const known = labelTargets(catalogue);
    return Object.keys(labels).filter(id => (known.get(id) ?? 0) > 1);
}

/** Throws naming the labels whose mission or step the catalogue doesn't have, or that name more
 * than one thing. */
export function checkMissionLabels(catalogue: Catalogue, labels: MissionLabels): void {
    const unknown = unknownMissionLabels(catalogue, labels);
    guard(
        !(unknown.length > 0),
        `labels for missions or steps the pack doesn't have: ${unknown.join(', ')}`,
    );
    const ambiguous = ambiguousMissionLabels(catalogue, labels);
    guard(
        !(ambiguous.length > 0),
        `labels that name more than one mission or step: ${ambiguous.join(', ')}`,
    );
}

/**
 * The catalogue with each extracted label as its mission's title, or its step's text (MISSIONS-29).
 * One without a label keeps the committed text: nothing extracted yet is the normal case before a
 * build.
 */
export function applyMissionLabels(catalogue: Catalogue, labels: MissionLabels): Catalogue {
    checkMissionLabels(catalogue, labels);
    return {
        ...catalogue,
        missions: catalogue.missions.map(m => {
            const title = labels[m.id];
            const steps = m.steps?.map(step => {
                const label = labels[step.id];
                return label === undefined ? step : { ...step, label };
            });
            return {
                ...m,
                ...(title === undefined ? {} : { title }),
                ...(steps === undefined ? {} : { steps }),
            };
        }),
    };
}

/**
 * What a pack's code (`describeState`, `ui.statusStrip`, `ui.timelines`) gets beside the state.
 * The core always passes one; a caller from before sdk 0.3.31 (a plugin's own tests) may not, so
 * a hook that names missions defaults it: `(state, context = noLabelsContext(catalogue)) => …`.
 */
export interface PackViewContext {
    /** the labels extracted on the player's PC, by mission id or step id (empty before a build) */
    readonly missionLabels: Readonly<MissionLabels>;
    /** the names of the game's locations as built on the player's PC, by location id (empty
     * before a build; MISSIONS-32, sdk 0.31.0) */
    readonly locationNames: Readonly<LocationNames>;
    /** a location's name, or undefined for one the build gave none: the list then keeps its id */
    locationName(locationId: string): string | undefined;
    /** the title the app shows for a mission: its extracted label, else the catalogue's title.
     * Throws for an id the catalogue doesn't have. */
    missionTitle(missionId: string): string;
    /** the text the app shows for a mission's step: its extracted label, else the catalogue's
     * text (MISSIONS-29). Throws for a mission or step the catalogue doesn't have. */
    stepText(missionId: string, stepId: string): string;
}

export function createPackViewContext(
    catalogue: Catalogue,
    labels: MissionLabels,
    locationNames: LocationNames = {},
): PackViewContext {
    const missions = new Map(applyMissionLabels(catalogue, labels).missions.map(m => [m.id, m]));
    return {
        missionLabels: labels,
        locationNames,
        locationName: id => (Object.hasOwn(locationNames, id) ? locationNames[id] : undefined),
        missionTitle: id => {
            const mission = missions.get(id);
            guard(mission !== undefined, `no mission "${id}" in the catalogue`);
            return mission.title;
        },
        stepText: (missionId, stepId) => {
            const mission = missions.get(missionId);
            guard(mission !== undefined, `no mission "${missionId}" in the catalogue`);
            const step = mission.steps?.find(s => s.id === stepId);
            guard(step !== undefined, `no step "${stepId}" in mission "${missionId}"`);
            return step.label;
        },
    };
}

/** The context with no labels: every mission by its committed title. */
export function noLabelsContext(catalogue: Catalogue): PackViewContext {
    return createPackViewContext(catalogue, {});
}
