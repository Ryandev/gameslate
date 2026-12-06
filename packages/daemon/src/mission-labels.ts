import fs from 'node:fs';
import path from 'node:path';
import { MissionLabelsFileSchema, type MissionLabels } from '@gameslate/sdk';

/*
 * The mission labels an extraction wrote for a game (`local-assets/<game>/labels/*.json`,
 * assets/writer.ts), merged. No folder or no files is the normal state before the player's first
 * build: no labels, so the catalogue's numbered titles stand. A file that fails its schema, or
 * two files labelling one mission, throws.
 */

export type MissionLabelSource = (gameId: string) => MissionLabels;

/** No labels for any game: the daemon's catalogue before plugins load, and tests. */
export const NO_MISSION_LABELS: MissionLabelSource = () => ({});

function labelFiles(dir: string): string[] {
    if (!fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.json'))
        .sort();
}

/** Every labels file in `dir`, merged. */
export function readMissionLabels(dir: string): MissionLabels {
    const merged: MissionLabels = {};
    const from = new Map<string, string>();
    for (const file of labelFiles(dir)) {
        const parsed = MissionLabelsFileSchema.safeParse(
            JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')),
        );
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw new Error(
                `${path.join(dir, file)} is not a labels file (${issue?.path.join('.')}: ${issue?.message})`,
            );
        }
        for (const [id, label] of Object.entries(parsed.data.missions)) {
            const earlier = from.get(id);
            if (earlier !== undefined)
                throw new Error(`mission ${id} is labelled by both ${earlier} and ${file}`);
            from.set(id, file);
            merged[id] = label;
        }
    }
    return merged;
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

/** Each game's labels under `localAssetsDir`, read again when its labels folder changes. */
export function localMissionLabels(localAssetsDir: string): MissionLabelSource {
    const cache = new Map<string, { signature: string; labels: MissionLabels }>();
    return gameId => {
        const dir = path.join(localAssetsDir, gameId, 'labels');
        const signature = signatureOf(dir);
        const cached = cache.get(gameId);
        if (cached?.signature === signature) return cached.labels;
        const labels = readMissionLabels(dir);
        cache.set(gameId, { signature, labels });
        return labels;
    };
}
