import fs from 'node:fs';
import path from 'node:path';
import {
    MissionLabelsFileSchema,
    guard,
    type Catalogue,
    type MissionLabels,
    ambiguousMissionLabels,
    unknownMissionLabels,
} from '@mabelguide/sdk';

/*
 * The mission labels an extraction wrote for a game (`local-assets/<game>/labels/*.json`,
 * assets/writer.ts), merged. No folder or no files is the normal state before the player's first
 * build: no labels, so the catalogue's numbered titles stand. A file that isn't JSON or fails its
 * schema, or two files labelling one mission, throws, naming the file.
 */

/** A game's labels, and the file each came from. */
export interface ExtractedLabels {
    labels: MissionLabels;
    fileOf: ReadonlyMap<string, string>;
}

export type MissionLabelSource = (gameId: string) => ExtractedLabels;

const NONE: ExtractedLabels = { labels: {}, fileOf: new Map() };

/** No labels for any game: the daemon's catalogue before plugins load, and tests. */
export const NO_MISSION_LABELS: MissionLabelSource = () => NONE;

function labelFiles(dir: string): string[] {
    if (!fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.json'))
        .sort();
}

function parseLabelsFile(file: string): MissionLabels {
    let json: unknown;
    try {
        json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        throw new Error(`${file} is not JSON (${e instanceof Error ? e.message : String(e)})`);
    }
    const parsed = MissionLabelsFileSchema.safeParse(json);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(
            `${file} is not a labels file (${issue?.path.join('.')}: ${issue?.message})`,
        );
    }
    return parsed.data.missions;
}

/** Every labels file in `dir`, merged. */
export function readMissionLabels(dir: string): ExtractedLabels {
    const labels: MissionLabels = {};
    const fileOf = new Map<string, string>();
    for (const name of labelFiles(dir)) {
        const file = path.join(dir, name);
        for (const [id, label] of Object.entries(parseLabelsFile(file))) {
            const earlier = fileOf.get(id);
            guard(
                earlier === undefined,
                `mission ${id} is labelled by both ${earlier} and ${file}`,
            );
            fileOf.set(id, file);
            labels[id] = label;
        }
    }
    return { labels, fileOf };
}

/* the files' names, sizes and times: a rebuild changes it, so labels are re-read only then */
function signatureOf(dir: string): string {
    return labelFiles(dir)
        .map(f => {
            const st = fs.statSync(path.join(dir, f));
            return `${f}:${st.size}:${st.mtimeMs}`;
        })
        .join('|');
}

type Outcome = { ok: true; value: ExtractedLabels } | { ok: false; error: unknown };

function outcomeOf(dir: string): Outcome {
    try {
        return { ok: true, value: readMissionLabels(dir) };
    } catch (error) {
        /* Recovered: a failed read is returned as a not-ok outcome carrying the error for the
         * caller to report */
        return { ok: false, error };
    }
}

/** Each game's labels under `localAssetsDir`, read again (or failing again) only when its labels
 * folder changes. */
export function localMissionLabels(localAssetsDir: string): MissionLabelSource {
    const cache = new Map<string, { signature: string; outcome: Outcome }>();
    return gameId => {
        const dir = path.join(localAssetsDir, gameId, 'labels');
        const signature = signatureOf(dir);
        let entry = cache.get(gameId);
        if (entry?.signature !== signature) {
            entry = { signature, outcome: outcomeOf(dir) };
            cache.set(gameId, entry);
        }
        if (!entry.outcome.ok) throw entry.outcome.error;
        return entry.outcome.value;
    };
}

const REBUILD =
    "Missions show their committed titles until the game's assets are rebuilt (the cog's Build button).";

/**
 * The labels to show for a pack, or why none are shown. A plugin update that renames or drops a
 * mission leaves labels built for the old pack: they are never applied, and the problem names
 * the file and asks for a rebuild, while the pack itself is served with its committed titles.
 */
export function missionLabelsFor(
    catalogue: Catalogue,
    load: () => ExtractedLabels,
): { labels: MissionLabels; problem: string | null } {
    let extracted: ExtractedLabels;
    try {
        extracted = load();
    } catch (e) {
        /* Recovered: labels that cannot be loaded are returned as an empty set with the problem
         * and how to rebuild */
        return { labels: {}, problem: `${e instanceof Error ? e.message : String(e)}. ${REBUILD}` };
    }
    const unknown = unknownMissionLabels(catalogue, extracted.labels);
    if (unknown.length > 0)
        return {
            labels: {},
            problem: `Labels built for another version of this pack: ${filesOf(extracted, unknown)}. ${REBUILD}`,
        };
    const ambiguous = ambiguousMissionLabels(catalogue, extracted.labels);
    if (ambiguous.length > 0)
        return {
            labels: {},
            problem: `Labels that name more than one thing in this pack: ${filesOf(extracted, ambiguous)}. ${REBUILD}`,
        };
    return { labels: extracted.labels, problem: null };
}

/* "<file> labels a, b; <file> labels c": which file each of the ids came from */
function filesOf(extracted: ExtractedLabels, ids: string[]): string {
    const byFile = new Map<string, string[]>();
    for (const id of ids) {
        const file = extracted.fileOf.get(id);
        guard(file !== undefined, `label ${id} has no file`);
        byFile.set(file, [...(byFile.get(file) ?? []), id]);
    }
    return [...byFile].map(([file, found]) => `${file} labels ${found.join(', ')}`).join('; ');
}
