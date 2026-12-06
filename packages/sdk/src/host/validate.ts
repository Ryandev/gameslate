import { inspectPlugin, readPluginManifest } from './inspect.js';
import { loadQuickJs } from './quickjs-guest.js';
import { registryPinCategoryProblems } from './plugin-registry.js';

/*
 * `gameslate-plugin validate`: the core's own checks (inspect.ts), then the author's, which the
 * core doesn't refuse a plugin over (registry pins in a category their pack doesn't declare).
 * The bin prints `report` and `problems` and exits 1 when there are problems.
 */

export interface Validation {
    /** what the core makes of the plugin, and its warnings (empty when the core refuses it) */
    report: string[];
    /** each labelled: `refused: …` (the core won't load it), `pin category: …` */
    problems: string[];
}

export async function validatePlugin(
    builtDir: string,
    opts: { coreVersion?: string; log: (line: string) => void },
): Promise<Validation> {
    const read = readPluginManifest(builtDir);
    if ('problem' in read) return { report: [], problems: [`refused: ${read.problem}`] };
    const { manifest } = read;
    const coreVersion = opts.coreVersion ?? manifest.testedWith[0] ?? '0.0.0';
    const result = inspectPlugin(await loadQuickJs(), builtDir, manifest, {
        coreVersion,
        log: opts.log,
    });
    if (typeof result === 'string') return { report: [], problems: [`refused: ${result}`] };
    try {
        const { live, assets, registryGames, warnings } = result;
        const problems = registryPinCategoryProblems(builtDir, registryGames, live.packs).map(
            p => `pin category: ${p}`,
        );
        const sources = live.sources.map(s => `${s.gameId} (${s.supportedBuildIds.size} builds)`);
        const verdict = problems.length ? 'loads, with the problems below' : 'OK';
        return {
            report: [
                `${manifest.id} ${manifest.version} (contract ${manifest.sdkApi}): ${verdict}`,
                `  packs:   ${live.packs.map(p => p.id).join(', ') || 'none'}`,
                `  sources: ${sources.join(', ') || 'none'}`,
                `  assets:  ${assets?.games.join(', ') || 'none'}`,
                `  registry: ${registryGames.join(', ') || 'none'}`,
                ...warnings.map(w => `  warning: ${w}`),
            ],
            problems,
        };
    } finally {
        result.dispose();
    }
}
