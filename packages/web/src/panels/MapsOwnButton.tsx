import { useState } from 'react';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { BuildQuestionMemory } from '../hooks/useBuildQuestion.js';
import { FilesAsk } from './PluginFiles.js';
import { pressBuild, type BuildQuestionFacts } from './buildQuestionRules.js';

/*
 * The empty Map's own Build maps (docs/specs/first-run.md, FIRSTRUN-12): after "Not now" to the
 * build question, and while the game's maps are not built. It asks the build's own question as
 * before, the files with "Allow and build" and "Cancel" (MAP-82), or just starts the build when the
 * files are allowed and map building is on. Pressing it forgets the Not now.
 */
export function MapsOwnButton(props: {
    facts: Extract<BuildQuestionFacts, { kind: 'ask' }>;
    api: Pick<PluginsApi, 'acceptFiles' | 'enableMaps' | 'startJob'>;
    memory: Pick<BuildQuestionMemory, 'set'>;
}) {
    const { facts, api, memory } = props;
    const { plugin, game } = facts;
    const [asking, setAsking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const needsAsk = !plugin.files.accepted || !plugin.features.assets.on;
    const build = async () => {
        await memory.set(game.id, plugin.id, false);
        await pressBuild(api, facts);
    };
    const press = () => {
        setProblem(null);
        if (needsAsk) setAsking(true);
        else build().catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
    };
    return (
        <div className="empty-panels-card">
            <button type="button" className="spot-action-btn primary" onClick={press}>
                Build maps
            </button>
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
            {asking && (
                <FilesAsk
                    lines={plugin.files.lines}
                    grants={plugin.files.grants}
                    problem={plugin.files.problem}
                    allowLabel="Allow and build"
                    onAllow={async () => {
                        await build();
                        setAsking(false);
                    }}
                    onCancel={() => setAsking(false)}
                />
            )}
        </div>
    );
}
