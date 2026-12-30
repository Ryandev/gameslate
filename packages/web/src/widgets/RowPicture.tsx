import type {
    CatalogueMission,
    EvaluationContext,
    GameState,
    MissionStatus,
    RowPin,
    TimelineView,
} from '@mabelguide/sdk';
import { findMissionWhere, findRowPin, namesMatcher, spoilerKey } from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { EVERYTHING_SCOPE, type SpoilerScope } from '../spoilers/spoiler-scope.js';
import type { StepArt } from './step-art.js';
import { StepPic, type StepPicVariant } from './StepPic.js';

/* The small picture at the head of a quest's or a timeline entry's row (MISSIONS-51, 59 to 62). */

type Shows = NonNullable<CatalogueMission['shows']>;

export interface RowPictureContext {
    guide: GuideContext | undefined;
    state: GameState | null | undefined;
    ctx: EvaluationContext | null | undefined;
    scope: SpoilerScope;
}

/** What the row shows, else the piece of map around its pin; null with neither. */
function rowArt(
    c: RowPictureContext,
    shows: Shows | undefined,
    pin: RowPin | null | undefined,
    done: boolean,
): StepArt | null {
    const { guide, scope } = c;
    const subjects = (shows && guide?.showPictures?.(shows)) ?? [];
    if (subjects.length > 0) return { place: null, subjects };
    /* MISSIONS-61: the guide asks the Map's own rules what the level keeps back there */
    const place = (pin && guide?.pinPlace?.(pin, { scope, done })) ?? null;
    return place && { place, subjects: [] };
}

/** The pin whose piece of map stands for a row still to do: the one its Show on map opens. */
const openPin = (pins: readonly RowPin[] | undefined, c: RowPictureContext): RowPin | null =>
    c.state && c.ctx ? findRowPin(pins, c.state, c.ctx) : null;

const rewardWords = (reward: CatalogueMission['reward']): string[] =>
    typeof reward === 'string' ? [reward] : (reward ?? []).map(tier => tier.text);

const wordsOf = (m: CatalogueMission): string =>
    [
        m.title,
        findMissionWhere(m),
        m.needsText,
        ...rewardWords(m.reward),
        m.detail,
        ...(m.steps ?? []).map(step => step.label),
    ].join('\n');

/* MISSIONS-61: an unseen item stays out of the picture, by its id or by its icon, unless the row's
 * words name it. An icon several items share tells of none while one of them is no secret. */
function safeShows(m: CatalogueMission, c: RowPictureContext): Shows {
    const { guide, scope } = c;
    if (!guide) return [];
    const isSafe = (itemId: string) => {
        const label = guide.itemLabel(itemId);
        /* "40 tokens: Bombchus" names a Bombchu */
        const isNamed = namesMatcher([label, `${label}s`]);
        return !scope.namesUnseen(label) || isNamed(wordsOf(m));
    };
    return (m.shows ?? []).filter(show => {
        if ('actor' in show) return true;
        if ('item' in show) return isSafe(show.item);
        const items = guide.itemsWithIcon?.(show.icon) ?? [];
        return items.length === 0 || items.some(isSafe);
    });
}

/** A mission's picture, for a row the level draws. */
export function missionArt(
    m: CatalogueMission,
    status: MissionStatus,
    row: RowPictureContext,
): StepArt | null {
    /* SPOILERS-13: a row the player revealed is drawn as "Everything" draws it, its picture too */
    const isRevealed = row.scope.isRevealed(spoilerKey.mission(m.id));
    const c = isRevealed ? { ...row, scope: EVERYTHING_SCOPE } : row;
    const art =
        status === 'done'
            ? rowArt(c, m.shows, m.pins?.[0], true)
            : rowArt(c, safeShows(m, c), status === 'active' ? openPin(m.pins, c) : null, false);
    return isRevealed ? atEverything(art) : art;
}

/* SPOILERS-85: its picture is cut as "Everything" cuts it too (SPOILERS-13), not by the page's level */
function atEverything(art: StepArt | null): StepArt | null {
    const cells = art?.place?.cells;
    if (!art?.place || !cells) return art;
    return { ...art, place: { ...art.place, cells: { ...cells, level: 'all' } } };
}

/** A timeline entry's: only one with a time has any, and what it may show is its pack's to say. */
export function entryArt(e: TimelineView['entries'][number], c: RowPictureContext): StepArt | null {
    if (!e.when) return null;
    if (e.status === 'done') return rowArt(c, e.shows, e.pins?.[0], true);
    return rowArt(c, e.shows, e.status === 'missed' ? null : openPin(e.pins, c), false);
}

/** The row's picture; with none, the same space where another row of its list has one. */
export function RowPicture(props: {
    art: StepArt | null;
    aligned: boolean;
    variant: StepPicVariant;
}) {
    return props.art || props.aligned ? <StepPic art={props.art} variant={props.variant} /> : null;
}
