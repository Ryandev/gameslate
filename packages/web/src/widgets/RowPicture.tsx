import type {
    CatalogueMission,
    EvaluationContext,
    GameState,
    MissionStatus,
    RowPin,
    TimelineView,
} from '@gameslate/sdk';
import { findMissionWhere, findRowPin, namesMatcher } from '@gameslate/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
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
    guide: GuideContext | undefined,
    shows: Shows | undefined,
    pin: RowPin | null,
): StepArt | null {
    const subjects = (shows && guide?.showPictures?.(shows)) ?? [];
    if (subjects.length > 0) return { place: null, subjects };
    const place = (pin && guide?.pinPlace?.(pin)) ?? null;
    return place && { place, subjects: [] };
}

/** The pin whose piece of map stands for a row still to do: the one its Show on map opens. */
function openPin(pins: readonly RowPin[] | undefined, c: RowPictureContext): RowPin | null {
    const pin = c.state && c.ctx ? findRowPin(pins, c.state, c.ctx) : null;
    if (!pin || c.scope.level !== 'found') return pin;
    /* MISSIONS-61: a picture of an area not visited says more than its name does */
    const visited = c.scope.visited.has(pin.locationId) || c.scope.here === pin.locationId;
    return visited ? pin : null;
}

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

/* MISSIONS-61: an unseen item stays out of the picture unless the row's words name it */
function safeShows(m: CatalogueMission, c: RowPictureContext): Shows {
    const { guide, scope } = c;
    return (m.shows ?? []).filter(show => {
        if (!('item' in show) || !guide) return true;
        const label = guide.itemLabel(show.item);
        return !scope.namesUnseen(label) || namesMatcher([label])(wordsOf(m));
    });
}

/** A mission's picture, for a row the level draws. */
export function missionArt(
    m: CatalogueMission,
    status: MissionStatus,
    c: RowPictureContext,
): StepArt | null {
    if (status === 'done') return rowArt(c.guide, m.shows, m.pins?.[0] ?? null);
    return rowArt(c.guide, safeShows(m, c), status === 'active' ? openPin(m.pins, c) : null);
}

/** A timeline entry's: only one with a time has any, and what it may show is its pack's to say. */
export function entryArt(e: TimelineView['entries'][number], c: RowPictureContext): StepArt | null {
    if (!e.when) return null;
    if (e.status === 'done') return rowArt(c.guide, e.shows, e.pins?.[0] ?? null);
    return rowArt(c.guide, e.shows, e.status === 'missed' ? null : openPin(e.pins, c));
}

/** The row's picture; with none, the same space where another row of its list has one. */
export function RowPicture(props: {
    art: StepArt | null;
    aligned: boolean;
    variant: StepPicVariant;
}) {
    return props.art || props.aligned ? <StepPic art={props.art} variant={props.variant} /> : null;
}
