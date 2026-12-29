import { useState } from 'react';
import { guard } from '@gameslate/sdk';
import type { AskFacts } from './BuildQuestion.js';
import { FilesAsk } from './PluginFiles.js';
import { pressBuild, type BuildApi } from './buildQuestionRules.js';
import { placesOf } from './readGroups.js';
import { useHeldPress, type HeldPress } from './useHeldPress.js';

/*
 * The empty Map's own Build maps (docs/specs/first-run.md, FIRSTRUN-12): after "Not now" to the
 * build question, and while the game's maps are not built. It asks the build's own question as
 * before, the files with "Allow and build" and "Cancel" (MAP-82), or just starts the build when the
 * files are allowed and map building is on. Pressing it forgets the Not now. The press is held by
 * the Map (`press`), which keeps this ask up while the PC's list changes under it (FIRSTRUN-91).
 */
export function MapsOwnButton(props: {
    facts: AskFacts;
    api: BuildApi;
    press?: HeldPress<AskFacts>;
}) {
    const own = useHeldPress<AskFacts>();
    const { facts, api } = props;
    const press = props.press ?? own;
    const { plugin } = facts;
    const [asking, setAsking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    /* the running game's own folder is always asked about, with its line (FIRSTRUN-90) */
    const needsAsk =
        !plugin.files.accepted || !plugin.features.assets.on || facts.found !== undefined;
    const places = [...(facts.found?.places ?? []), ...placesOf(plugin.files)];
    const build = async (f: AskFacts) => {
        await pressBuild(api, f, { linesShown: needsAsk });
        /* forgotten once the press worked, so a refusal does not lose the Not now (FIRSTRUN-12) */
        if (f.game.build?.declined) await api.buildAnswer(f.game.id, f.plugin.id, false);
    };
    const go = async () => {
        const refused = await press.run(facts, build);
        guard(refused === null, () => refused ?? '');
    };
    const press1 = () => {
        setProblem(null);
        if (needsAsk) setAsking(true);
        else go().catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
    };
    return (
        <div className="empty-panels-card">
            <button type="button" className="spot-action-btn primary" onClick={press1}>
                Build maps
            </button>
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
            {asking && (
                <FilesAsk
                    places={places}
                    home={facts.home}
                    grants={plugin.files.grants}
                    problem={plugin.files.problem}
                    allowLabel="Allow and build"
                    onAllow={async () => {
                        await go();
                        setAsking(false);
                    }}
                    onCancel={() => {
                        setAsking(false);
                        press.clear();
                    }}
                />
            )}
        </div>
    );
}
