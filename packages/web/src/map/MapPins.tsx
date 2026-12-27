import type { ReactNode } from 'react';
import {
    effectiveLandmarkKind,
    type CustomMapPin,
    type MapLandmark,
    type PinDoneWord,
    type PlacedActor,
} from '@gameslate/sdk';
import { IconArrowRight, IconCheck } from '../icons.js';
import { splitExitName } from './exitName.js';
import { OPENS_MAP_CLASS } from './map-labels.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';
import { openNearestPin } from './pin-hit.js';
import { useHoldForCard } from './pinHold.js';
import { barFill } from './enemyHealth.js';
import { EnemyBar } from './EnemyBar.js';
import { doneStatusWord } from './pinDone.js';
import { findObjectiveNumber, type ObjectiveNumber } from './objective-number.js';
import { NumberSquare } from '../widgets/NumberSquare.js';
import { MapGlyph, type GlyphId, type PinRole } from './map-glyphs.js';
import {
    NEXT_BREAK_CLASS,
    NEXT_COLON_CLASS,
    NEXT_FIRST_CLASS,
    NEXT_NAME_CLASS,
    nextLabel,
    NEXT_PIN_CLASS,
    NEXT_SECOND_CLASS,
    NEXT_WORD_CLASS,
    splitName,
    type NextPin,
} from './next-pin.js';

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

/* whether a way out's words leave out that it is one */
const hidesExit = (kind: string, words: string) => kind === 'exit' && !/\bexit\b/i.test(words);

/** The number of the active objective a pin needs, as its label gives it (MAP-512). A way
 * out's tag says "Exit" where the words don't (MAP-516). */
export function pinNumber(
    lm: MapLandmark,
    activeObjectives: ReadonlyArray<{ id: string; label: string }>,
): ObjectiveNumber | undefined {
    const objective = activeObjectives.find(o => o.id === lm.requiresObjective);
    const numbered = objective && findObjectiveNumber(objective.label);
    return numbered && hidesExit(effectiveLandmarkKind(lm), numbered.words)
        ? { ...numbered, words: `Exit: ${numbered.words}` }
        : numbered;
}

/* A numbered pin's name for a screen reader (MAP-515): its square is a picture, and its state a
 * colour. "Opened" is only the word of a pin whose category gives none, so it reads "done". */
function numberedName(props: {
    kind: string;
    label: string;
    next?: NextPin;
    done: { done: boolean; auto: boolean; manual: boolean };
    doneWord: PinDoneWord;
}): string {
    const said = (word: PinDoneWord | 'Done') => (word === 'Opened' ? 'Done' : word).toLowerCase();
    const state = props.done.done
        ? said(doneStatusWord(props.done, props.doneWord))
        : `not ${said(props.doneWord)}`;
    const exit = hidesExit(props.kind, props.label) ? 'Exit: ' : '';
    return `${props.next ? 'Next: ' : ''}${exit}${props.label}, ${state}`;
}

/** A pin's name for a screen reader, where it is more than its text: a numbered pin's (MAP-515),
 * and the pin of the place the player is in, which says so (MAP-504), in both cases together. */
function pinAriaLabel(
    props: Parameters<typeof numberedName>[0] & { here?: boolean },
    numbered: boolean,
): string | undefined {
    const here = props.here ? ', you are here' : '';
    if (numbered) return `${numberedName(props)}${here}`;
    return props.here
        ? `${props.next ? nextLabel(props.label, props.next) : props.label}${here}`
        : undefined;
}

/* What marks the pin's place: its objective's number, else its picture, its glyph or a dot. A way
 * out keeps its door, with the number on its corner: where its tag has no room, a number alone
 * wouldn't say it is the way out (MAP-516). */
function PinToken(props: {
    kind: string;
    number?: string;
    tokenUrl: string | null | undefined;
    glyph?: { glyph: GlyphId; role: PinRole } | null;
    ring: string;
    tint: MapLandmark['tint'];
    tick: ReactNode;
}) {
    const { number, tokenUrl, glyph, tick } = props;
    const pip = tick && <span className="token-done-pip">{tick}</span>;
    if (number !== undefined && props.kind === 'exit' && glyph)
        return (
            <GlyphToken glyph={glyph.glyph} role={glyph.role} tint={props.tint}>
                <NumberSquare number={number} className="is-corner" />
                {pip}
            </GlyphToken>
        );
    if (number !== undefined)
        return (
            <NumberSquare number={number} className="landmark-token is-glyph">
                {pip}
            </NumberSquare>
        );
    if (tokenUrl)
        return (
            <span className={`landmark-token ${props.ring}`}>
                <img src={tokenUrl} alt="" className="landmark-token-img" loading="lazy" />
                {pip}
            </span>
        );
    if (glyph)
        return (
            <GlyphToken glyph={glyph.glyph} role={glyph.role} tint={props.tint}>
                {pip}
            </GlyphToken>
        );
    return <span className="landmark-dot">{tick}</span>;
}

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
        fought?: readonly string[];
        isSpotlighted: boolean;
        isOpen?: boolean;
        next?: NextPin;
        here?: boolean;
        lit?: boolean;
        opens?: boolean;
        glyph?: { role: PinRole } | null;
    },
    hasToken: boolean,
): string {
    const { kind, glyph } = props;
    return `map-landmark kind-${kind} ${hasToken ? 'has-token' : ''} ${glyph ? `role-${glyph.role}` : ''} ${doneClasses(props.done, props.stillAPlace)} ${props.fought ? 'is-boss-fought' : ''} ${props.isSpotlighted ? 'is-spotlight' : ''}${props.isOpen ? ' is-open-pin' : ''}${props.next ? ` ${NEXT_PIN_CLASS}` : ''}${props.here ? ' is-here-pin' : ''}${props.lit ? ' is-lit-exit' : ''}${props.opens ? ` ${OPENS_MAP_CLASS}` : ''}`;
}

/* "Next: <name>" in parts, so the label pass can show the name alone or "Next" alone where the
 * whole has no room (MAP-426); a "?" goal is "Next" alone. The words read as `nextLabel` says. */
function NextWords({ name, next }: { name: string; next: NextPin }) {
    if (next === 'unnamed') return <>Next</>;
    const halves = splitName(name);
    return (
        <>
            <span className={NEXT_WORD_CLASS}>Next</span>
            <span className={NEXT_COLON_CLASS}>: </span>
            <span className={NEXT_NAME_CLASS}>
                {halves ? (
                    <>
                        <span className={NEXT_FIRST_CLASS}>{halves[0]}</span>
                        <span className={NEXT_BREAK_CLASS}> </span>
                        <span className={NEXT_SECOND_CLASS}>{halves[1]}</span>
                    </>
                ) : (
                    name
                )}
            </span>
        </>
    );
}

/** One map pin: its model token (or a dot), a done tick, its label; tapping opens its card. */
export function MapPinButton(props: {
    lm: MapLandmark;
    /** what the pin says (`pinLabel`) */
    label: string;
    /** its objective's number, drawn as the square its Missions row has (MAP-512) */
    objective?: ObjectiveNumber;
    kind: string;
    left: string;
    top: string;
    tokenUrl: string | null | undefined;
    isSpotlighted: boolean;
    /** the pin whose card is open: its own ring, not the spotlight's (MAP-372) */
    isOpen?: boolean;
    /** the pin NEXT names (MAP-388): ringed, and labelled "Next: <name>" */
    next?: NextPin;
    /** the pin stands for the place the player is in (MAP-504): "you are here" */
    here?: boolean;
    /** the exit back to the place just left, lit for a moment (MAP-519) */
    lit?: boolean;
    /** where a tap goes elsewhere (an exit that opens its map): what a long press opens */
    onCard?: (() => void) | undefined;
    done: { done: boolean; auto: boolean; manual: boolean };
    /** what the game's own tick is called (its category's `doneWord`) */
    doneWord: PinDoneWord;
    /** the pack says this pin stays a place once the game ticks it (MAP-62): no line through it */
    stillAPlace?: boolean;
    onOpen: (lm: MapLandmark) => void;
    /** the glyph and ring when there's no token image */
    glyph?: { glyph: GlyphId; role: PinRole } | null;
    /** a boss pin whose boss is live on the Map: it steps back (MAP-366) */
    fought?: readonly string[];
}) {
    const { lm, kind, tokenUrl, done, glyph, objective } = props;
    const name = objective?.words ?? props.label;
    const ring = glyph?.role === 'boss' ? 'is-boss-ring' : (PIN_RING_CLASS[kind] ?? 'is-item-ring');
    const fought = foughtLook(props.fought);
    const tick = done.done ? <IconCheck size={8} /> : null;
    const hold = useHoldForCard(props.onCard);
    /* a tap that goes elsewhere is a tap that opens a map (MAP-518): the exit is drawn as one */
    const opens = props.onCard !== undefined;
    return (
        <button
            type="button"
            {...hold?.handlers}
            data-fought-by={fought.by}
            className={pinButtonClasses({ ...props, opens }, !!objective || !!tokenUrl || !!glyph)}
            style={{ left: props.left, top: props.top }}
            title={
                done.done
                    ? `${props.label} (${doneStatusWord(done, props.doneWord)})`
                    : `Tap for options: ${props.label}`
            }
            aria-label={pinAriaLabel(props, objective !== undefined)}
            onClick={e => {
                if (!hold?.tookHold()) openNearestPin(e, () => props.onOpen(lm));
            }}
        >
            <PinToken
                kind={kind}
                number={objective?.number}
                tokenUrl={tokenUrl}
                glyph={glyph}
                ring={ring}
                tint={lm.tint}
                tick={tick}
            />
            {opens && (
                <span className="opens-map-badge" aria-hidden="true">
                    <IconArrowRight size={9} />
                </span>
            )}
            <span className="landmark-tag">
                {props.next ? (
                    <NextWords name={name} next={props.next} />
                ) : (
                    <PinName name={name} opens={opens && objective === undefined} />
                )}
            </span>
        </button>
    );
}

/* A pin's name; an exit that opens a map has its "Exit to " in a span the label pass may drop, to
 * leave the place alone where the whole has no room (MAP-561). The words read the same whole. */
function PinName({ name, opens }: { name: string; opens: boolean }) {
    const parts = opens ? splitExitName(name) : undefined;
    if (!parts) return <>{name}</>;
    return (
        <>
            <span className="exit-to">{parts.to}</span>
            {parts.place}
        </>
    );
}

/* A boss pin whose boss is live: its class, and the live bosses of the fight, which the label
 * placer reads to see whether any of them got a name (MAP-366). */
const foughtLook = (by: readonly string[] | undefined) => ({
    cls: by ? 'is-boss-fought' : '',
    by: by?.join(' '),
});

const LIVE_ACTOR = {
    npc: { className: 'kind-npc is-live-npc', ring: 'is-npc-ring', title: 'Live NPC' },
    enemy: { className: 'kind-enemy is-live-enemy', ring: 'is-enemy-ring', title: 'Live' },
} as const;

/* A live boss wears the boss pin's ring and size (MAP-374). One named "?" is drawn as any "?"
 * enemy: nothing in the markup may say it is a boss (MAP-302). */
function liveBossLook(kind: 'npc' | 'enemy', actor: PlacedActor, ring: string) {
    const isBoss = kind === 'enemy' && actor.boss === true && actor.label !== '?';
    return {
        isBoss,
        ring: isBoss ? 'is-boss-ring' : ring,
        glyphRole: isBoss ? ('boss' as const) : kind,
    };
}

/* only an enemy with a heading shows which way it faces */
const hasFacing = (kind: 'npc' | 'enemy', actor: PlacedActor) =>
    kind === 'enemy' && actor.headingDeg !== undefined;

/** An NPC or enemy at its live position; enemies with a heading show which way they face. */
export function LiveActorPin(props: {
    actor: PlacedActor;
    kind: 'npc' | 'enemy';
    view: MapView3D;
    tokenUrl: string | null | undefined;
    /** its card is open: the open mark (MAP-372, #647), following it as it moves */
    isOpen?: boolean;
    /** it stands in for the goal pin NEXT names (MAP-399): ringed and labelled "Next: <name>" */
    next?: NextPin;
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
    if (p.behindCamera) return null;
    const pct = (n: number, of: number) =>
        `${Math.max(1, Math.min(99, (n / of) * 100)).toFixed(2)}%`;
    const showFacing = hasFacing(kind, actor);
    /* only an enemy's health is drawn: an NPC carries none (MAP-301) */
    const fill = kind === 'enemy' ? barFill(actor.health) : null;
    const { isBoss, ring, glyphRole } = liveBossLook(kind, actor, look.ring);
    return (
        <>
            <button
                type="button"
                className={`map-landmark ${look.className}${isBoss ? ' is-live-boss' : ''} has-token${fill === null ? '' : ' has-health-bar'}${props.isOpen ? ' is-open-pin' : ''}${props.next ? ` ${NEXT_PIN_CLASS}` : ''}`}
                style={{ left: pct(p.u, view.vbW), top: pct(p.v, view.vbH) }}
                data-actor-id={actor.id}
                title={`${actor.label} (${look.title})`}
                onClick={e =>
                    openNearestPin(e, () =>
                        props.onOpen({
                            id: actor.id,
                            label: actor.label,
                            world: [actor.x, actor.y, actor.z],
                            kind,
                            ...(actor.notes === undefined ? {} : { notes: actor.notes }),
                        }),
                    )
                }
            >
                {tokenUrl ? (
                    <span className={`landmark-token ${ring}`}>
                        {showFacing && (
                            <span
                                className="token-facing-ring"
                                style={{ transform: `rotate(${p.screenHeadingDeg.toFixed(1)}deg)` }}
                            />
                        )}
                        <img src={tokenUrl} alt="" className="landmark-token-img" loading="lazy" />
                    </span>
                ) : (
                    <GlyphToken glyph={kind === 'npc' ? 'npc' : 'enemy'} role={glyphRole}>
                        {showFacing && (
                            <span
                                className="token-facing-ring"
                                style={{ transform: `rotate(${p.screenHeadingDeg.toFixed(1)}deg)` }}
                            />
                        )}
                    </GlyphToken>
                )}
                <span className="landmark-tag">
                    {props.next ? <NextWords name={actor.label} next={props.next} /> : actor.label}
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
    if (p.behindCamera) return null;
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
