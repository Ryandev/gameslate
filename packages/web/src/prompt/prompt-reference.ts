import {
    belongsNow,
    createEvaluationContext,
    entryPad,
    evaluate,
    namesMatcher,
    PADS,
    referenceFound,
    referenceNow,
    spoilerKey,
    type EvaluationContext,
    type GameManifest,
    type GameState,
    type PackData,
    type PadId,
    type ReferenceEntry,
    type ReferenceRow,
} from '@gameslate/sdk';
import { padNeedName, rowRevealed } from '../pad/padSpoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { sectionViews } from '../widgets/ReferenceSections.js';
import { promptJson } from './prompt-data.js';
import { itemNames } from './prompt-state.js';
import { PROMPT_LIMITS, PROMPT_NAME_MAX, PROMPT_TEXT_MAX } from './prompt-limits.js';

/*
 * The prompt's REF section (CHAT-17 to CHAT-19): the few entries of Ref and the item guide the
 * question, the room, the player's form or an enemy beside them points at, each only where its page
 * draws it by name, and never a line that names something unseen.
 */

const MAX_ENTRIES = 6;

export interface PromptEntry {
    title: string;
    says: string[];
}

export interface ReferenceInput {
    manifest: GameManifest;
    state: GameState;
    pack?: PackData | undefined;
    spoilers: SpoilerScope;
    /** the question, with the tapped pin's name: only matched, never copied */
    asked: string;
    /** Ref entry ids the room's things name, nearest first */
    roomEntries: readonly string[];
}

interface Offered {
    entry: ReferenceEntry;
    pad: PadId | undefined;
}

/* Ref's entries as its page draws them by name, then the item guide's Ref doesn't have */
function offeredEntries(p: ReferenceInput, pack: PackData, ctx: EvaluationContext): Offered[] {
    const { state, spoilers: scope } = p;
    const { reference, itemGuide = [] } = pack.catalogue;
    const inRef = referenceNow(reference, state, ctx).flatMap(section =>
        sectionViews(scope, section, state, ctx)
            .filter(v => v.view === 'shown')
            .map(({ entry }) => ({ entry, pad: entryPad(section, entry) })),
    );
    const has = (e: ReferenceEntry) =>
        inRef.some(({ entry }) => entry.item === e.item && entry.title === e.title);
    const isShown = (e: ReferenceEntry) =>
        scope.view(
            spoilerKey.item(e.item ?? e.id),
            {
                found: referenceFound(e, state, ctx),
                safe: e.revealWhen ? evaluate(e.revealWhen, state, ctx) : undefined,
                kind: 'find',
            },
            [e.title],
        ) === 'shown';
    const inGuide = itemGuide
        .filter(e => belongsNow(e.when, state, ctx) && !has(e) && isShown(e))
        .map(entry => ({ entry, pad: entry.pad }));
    return [...inRef, ...inGuide];
}

/* the moves of what the player has on: an entry with rows on the pad's buttons (CHAT-17) */
function isWorn({ entry }: Offered, { equipped }: GameState): boolean {
    if (equipped === undefined) return false; /* not tracked */
    const onPad = entry.rows?.some(r => r.buttons !== undefined) ?? false;
    return onPad && (equipped === null ? entry.item === undefined : entry.item === equipped);
}

const longestFirst = (list: readonly Offered[]) =>
    [...list].sort((a, b) => b.entry.title.length - a.entry.title.length);

function pick(p: ReferenceInput, offered: readonly Offered[]): Offered[] {
    const { state, asked, roomEntries } = p;
    const room = state.position?.roomId;
    const foes = (state.enemies ?? []).filter(e => room !== undefined && e.roomId === room);
    const names = ({ entry }: Offered, text: string) => namesMatcher([entry.title])(text);
    const order = [
        ...longestFirst(offered.filter(o => names(o, asked))),
        ...roomEntries.flatMap(id => offered.find(o => o.entry.id === id) ?? []),
        ...longestFirst(offered.filter(o => isWorn(o, state))),
        ...longestFirst(offered.filter(o => foes.some(f => names(o, f.label)))),
    ];
    return [...new Set(order)].slice(0, MAX_ENTRIES);
}

/* "Goron Pound (A held, B): With A held …": the pad's buttons by the names its picture has */
function rowLine(row: ReferenceRow, pad: PadId | undefined): string {
    const nameOf = (id: string) => {
        const on = pad && [...PADS[pad].buttons, ...PADS[pad].groups].find(b => b.id === id);
        return on ? on.name : id;
    };
    const held = (row.with ?? []).map(id => `${nameOf(id)} held`);
    const pressed = (row.buttons ?? []).map(nameOf).join(' or ');
    const how = [...held, ...(pressed ? [pressed] : []), ...(row.when ?? [])].join(', ');
    const also = row.also ? ` Needs: ${row.also.join(', ')}.` : '';
    return `${row.label}${how ? ` (${how})` : ''}: ${row.detail}${also}`;
}

const rewardLines = ({ reward }: ReferenceEntry): string[] => {
    if (reward === undefined) return [];
    if (typeof reward === 'string') return [`Reward: ${reward}`];
    return reward.map(t => `Reward for ${t.count}: ${t.text}`);
};

/* The entry's lines, the most telling first. What drops it is not among them (CHAT-19). */
function linesOf(
    { entry, pad }: Offered,
    p: ReferenceInput,
    needName: (id: string) => string | null,
    ctx: EvaluationContext,
): string[] {
    const rows = (entry.rows ?? []).filter(r => rowRevealed(r, p.state, ctx));
    const rowLines = rows.flatMap(r => {
        const needs = (r.needs ?? []).map(needName);
        /* a use whose item the level keeps back would hint at it: the row stays behind */
        if (needs.includes(null)) return [];
        return [rowLine(r, pad) + (needs.length > 0 ? ` Needs: ${needs.join(', ')}.` : '')];
    });
    const needs = (entry.needs ?? []).flatMap(id => needName(id) ?? []);
    return [
        ...(entry.summary ? [entry.summary] : []),
        ...rowLines,
        ...(entry.uses ?? []),
        ...(entry.sequence ? [`Notes to play: ${entry.sequence.join(', ')}`] : []),
        ...(entry.notes ?? []),
        ...(entry.where ? [`Where: ${entry.where}`] : []),
        ...(needs.length > 0 ? [`Needs: ${needs.join(', ')}`] : []),
        ...(entry.needsText ? [`Needs: ${entry.needsText}`] : []),
        ...rewardLines(entry),
    ].filter(line => line.length <= PROMPT_TEXT_MAX && !p.spoilers.namesUnseen(line));
}

/** The entries for this question, within the section's limit; none: no section. */
export function referenceEntries(p: ReferenceInput): PromptEntry[] {
    const { pack, state } = p;
    if (!pack) return [];
    const ctx = createEvaluationContext(pack.catalogue, state);
    const names = itemNames(p.manifest, pack.catalogue);
    const needName = padNeedName(p.spoilers, id => names.get(id) ?? id, state, ctx);
    const out: PromptEntry[] = [];
    const fits = (entries: PromptEntry[]) => promptJson(entries).length <= PROMPT_LIMITS.reference;
    for (const offered of pick(p, offeredEntries(p, pack, ctx))) {
        const { title } = offered.entry;
        if (title.length > PROMPT_NAME_MAX) continue;
        const says: string[] = [];
        for (const line of linesOf(offered, p, needName, ctx)) {
            if (fits([...out, { title, says: [...says, line] }])) says.push(line);
        }
        if (says.length > 0) out.push({ title, says });
    }
    return out;
}
