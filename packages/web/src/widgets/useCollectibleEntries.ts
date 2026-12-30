import type { CollectibleEntry, PackData } from '@mabelguide/sdk';
import { CollectibleEntrySchema } from '@mabelguide/sdk';
import { useEffect, useState } from 'react';
import { z } from 'zod';

export type CollectibleLoad =
    | { status: 'loading' }
    | { status: 'absent' }
    | { status: 'invalid'; reason: string }
    | { status: 'ready'; bySet: Record<string, CollectibleEntry[]> };

const EntriesSchema = z.array(CollectibleEntrySchema);

/** The sets whose entries are loaded: only their checklists can open (another may be unbuilt). */
export function loadedChecklistSets(load: CollectibleLoad): ReadonlySet<string> {
    return new Set(load.status === 'ready' ? Object.keys(load.bySet) : []);
}

function readPath(root: unknown, dotted: string): unknown {
    let cur: unknown = root;
    for (const part of dotted.split('.')) {
        if (typeof cur !== 'object' || cur === null || !(part in cur)) return undefined;
        const next: unknown = Reflect.get(cur, part);
        cur = next;
    }
    return cur;
}

/**
 * Entries for every collectible set: declared in the catalogue, or loaded from the set's
 * local source (a file the extractor wrote on the PC). A missing file is expected (not yet
 * extracted → `absent`); a file that fails the schema is not (→ `invalid`, never guessed).
 */
export function useCollectibleEntries(
    pack: PackData | undefined,
    refreshKey: number,
): CollectibleLoad {
    const [load, setLoad] = useState<CollectibleLoad>({ status: 'loading' });
    useEffect(() => {
        if (!pack) {
            setLoad({ status: 'absent' });
            return;
        }
        let cancelled = false;
        const files = [
            ...new Set(
                pack.catalogue.collectibles.flatMap(s =>
                    s.localSource ? [s.localSource.file] : [],
                ),
            ),
        ];
        void Promise.all(
            files.map(async (f): Promise<[string, unknown]> => {
                const resp = await fetch(`/local-assets/${pack.id}/${f}`, { cache: 'no-cache' });
                const body: unknown = resp.ok ? await resp.json() : undefined;
                return [f, body];
            }),
        )
            .then(results => {
                if (cancelled) return;
                const byFile = new Map(results);
                const bySet: Record<string, CollectibleEntry[]> = {};
                for (const set of pack.catalogue.collectibles) {
                    if (set.entries) {
                        bySet[set.id] = set.entries;
                        continue;
                    }
                    if (!set.localSource) continue;
                    const raw = readPath(byFile.get(set.localSource.file), set.localSource.key);
                    if (raw === undefined) continue;
                    const parsed = EntriesSchema.safeParse(raw);
                    if (!parsed.success) {
                        setLoad({
                            status: 'invalid',
                            reason: `${set.localSource.file} › ${set.localSource.key}: ${parsed.error.issues[0]?.message ?? 'invalid'}`,
                        });
                        return;
                    }
                    bySet[set.id] = parsed.data;
                }
                setLoad(
                    Object.keys(bySet).length ? { status: 'ready', bySet } : { status: 'absent' },
                );
            })
            .catch((err: unknown) => {
                if (!cancelled)
                    setLoad({
                        status: 'invalid',
                        reason: err instanceof Error ? err.message : String(err),
                    });
            });
        return () => {
            cancelled = true;
        };
    }, [pack, refreshKey]);
    return load;
}
