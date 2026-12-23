import { useConsentAnswers, type ConsentAnswersApi } from '../hooks/useConsentAnswers.js';
import type { ConsentAnswers } from '../session/consent-messages.js';

/*
 * What the player told GameSlate to read, in Settings → Plugins (docs/specs/settings.md,
 * SETTINGS-119): each plugin and game with its answer, and a button that forgets it so GameSlate
 * asks again. Plugin and game names are the plugins' own words, shown as text; the rest is the
 * core's. Answers of a plugin that is no longer installed are listed apart, as blocks are.
 */

const WORDS: Record<ConsentAnswers['answers'][number]['answer'], string> = {
    allow: 'Allowed to read',
    never: 'Never read',
    some: 'Allowed for some versions, never for others',
};

function Rows({
    rows,
    forget,
}: {
    rows: ConsentAnswers['answers'];
    forget: ConsentAnswersApi['forget'];
}) {
    return rows.map(r => (
        <p key={`${r.plugin.id}\u0000${r.game.id}`} className="plugin-job-note">
            <strong>{r.game.name}</strong>
            {' with '}
            {r.plugin.name}
            {': '}
            {WORDS[r.answer]}{' '}
            <button
                type="button"
                className="text-link-btn"
                aria-label={`Forget answer for ${r.game.name} with ${r.plugin.name}`}
                onClick={() => void forget(r.plugin.id, r.game.id)}
            >
                Forget answer
            </button>
        </p>
    ));
}

/* each list is a card (a dark plate), as Reading now and Never read are: bare on the page its text
 * sat on the themes' gold pages, under 4.5:1 */
export function ConsentAnswersList({ api }: { api: ConsentAnswersApi }) {
    const { answers, problem, error, forget } = api;
    const offered = answers?.filter(a => a.offered) ?? [];
    const gone = answers?.filter(a => !a.offered) ?? [];
    return (
        <>
            {error !== null && (
                <p className="plugin-job-note is-error" role="alert">
                    {error}
                </p>
            )}
            {problem !== null && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}: nothing allowed before is read, and the answers below are only this
                    session&apos;s.
                </p>
            )}
            {offered.length > 0 && (
                <div className="plugin-block consent-answers">
                    <div className="sec-kicker">
                        <span>What you told GameSlate to read</span>
                    </div>
                    <Rows rows={offered} forget={forget} />
                    <p className="plugin-job-note">
                        Forget an answer and GameSlate asks you again the next time that game is
                        read.
                    </p>
                </div>
            )}
            {gone.length > 0 && (
                <div className="plugin-block consent-answers">
                    <div className="sec-kicker">
                        <span>Answers, not offered now</span>
                    </div>
                    <Rows rows={gone} forget={forget} />
                </div>
            )}
        </>
    );
}

/** The list for this screen, read from the PC: only a screen that may change settings draws it. */
export function ConsentAnswers() {
    return <ConsentAnswersList api={useConsentAnswers(true)} />;
}
