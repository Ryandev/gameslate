import { useState } from 'react';
import { FilesAsk } from './PluginFiles.js';
import { pressBuild, type BuildApi, type BuildQuestionFacts } from './buildQuestionRules.js';

/*
 * The empty Map's own Build maps (docs/specs/first-run.md, FIRSTRUN-12): after "Not now" to the
 * build question, and while the game's maps are not built. It asks the build's own question as
 * before, the files with "Allow and build" and "Cancel" (MAP-82), or just starts the build when the
 * files are allowed and map building is on. Pressing it forgets the Not now.
 */
export function MapsOwnButton(props: {
    facts: Extract<BuildQuestionFacts, { kind: 'ask' }>;
    api: BuildApi;
}) {
    const { facts, api } = props;
    const { plugin, game } = facts;
    const [asking, setAsking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    /* the running game's own folder is always asked about, with its line (FIRSTRUN-90) */
    const needsAsk =
        !plugin.files.accepted || !plugin.features.assets.on || facts.found !== undefined;
    const lines = [...(facts.found?.lines ?? []), ...plugin.files.lines];
    const build = async () => {
        await pressBuild(api, facts);
        /* forgotten once the press worked, so a refusal does not lose the Not now (FIRSTRUN-12) */
        if (game.build?.declined) await api.buildAnswer(game.id, plugin.id, false);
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
                    lines={lines}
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
