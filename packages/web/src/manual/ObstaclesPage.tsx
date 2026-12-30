import type { EvaluationContext, GameState, ManualSection, ReferenceEntry } from '@mabelguide/sdk';
import { evaluate, spoilerKey } from '@mabelguide/sdk';
import { EntryDetails } from '../widgets/EntryDetails.js';
import { listedViews, sectionViews } from '../widgets/ReferenceSections.js';
import { RevealButton, useSpoilers } from '../widgets/Spoilers.js';
import { padNeedName } from '../pad/padSpoilers.js';
import { AskThis } from './AskThis.js';
import type { PageProps } from './pages.js';

type Obstacles = Extract<ManualSection, { kind: 'obstacles' }>;

const holds = (
    cond: Parameters<typeof evaluate>[0],
    state: GameState | null,
    ctx: EvaluationContext,
) => state !== null && evaluate(cond, state, ctx) === 'met';

/** REFMAN-11: open when its `done` holds, else when every item in `needs` is owned. Words alone
 * (`needsText`) never open it, and an unread save opens nothing. */
export function isOpenToYou(
    entry: ReferenceEntry,
    state: GameState | null,
    ctx: EvaluationContext,
): boolean {
    if (entry.done && holds(entry.done, state, ctx)) return true;
    const needs = entry.needs ?? [];
    return needs.length > 0 && needs.every(id => holds({ has: id }, state, ctx));
}

/** `obstacles` (REFMAN-34): what bars the way and what it needs. A held-back one is a "?" and its
 * area; a needed item the setting keeps back is a "?" too. */
export function ObstaclesPage({
    section,
    reference,
    state,
    ctx,
    guide,
}: PageProps & { section: Obstacles }) {
    const { scope } = useSpoilers();
    const sec = reference.find(r => r.id === section.ref);
    if (!sec) return null;
    const needName = padNeedName(scope, guide.itemLabel, state, ctx);
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            {sec.intro && <p className="ref-lede">{sec.intro}</p>}
            <div className="person-list">
                {listedViews(sec, sectionViews(scope, sec, state, ctx)).map(v => {
                    const { entry } = v;
                    if (v.view === 'masked')
                        return (
                            <article key={entry.id} className="obstacle-card is-held">
                                <h4 className="ref-note-title">?</h4>
                                {entry.area && <p className="person-area">{entry.area}</p>}
                                <RevealButton revealKey={spoilerKey.reference(sec.id, entry.id)} />
                            </article>
                        );
                    return (
                        <article key={entry.id} className="obstacle-card">
                            <div className="move-head">
                                <h4 className="ref-note-title">{entry.title}</h4>
                                {isOpenToYou(entry, state, ctx) && (
                                    <span className="move-cast">
                                        <span className="guide-mark is-done" aria-hidden="true">
                                            ✓
                                        </span>
                                        <span className="open-words">Open to you</span>
                                    </span>
                                )}
                            </div>
                            {entry.summary && <p>{entry.summary}</p>}
                            <EntryDetails
                                entry={{ ...entry, needs: [], needsText: undefined }}
                                state={state}
                                ctx={ctx}
                                guide={guide}
                            />
                            {entry.needsText && <p className="obstacle-needs">{entry.needsText}</p>}
                            {entry.needs && entry.needs.length > 0 && (
                                <ul className="obstacle-needs">
                                    {entry.needs.map(id => (
                                        <li
                                            key={id}
                                            className={
                                                holds({ has: id }, state, ctx) ? 'is-owned' : ''
                                            }
                                        >
                                            {needName(id) ?? '?'}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <AskThis guide={guide} title={entry.title} />
                        </article>
                    );
                })}
            </div>
        </div>
    );
}
