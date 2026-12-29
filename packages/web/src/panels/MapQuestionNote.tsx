import {
    ANSWER_ELSEWHERE,
    FILES_NOT_FOUND,
    FOLDERS_REFUSED_MORE,
    foldersRefusedLead,
    refusalSentence,
    type BuildQuestionFacts,
} from './buildQuestionRules.js';

/** What the empty Map says of the build question in words, in the page and never a pop-up that
 * blocks the way to what it points at: a game whose files were not found, with the way to the
 * game's own page in Settings, nothing remembered for it (FIRSTRUN-15); and, to a page that may
 * not answer, that the question is answered on the PC or a paired device (FIRSTRUN-13). */
export function MapQuestionNote(props: {
    said: BuildQuestionFacts;
    onOpenGame: (gameId: string) => void;
}) {
    const { said } = props;
    return (
        <div className="empty-panels-card build-question-note">
            {said.kind === 'not-found' ? (
                <>
                    {said.game.unoffered.length > 0 ? (
                        <>
                            <p className="plugin-job-note">
                                {foldersRefusedLead(said.game.unoffered.length)}
                            </p>
                            <ul className="plugin-job-note build-question-reasons">
                                {said.game.unoffered.map((u, i) => (
                                    <li key={`${i}:${u.folder}`}>{refusalSentence(u.reason)}</li>
                                ))}
                            </ul>
                            <p className="plugin-job-note">{FOLDERS_REFUSED_MORE}</p>
                        </>
                    ) : (
                        <p className="plugin-job-note">{FILES_NOT_FOUND}</p>
                    )}
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => props.onOpenGame(said.game.id)}
                    >
                        Open the game's page in Settings
                    </button>
                </>
            ) : (
                <p className="plugin-job-note">
                    Build the maps for {said.game.title}? {ANSWER_ELSEWHERE}
                </p>
            )}
        </div>
    );
}
