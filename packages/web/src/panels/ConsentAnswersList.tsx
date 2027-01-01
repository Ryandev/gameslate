import { useConsentAnswers, type ConsentAnswersApi } from '../hooks/useConsentAnswers.js';
import { usePermissions } from '../hooks/usePermissions.js';
import type { PermissionsListing } from '../settings/permissions-state.js';
import type { ConsentAnswers } from '../session/consent-messages.js';

/*
 * What the player told Mabel to read, in Settings → Plugins (docs/specs/settings.md,
 * SETTINGS-119): each plugin and game with its answer, and a button that forgets it so Mabel
 * asks again. Plugin and game names are the plugins' own words, shown as text; the rest is the
 * core's. Answers of a plugin that is no longer installed are listed apart, as blocks are.
 */

const WORDS: Record<ConsentAnswers['answers'][number]['answer'], string> = {
    allow: 'Allowed to read',
    never: 'Never read',
    some: 'Allowed for some versions, never for others',
};

/** The plugin and game ids of the games the player blocked: a block wins over an Allow (SETTINGS-253). */
export type BlockedGames = ReadonlySet<string>;
export const blockedKey = (pluginId: string, gameId: string) => `${pluginId}\u0000${gameId}`;

/** The games Permissions says are Blocked: the PC's own status (SETTINGS-296), which counts the
 * main switch, live reading and the folders alike (SETTINGS-710). */
export const blockedGamesOf = (listing: PermissionsListing): BlockedGames =>
    new Set(
        listing.games
            .filter(g => g.status === 'blocked')
            .map(g => blockedKey(g.plugin.id, g.gameId)),
    );

/* a block is said in place of an Allow, which the block overrides (SETTINGS-668) */
const BLOCKED_WORDS = 'Blocked, so nothing is read (you allowed it before)';
/* until the PC has said, an Allow is neither read nor blocked as far as this page knows (SETTINGS-711) */
const UNKNOWN_WORDS = 'Not known yet whether it is blocked';

function wordsOf(row: ConsentAnswers['answers'][number], blocked: BlockedGames | null): string {
    if (row.answer === 'never') return WORDS.never;
    if (blocked === null) return UNKNOWN_WORDS;
    return blocked.has(blockedKey(row.plugin.id, row.game.id)) ? BLOCKED_WORDS : WORDS[row.answer];
}

function Rows({
    rows,
    forget,
    blocked,
}: {
    rows: ConsentAnswers['answers'];
    forget: ConsentAnswersApi['forget'];
    blocked: BlockedGames | null;
}) {
    return (
        <ul className="settings-list">
            {rows.map(r => (
                <li key={blockedKey(r.plugin.id, r.game.id)} className="settings-row consent-row">
                    <span className="plugin-row-text">
                        <span className="settings-row-title">{r.game.name}</span>
                        <span className="plugin-row-line">
                            {/* a plugin of one game carries the game's name: said once */}
                            {r.plugin.name !== r.game.name && `${r.plugin.name} · `}
                            {wordsOf(r, blocked)}
                        </span>
                    </span>
                    <button
                        type="button"
                        className="settings-btn"
                        aria-label={`Forget answer for ${r.game.name} with ${r.plugin.name}`}
                        onClick={() => void forget(r.plugin.id, r.game.id)}
                    >
                        Forget answer
                    </button>
                </li>
            ))}
        </ul>
    );
}

/* each list is a card (a dark plate), as Reading now and Never read are: bare on the page its text
 * sat on the themes' gold pages, under 4.5:1 */
const NONE_BLOCKED: BlockedGames = new Set();

export function ConsentAnswersList({
    api,
    blocked = NONE_BLOCKED,
}: {
    api: ConsentAnswersApi;
    /** null: the PC has not said which games are blocked */
    blocked?: BlockedGames | null;
}) {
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
                <section className="settings-group consent-answers">
                    <h3 className="settings-group-title">What you told Mabel to read</h3>
                    <Rows rows={offered} forget={forget} blocked={blocked} />
                    <p className="settings-row-note">
                        Forget an answer and Mabel asks you again the next time that game is read.
                    </p>
                </section>
            )}
            {gone.length > 0 && (
                <section className="settings-group consent-answers">
                    <h3 className="settings-group-title">Answers, not offered now</h3>
                    <Rows rows={gone} forget={forget} blocked={NONE_BLOCKED} />
                </section>
            )}
        </>
    );
}

/** The list for this screen, read from the PC: only a screen that may change settings draws it. */
export function ConsentAnswers() {
    const listing = usePermissions(true).data;
    const blocked = listing === null ? null : blockedGamesOf(listing);
    return <ConsentAnswersList api={useConsentAnswers(true)} blocked={blocked} />;
}
