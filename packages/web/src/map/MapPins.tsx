import type { ReactNode } from 'react';
import type { CustomMapPin, MapLandmark, PinDoneWord, PlacedActor } from '@gameslate/sdk';
import { IconCheck } from '../icons.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';
import { openNearestPin } from './pin-hit.js';
import { barFill } from './enemyHealth.js';
import { EnemyBar } from './EnemyBar.js';
import { doneStatusWord } from './pinDone.js';
import { MapGlyph, type GlyphId, type PinRole } from './map-glyphs.js';

/* Map pins: registry pins (MapPinButton) and actors streamed live from the game (LiveActorPin). */

const PIN_RING_CLASS: Record<string, string> = {
    enemy: 'is-enemy-ring',
    npc: 'is-npc-ring',
    entry: 'is-entry-ring',
    exit: 'is-entry-ring',
};

/** A token with a map glyph, ringed by role, for a pin without an extracted image. */
function GlyphToken({
    glyph,
    role,
    tint,
    children,
}: {
    glyph: GlyphId;
    role: PinRole;
    /** a colour code (a locked door and its key) overriding the role's ring */
    tint?: MapLandmark['tint'];
    children?: ReactNode;
}) {
    return (
        <span className={`landmark-token is-glyph is-${role}-ring ${tint ? `tint-${tint}` : ''}`}>
            <MapGlyph id={glyph} />
            {children}
        </span>
    );
}

/*
 * What a pin is called on the Map: its objective's label while that objective is active, as its
 * card has it (MAP-108): the game numbers objectives by their place on the current difficulty.
 */
export const pinLabel = (
    lm: MapLandmark,
    activeObjectives: ReadonlyArray<{ id: string; label: string }>,
): string => activeObjectives.find(o => o.id === lm.requiresObjective)?.label ?? lm.label;

/* `is-place`: the game ticked a pin the pack keeps a place (MAP-180); a hand tick is not that, and
 * the player's tick wins over the game's (MAP-190), so a pin ticked both ways keeps the line. */
function doneClasses(
    done: { done: boolean; auto: boolean; manual: boolean },
    stillAPlace: boolean | undefined,
) {
    if (!done.done) return '';
    return done.auto && !done.manual && stillAPlace ? 'is-done is-place' : 'is-done';
}

/** The classes of a landmark pin's button, in the order the stylesheet and the baselines know. */
function pinButtonClasses(
    props: {
        kind: string;
        done: { done: boolean; auto: boolean; manual: boolean };
        stillAPlace?: boolean;
        fought?: boolean;
        isSpotlighted: boolean;
        isOpen?: boolean;
        glyph?: { role: PinRole } | null;
    },
    hasToken: boolean,
): string {
    const { kind, glyph } = props;
    return `map-landmark kind-${kind} ${hasToken ? 'has-token' : ''} ${glyph ? `role-${glyph.role}` : ''} ${doneClasses(props.done, props.stillAPlace)} ${props.fought ? 'is-boss-fought' : ''} ${props.isSpotlighted ? 'is-spotlight' : ''}${props.isOpen ? ' is-open-pin' : ''}`;
}

/** One map pin: its model token (or a dot), a done tick, its label; tapping opens its card. */
export function MapPinButton(props: {
    lm: MapLandmark;
    /** what the pin says (`pinLabel`) */
    label: string;
    kind: string;
    left: string;
    top: string;
    tokenUrl: string | null | undefined;
    isSpotlighted: boolean;
    /** the pin whose card is open: its own ring, not the spotlight's (MAP-372) */
    isOpen?: boolean;
    done: { done: boolean; auto: boolean; manual: boolean };
    /** what the game's own tick is called (its category's `doneWord`) */
    doneWord: PinDoneWord;
    /** the pack says this pin stays a place once the game ticks it (MAP-62): no line through it */
    stillAPlace?: boolean;
    onOpen: (lm: MapLandmark) => void;
    /** the glyph and ring when there's no token image */
    glyph?: { glyph: GlyphId; role: PinRole } | null;
    /** a boss pin whose boss is live on the Map: it steps back (MAP-366) */
    fought?: boolean;
}) {
    const { lm, kind, tokenUrl, done, glyph } = props;
    const ring = glyph?.role === 'boss' ? 'is-boss-ring' : (PIN_RING_CLASS[kind] ?? 'is-item-ring');
    const tick = done.done ? <IconCheck size={8} /> : null;
    return (
        <button
            type="button"
            className={pinButtonClasses(props, !!tokenUrl || !!glyph)}
            style={{ left: props.left, top: props.top }}
            title={
                done.done
                    ? `${props.label} (${doneStatusWord(done, props.doneWord)})`
                    : `Tap for options: ${props.label}`
            }
            onClick={e => openNearestPin(e, () => props.onOpen(lm))}
        >
            {tokenUrl ? (
                <span className={`landmark-token ${ring}`}>
                    <img src={tokenUrl} alt="" className="landmark-token-img" loading="lazy" />
                    {tick && <span className="token-done-pip">{tick}</span>}
                </span>
            ) : glyph ? (
                <GlyphToken glyph={glyph.glyph} role={glyph.role} tint={lm.tint}>
                    {tick && <span className="token-done-pip">{tick}</span>}
                </GlyphToken>
            ) : (
                <span className="landmark-dot">{tick}</span>
            )}
            <span className="landmark-tag">{props.label}</span>
        </button>
    );
}

const LIVE_ACTOR = {
    npc: { className: 'kind-npc is-live-npc', ring: 'is-npc-ring', title: 'Live NPC' },
    enemy: { className: 'kind-enemy is-live-enemy', ring: 'is-enemy-ring', title: 'Live' },
} as const;

/** An NPC or enemy at its live position; enemies with a heading show which way they face. */
export function LiveActorPin(props: {
    actor: PlacedActor;
    kind: 'npc' | 'enemy';
    view: MapView3D;
    tokenUrl: string | null | undefined;
    /** its card is open: the open mark (MAP-372, #647), following it as it moves */
    isOpen?: boolean;
    onOpen: (lm: MapLandmark) => void;
}) {
    const { actor, kind, view, tokenUrl } = props;
    const look = LIVE_ACTOR[kind];
    const p = projectWorldToMap3D(view, {
        x: actor.x,
        y: actor.y,
        z: actor.z,
        headingDeg: actor.headingDeg ?? 0,
    });
    const pct = (n: number, of: number) =>
        `${Math.max(1, Math.min(99, (n / of) * 100)).toFixed(2)}%`;
    const showFacing = kind === 'enemy' && actor.headingDeg !== undefined;
    /* only an enemy's health is drawn: an NPC carries none (MAP-301) */
    const fill = kind === 'enemy' ? barFill(actor.health) : null;
    return (
        <>
            <button
                type="button"
                className={`map-landmark ${look.className} has-token${fill === null ? '' : ' has-health-bar'}${props.isOpen ? ' is-open-pin' : ''}`}
                style={{ left: pct(p.u, view.vbW), top: pct(p.v, view.vbH) }}
                title={`${actor.label} (${look.title})`}
                onClick={e =>
                    openNearestPin(e, () =>
                        props.onOpen({
                            id: actor.id,
                            label: actor.label,
                            world: [actor.x, actor.y, actor.z],
                            kind,
                        }),
                    )
                }
            >
                {tokenUrl ? (
                    <span className={`landmark-token ${look.ring}`}>
                        {showFacing && (
                            <span
                                className="token-facing-ring"
                                style={{ transform: `rotate(${p.screenHeadingDeg.toFixed(1)}deg)` }}
                            />
                        )}
                        <img src={tokenUrl} alt="" className="landmark-token-img" loading="lazy" />
                    </span>
                ) : (
                    <GlyphToken
                        glyph={kind === 'npc' ? 'npc' : 'enemy'}
                        role={kind === 'npc' ? 'npc' : 'enemy'}
                    >
                        {showFacing && (
                            <span
                                className="token-facing-ring"
                                style={{ transform: `rotate(${p.screenHeadingDeg.toFixed(1)}deg)` }}
                            />
                        )}
                    </GlyphToken>
                )}
                <span className="landmark-tag">
                    {actor.label}
                    {fill !== null && <EnemyBar fill={fill} />}
                </span>
            </button>
            {fill !== null && (
                <span
                    className="enemy-bar-layer"
                    style={{ left: pct(p.u, view.vbW), top: pct(p.v, view.vbH) }}
                >
                    <EnemyBar fill={fill} className="is-under-pin" />
                </span>
            )}
        </>
    );
}

/** A player's note as a landmark, so it shares the pin card, done marks and spotlight. */
export const noteLandmark = (note: CustomMapPin): MapLandmark => ({
    id: note.id,
    label: note.label,
    world: note.world,
    kind: 'note',
});

/** One of the player's own map notes. */
export function NotePin(props: {
    note: CustomMapPin;
    view: MapView3D;
    isSpotlighted: boolean;
    isOpen?: boolean;
    done: boolean;
    onOpen: (lm: MapLandmark, note: CustomMapPin) => void;
}) {
    const { note, view, done } = props;
    const p = projectWorldToMap3D(view, {
        x: note.world[0],
        y: note.world[1],
        z: note.world[2],
        headingDeg: 0,
    });
    const pct = (n: number, of: number) =>
        `${Math.max(1, Math.min(99, (n / of) * 100)).toFixed(2)}%`;
    return (
        <button
            type="button"
            className={`map-landmark kind-note ${done ? 'is-done' : ''} ${props.isSpotlighted ? 'is-spotlight' : ''}${props.isOpen ? ' is-open-pin' : ''}`}
            style={{ left: pct(p.u, view.vbW), top: pct(p.v, view.vbH) }}
            title={note.note ? `${note.label} — ${note.note}` : note.label}
            onClick={e => {
                e.stopPropagation();
                props.onOpen(noteLandmark(note), note);
            }}
        >
            <span className="landmark-dot">{done ? <IconCheck size={8} /> : null}</span>
            <span className="landmark-tag">{note.label}</span>
        </button>
    );
}
