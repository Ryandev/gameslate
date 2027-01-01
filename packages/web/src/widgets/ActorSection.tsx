import {
    actorNamed,
    type ActorFacts,
    type ActorNotesReference,
    type ConditionResult,
    type GameState,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { ActorNotes, ActorPictureSrc } from '../notes/actorNotes.js';
import { useActorListState, type EnemyFocus } from '../hooks/useEnemyFocus.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { actorMark, actorMet, ActorFactsCard, type ActorMark } from './ActorFactsCard.js';
import { actorNameView } from './actorNameView.js';
import { ActorFilterChips } from './ActorFilterChips.js';
import {
    activeFilterWords,
    drawnFilters,
    heldBackWords,
    heldChoices,
    passesFilters,
    pickChoice,
    withoutAbsentChoices,
} from './actorFilters.js';
import { ActorGrid, type GridTile } from './ActorGrid.js';
import { StatusMark, UnknownMark } from './GuideBits.js';
import { useSpoilers } from './Spoilers.js';

/*
 * QUEST-09, QUEST-10: a Ref section listing every enemy or actor the pack's actor notes name, in
 * the file's order (the game's own list), each opening its facts. Below spoiler level 3 one is
 * named once the game records the player has met it (`seenWhen`) or the story has come to it
 * (`namedWhen`, which ticks and counts nothing, QUEST-103); one the game keeps no record
 * of, or any before the game's state arrives, waits for level 3. What's kept back is a count, as
 * a list of hundreds is (ITEMS-44): the unmet as "not met", the unread as "not tracked", never
 * one as the other.
 */

export interface ActorSectionProps {
    section: ActorNotesReference;
    notes: ActorNotes;
    state: GameState | null;
    open: boolean;
    onToggle: (open: boolean) => void;
    /** each actor's picture, once built (QUEST-11) */
    pictureSrc: ActorPictureSrc;
    /** the manual's bestiary page (REFMAN-33): the grid and its chips alone, no fold-out head */
    bare?: boolean;
    /** the enemy an item's "Dropped by" name asked to open; each ask opens it again (ITEMS-94) */
    focus?: EnemyFocus | null;
    /** the ask is applied: the app drops it, so Ref drawn again later forces nothing */
    onFocusApplied?: () => void;
}

interface ActorRow {
    key: string;
    name: string;
    facts: ActorFacts;
    met: ConditionResult;
    mark: ActorMark;
    /** what it is counted under while it is kept back */
    waits: 'not met' | 'to come' | 'unread';
    view: SpoilerView;
}

/* one that only the story opens can't be met, whether or not the story is read now (QUEST-105) */
const canBeMet = (facts: ActorFacts): boolean =>
    facts.seenWhen !== undefined || facts.namedWhen === undefined;

/* "not met yet" only of one that can be met; one only the story opens is still to come (QUEST-105) */
function waitsFor(facts: ActorFacts, state: GameState | null): ActorRow['waits'] {
    if (actorMet(facts, state) === 'unmet') return 'not met';
    return actorNamed(facts, state) === 'unmet' ? 'to come' : 'unread';
}

function useActorRows(notes: ActorNotes, state: GameState | null, namesSafe: boolean): ActorRow[] {
    const { scope } = useSpoilers();
    return Object.entries(notes).flatMap(([key, facts]) => {
        if (facts.name === undefined) return [];
        const view = actorNameView({ scope, key, facts, state, namesSafe });
        /* left out here, before anything counts or draws it (QUEST-108) */
        if (facts.absentUntilNamed && view !== 'shown') return [];
        const met = actorMet(facts, state);
        const mark = actorMark(facts, state);
        return [{ key, name: facts.name, facts, met, mark, waits: waitsFor(facts, state), view }];
    });
}

function ActorEntry({
    row,
    pictureSrc,
    state,
    open,
    onToggle,
    showMark,
}: {
    row: ActorRow;
    pictureSrc: ActorPictureSrc;
    state: GameState | null;
    open: boolean;
    onToggle: () => void;
    /** false when no entry of the section has a record: the section's title says it once */
    showMark: boolean;
}) {
    /* what opens comes into view (design rule 11 of the UI checklist) */
    const ref = useScrolledIntoView<HTMLDivElement>(open);
    const picture = pictureSrc(row.facts.picture);
    return (
        <div
            ref={ref}
            className={`guide-entry actor-entry is-${row.mark} ${open ? 'is-open' : ''}`}
        >
            <button
                type="button"
                className="guide-entry-head"
                aria-expanded={open}
                onClick={onToggle}
            >
                {/* open, the card below shows it large: once is enough */}
                {picture && !open && (
                    <img
                        className="actor-thumb"
                        src={picture}
                        alt=""
                        loading="lazy"
                        decoding="async"
                    />
                )}
                <span className="guide-entry-text">
                    <span className="guide-entry-title">{row.name}</span>
                </span>
                {showMark && row.mark !== 'named' && <StatusMark status={row.mark} kind="actor" />}
            </button>
            {open && (
                <div className="guide-entry-body">
                    <ActorFactsCard
                        actor={row.key}
                        facts={row.facts}
                        picture={picture}
                        mark={row.mark}
                        state={state}
                    />
                </div>
            )}
        </div>
    );
}

/* QUEST-80, QUEST-85: the shown rows as tiles, or none when no row has a picture to draw */
function gridTiles(rows: readonly ActorRow[], pictureSrc: ActorPictureSrc): GridTile[] | null {
    const tiles = rows.map((r, i) => {
        const unseen = r.view !== 'shown';
        return {
            key: r.key,
            name: unseen ? '' : r.name,
            facts: r.facts,
            mark: r.mark,
            /* a held-back one draws no picture, as it draws no name (QUEST-11) */
            picture: unseen ? null : pictureSrc(r.facts.picture),
            unseen,
            dom: unseen ? `unseen-${i}` : r.key,
        };
    });
    return tiles.some(t => t.picture) ? tiles : null;
}

/* "met/listed" over the rows whose record is read; level 1 counts the met alone (SPOILERS-09) */
function badgeText(rows: readonly ActorRow[], foundOnly: boolean): string | null {
    const read = rows.filter(r => r.met !== 'unknown');
    if (read.length === 0) return null;
    const met = read.filter(r => r.met === 'met').length;
    return foundOnly ? `${met}` : `${met}/${read.length}`;
}

/* the head's badge, and whether any entry has a record of being met or a story that opens it (none:
 * one mark by the title) */
function headFacts(rows: readonly ActorRow[], foundOnly: boolean) {
    return {
        badge: badgeText(rows, foundOnly),
        noRecords: rows.length > 0 && rows.every(r => !r.facts.seenWhen && !r.facts.namedWhen),
    };
}

/* the manual's page has its intro large and in italics, as the other pages do (REFMAN-44) */
function Intro({ text, bare }: { text: string | undefined; bare: boolean }) {
    if (!text) return null;
    return <p className={bare ? 'ref-lede' : 'guide-intro'}>{text}</p>;
}

const hasChips = (section: ActorNotesReference) => (section.filters?.length ?? 0) > 0;

/* on the Ref page's own plate, as its other notes are: a bare kicker sits on the page's colour */
function KeptCount({
    label,
    count,
    unknown = false,
}: {
    label: string;
    count: number;
    /** the count is of those the game keeps no record of: said with the unknown mark too */
    unknown?: boolean;
}) {
    if (count === 0) return null;
    return (
        <p className="empty-note actor-kept">
            {label}: {count}
            {unknown && <UnknownMark size={14} className="actor-kept-mark" />}
        </p>
    );
}

/* The whole list's counts, as it is without any chip: never counted from the chips, and drawn only
 * while none is held, since the whole list's number under a filtered one
 * reads as a mistake (QUEST-23). */
function KeptCounts({ rows, unmet }: { rows: readonly ActorRow[]; unmet: boolean }) {
    /* everybody in the file is absent until named (QUEST-108) */
    if (rows.length === 0) return <p className="empty-note">No enemies yet.</p>;
    const masked = rows.filter(r => r.view === 'masked');
    const count = (waits: ActorRow['waits']) => masked.filter(r => r.waits === waits).length;
    return (
        <>
            {unmet && <KeptCount label="Not met yet" count={count('not met')} />}
            {unmet && <KeptCount label="Still to come" count={count('to come')} />}
            <KeptCount label="Not tracked" count={count('unread')} unknown />
        </>
    );
}

/* QUEST-80: the grid of pictures; QUEST-85: none with a picture built stays the one-column list */
function ActorRows({
    rows,
    pictureSrc,
    state,
    openKey,
    onOpen,
    showMark,
    kept,
}: {
    /** the whole list, for its counts of what is kept back; none while a chip or word narrows it */
    kept: readonly ActorRow[] | null;
    /** the rows to draw: those shown, and in the grid the held-back ones among them (QUEST-87) */
    rows: readonly ActorRow[];
    pictureSrc: ActorPictureSrc;
    state: GameState | null;
    openKey: string | null;
    onOpen: (key: string | null) => void;
    showMark: boolean;
}) {
    const tiles = gridTiles(rows, pictureSrc);
    /* QUEST-94: where "?" tiles show what is kept back, the count of the unmet only repeats them */
    const counts = kept && <KeptCounts rows={kept} unmet={!tiles} />;
    if (tiles)
        return (
            <>
                <ActorGrid
                    tiles={tiles}
                    state={state}
                    openKey={openKey}
                    onOpen={onOpen}
                    showMark={showMark}
                />
                {counts}
            </>
        );
    return (
        <>
            {rows
                .filter(r => r.view === 'shown')
                .map(r => (
                    <ActorEntry
                        key={r.key}
                        row={r}
                        pictureSrc={pictureSrc}
                        state={state}
                        open={openKey === r.key}
                        onToggle={() => onOpen(openKey === r.key ? null : r.key)}
                        showMark={showMark}
                    />
                ))}
            {counts}
        </>
    );
}

export function ActorSection(props: ActorSectionProps) {
    const { section, notes, state, open, onToggle, pictureSrc, bare } = props;
    const { scope } = useSpoilers();
    const { openKey, setOpenKey, picks, setPicks } = useActorListState(props);
    const rows = useActorRows(notes, state, section.namesSafe === true);
    const inFile = Object.values(notes).filter(facts => facts.name !== undefined);
    if (inFile.length === 0) return null;
    const present = rows.map(r => r.facts);
    const filters = withoutAbsentChoices(drawnFilters(section.filters ?? [], present), {
        inFile,
        present,
    });
    const held = heldChoices(filters, picks, scope, state);
    const inFilters = rows.filter(r => passesFilters(r.facts, held));
    const shown = inFilters.filter(r => r.view === 'shown');
    const withheld = (waits: ActorRow['waits']) =>
        inFilters.some(r => r.view === 'withheld' && r.waits === waits);
    /* something is on and nothing is shown: say what is on, not a bare empty list (QUEST-23) */
    const activeWords = activeFilterWords(filters, held);
    const filtered = activeWords.length > 0;
    /* QUEST-87: a held-back one is a "?" tile in its place, until a chip or word narrows the list */
    const drawn = inFilters.filter(r => shown.includes(r) || (r.view === 'masked' && !filtered));
    const nothingLeft = filtered && shown.length === 0;
    /* no entry has a record of being met: one mark by the title, not the same "?" on every row */
    const { badge, noRecords } = headFacts(rows, scope.level === 'found');
    const body = (
        <>
            <Intro text={section.intro} bare={bare === true} />
            {hasChips(section) && (
                <ActorFilterChips
                    filters={filters}
                    held={held}
                    state={state}
                    onPick={pick => setPicks(pickChoice(filters, pick))}
                />
            )}
            {nothingLeft && (
                <p className="empty-note actor-none">
                    {inFilters.length > 0
                        ? heldBackWords(
                              filters,
                              held,
                              inFilters.some(r => canBeMet(r.facts)),
                          )
                        : `No enemies match ${activeWords.join(', ')}.`}
                </p>
            )}
            <ActorRows
                rows={drawn}
                pictureSrc={pictureSrc}
                state={state}
                openKey={openKey}
                onOpen={setOpenKey}
                showMark={!noRecords}
                kept={filtered ? null : rows}
            />

            {withheld('not met') && <p className="empty-note">More not met yet</p>}
            {withheld('to come') && <p className="empty-note">More still to come</p>}
        </>
    );
    if (bare) return body;
    return (
        <section className={`ref-acc ${open ? 'is-open' : ''}`}>
            <button
                type="button"
                className="ref-acc-head"
                aria-expanded={open}
                aria-controls={`ref-acc-${section.id}`}
                onClick={() => onToggle(open)}
            >
                <span className="ref-acc-title">{section.title}</span>
                {badge && <span className="ref-acc-badge">{badge}</span>}
                {noRecords && <UnknownMark size={16} className="ref-acc-unknown" />}
                <span className="ref-acc-chev" aria-hidden="true" />
            </button>
            {open && (
                <div id={`ref-acc-${section.id}`} className="ref-acc-body">
                    {body}
                </div>
            )}
        </section>
    );
}
