import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { isSharedFloor } from '../session/sharedLayers.js';
import { useReloadHold } from '../session/reloadHold.js';
import type { CustomMapPin, GameState, MapLandmark, MapLayer, PinRule } from '@mabelguide/sdk';
import { pointInPolygon } from '../map/floorplan.js';
import { getLandmarkDoneState } from '../ai/llm.js';
import type { MapView3D } from '../map/map-projection.js';
import type { MapPanelProps, SpotHintPayload } from '../map/map-types.js';
import {
    clientToViewBox,
    findNoteDraft,
    noteDraftToPin,
    notePinCardText,
    playerNotePoint,
    type NoteDraft,
} from '../notes/note-draft.js';
import type { SpotCardState } from '../map/SpotPopover.js';
import { CONTROL_SELECTOR, MARKER_SELECTOR, closestFromEvent } from './stageTargets.js';

/* A tap within this many viewBox units of a nudge zone's centre counts as on it. */
const NUDGE_ZONE_HIT_RADIUS = 52;
/* Focus the note title once the editor has mounted. */
const NOTE_FOCUS_DELAY_MS = 40;

/** Whether a tap at (u, v) lands on the nudge highlight (its room polygon, or the zone around it). */
export function hitsNudgeHighlight(
    u: number,
    v: number,
    highlight:
        | { kind: 'polygon'; pts: Array<[number, number]> }
        | { kind: 'zone'; u: number; v: number }
        | null,
): boolean {
    if (highlight?.kind === 'polygon') return pointInPolygon(u, v, highlight.pts);
    if (highlight?.kind === 'zone')
        return Math.hypot(u - highlight.u, v - highlight.v) <= NUDGE_ZONE_HIT_RADIUS;
    return false;
}

const cardFor = (payload: SpotHintPayload): SpotCardState => ({
    payload,
    step2Open: false,
    aiLoading: false,
    aiReply: null,
});

export interface MapPopoverDeps extends Pick<
    MapPanelProps,
    | 'locationId'
    | 'gameState'
    | 'manualDoneForGame'
    | 'pinRules'
    | 'optionsOpen'
    | 'onToggleOptions'
    | 'onDismissNudgeCard'
    | 'onUpsertCustomPin'
    | 'getSpotHint'
    | 'positionRef'
    | 'nudgeCard'
> {
    view: MapView3D;
    /** the floor the player's room is on, which may not be the one shown (MAP-626) */
    playerLayer: MapLayer;
    tilted: boolean;
    viewBox: [number, number];
    viewportElRef: React.RefObject<HTMLDivElement | null>;
    stageCenterPoint: () => { u: number; v: number };
    nudgeHighlight: Parameters<typeof hitsNudgeHighlight>[2];
    /** the pin a nudge points at, as its card may say it, or null */
    destination: () => MapLandmark | null;
}

type ClientTap = (clientX: number, clientY: number) => void;

/** The viewBox point under a screen position; null when the map has no size, or (insideOnly) the
 * position is off it. */
function viewBoxPointAt(
    viewport: HTMLDivElement | null,
    viewBox: [number, number],
    at: { x: number; y: number; insideOnly: boolean },
) {
    const rect = viewport?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const outside = at.x < rect.left || at.x > rect.right || at.y < rect.top || at.y > rect.bottom;
    if (at.insideOnly && outside) return null;
    return clientToViewBox(rect, at.x, at.y, viewBox);
}

/** The note editor: a new note at a map point, the player, or the view's centre; then saved. */
function useNoteDraft(d: MapPopoverDeps, closeOthers: () => void) {
    const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
    /* a note being written holds a reload, focused or not (SHELL-65) */
    useReloadHold(noteDraft !== null);
    const noteTitleInputRef = useRef<HTMLInputElement | null>(null);

    const openNoteDraftAtUv = (u: number, v: number, exactWorld?: [number, number, number]) => {
        const draft = findNoteDraft({
            view: d.view,
            tilted: d.tilted,
            u,
            v,
            playerY: d.positionRef.current?.y,
            ...(exactWorld ? { exactWorld } : {}),
            now: Date.now(),
            random: Math.random,
        });
        /* MAP-546: a tap that meets no plane in front of the camera drops no note */
        if (!draft) return;
        closeOthers();
        setNoteDraft(draft);
        window.setTimeout(() => noteTitleInputRef.current?.focus(), NOTE_FOCUS_DELAY_MS);
    };

    const openAtPlayerOrCenter = () => {
        /* the player's coordinates mean nothing on a shared floor (MAP-509): the view's centre */
        const atPlayer = isSharedFloor(d.view.layer)
            ? null
            : playerNotePoint(d.view, d.positionRef.current, d.playerLayer);
        if (atPlayer) {
            openNoteDraftAtUv(atPlayer.u, atPlayer.v, atPlayer.world);
            return;
        }
        const centre = d.stageCenterPoint();
        openNoteDraftAtUv(centre.u, centre.v);
    };

    const toggleNewNote = () => {
        if (noteDraft && !noteDraft.isEdit) setNoteDraft(null);
        else openAtPlayerOrCenter();
    };

    const submitNoteDraft = () => {
        const pin = noteDraft ? noteDraftToPin(noteDraft, d.locationId) : null;
        if (!pin) return;
        d.onUpsertCustomPin(pin);
        setNoteDraft(null);
    };

    return {
        noteDraft,
        setNoteDraft,
        noteTitleInputRef,
        openNoteDraftAtUv,
        toggleNewNote,
        submitNoteDraft,
    };
}

/** Escape closes everything. */
function useEscape(close: () => void, onDismissNudgeCard: () => void) {
    const closeRef = useRef(close);
    closeRef.current = close;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            closeRef.current();
            onDismissNudgeCard();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onDismissNudgeCard]);
}

/** Click and right-click on the stage, leaving taps on buttons, popovers and pins to them. */
function stageHandlers(refs: {
    suppressTapUntilRef: { current: number };
    bareTapRef: { current: ClientTap | null };
    openNoteAtClientPosRef: { current: ClientTap | null };
}) {
    return {
        onStageClick: (e: React.MouseEvent<HTMLDivElement>) => {
            if (Date.now() < refs.suppressTapUntilRef.current) return;
            if (
                closestFromEvent(
                    e,
                    `${CONTROL_SELECTOR}, .panel-config-pop, .spot-popover, ${MARKER_SELECTOR}`,
                )
            )
                return;
            refs.bareTapRef.current?.(e.clientX, e.clientY);
        },
        onStageContextMenu: (e: React.MouseEvent<HTMLDivElement>) => {
            e.preventDefault();
            if (closestFromEvent(e, '.panel-config-pop, .spot-popover')) return;
            if (!closestFromEvent(e, `${CONTROL_SELECTOR}, ${MARKER_SELECTOR}`)) {
                refs.openNoteAtClientPosRef.current?.(e.clientX, e.clientY);
            }
        },
    };
}

/** A player note's card: its text and whether it's marked done. */
function noteCard(lm: MapLandmark, pin: CustomMapPin, d: MapPopoverDeps): SpotCardState {
    const done = getLandmarkDoneState(lm, d.gameState, d.manualDoneForGame, d.pinRules);
    return cardFor({
        title: pin.label,
        tier1: notePinCardText(pin, done.manual),
        landmark: lm,
        customPin: pin,
    });
}

/**
 * The map's popovers (a pin's spot card, the note editor) and what taps on the stage do: an
 * outside tap closes whatever is open, a tap on the nudge highlight opens its hint, a long press
 * or right click starts a note there. Only one popover is open at a time.
 */
export function useMapPopovers(d: MapPopoverDeps) {
    const [spotCard, setSpotCard] = useState<SpotCardState | null>(null);
    const notes = useNoteDraft(d, () => {
        d.onDismissNudgeCard();
        setSpotCard(null);
        if (d.optionsOpen) d.onToggleOptions();
    });
    const { noteDraft, setNoteDraft } = notes;
    /* set by the gesture handler after a drag, so its trailing click isn't a tap */
    const suppressTapUntilRef = useRef<number>(0);
    const bareTapRef = useRef<ClientTap | null>(null);
    const openNoteAtClientPosRef = useRef<ClientTap | null>(null);
    const showSpotHint = (payload: SpotHintPayload | null) => {
        if (payload) setSpotCard(cardFor(payload));
    };
    const closeAll = () => {
        setSpotCard(null);
        setNoteDraft(null);
    };
    useEscape(closeAll, d.onDismissNudgeCard);

    const pointAt = (x: number, y: number, insideOnly: boolean) =>
        viewBoxPointAt(d.viewportElRef.current, d.viewBox, { x, y, insideOnly });
    openNoteAtClientPosRef.current = (clientX, clientY) => {
        const p = pointAt(clientX, clientY, true);
        if (p) notes.openNoteDraftAtUv(p.u, p.v);
    };

    const openSpotCardForLandmark = (lm: MapLandmark, customPin?: CustomMapPin) => {
        d.onDismissNudgeCard();
        setNoteDraft(null);
        /* MAP-34: Map Options stayed open over the card's route banner (ui:demo, 2026-12-18) */
        if (d.optionsOpen) d.onToggleOptions();
        if (customPin) setSpotCard(noteCard(lm, customPin, d));
        else showSpotHint(d.getSpotHint(lm));
    };

    /** An outside tap first closes whatever popover is open; true when one was. */
    const dismissOpenPopover = (): boolean => {
        if (!spotCard && !d.nudgeCard && !noteDraft && !d.optionsOpen) return false;
        closeAll();
        if (d.nudgeCard) d.onDismissNudgeCard();
        if (d.optionsOpen) d.onToggleOptions();
        return true;
    };
    bareTapRef.current = (clientX, clientY) => {
        if (dismissOpenPopover()) return;
        const p = pointAt(clientX, clientY, false);
        if (p && hitsNudgeHighlight(p.u, p.v, d.nudgeHighlight)) {
            showSpotHint(d.getSpotHint(d.destination(), p));
        }
    };

    const gestureRefs = { suppressTapUntilRef, bareTapRef, openNoteAtClientPosRef };
    return {
        ...notes,
        spotCard,
        setSpotCard,
        gestureRefs,
        showSpotHint,
        closeAll,
        openSpotCardForLandmark,
        ...stageHandlers(gestureRefs),
    };
}

export type MapPopovers = ReturnType<typeof useMapPopovers>;

/** Pins still to do, for "route through all" from a spot card. */
export function openPins(
    pins: readonly MapLandmark[],
    gameState: GameState | null,
    manualDone: Set<string>,
    pinRules: readonly PinRule[],
): MapLandmark[] {
    return pins.filter(p => !getLandmarkDoneState(p, gameState, manualDone, pinRules).done);
}
