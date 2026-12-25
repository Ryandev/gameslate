import {
    effectiveLandmarkKind,
    counterByRole,
    getActiveChips,
    getActiveObjectivesForDifficulty,
    getObjectiveStatus,
    isChipWithheld,
    type Catalogue,
    type GameManifest,
    type PackData,
    type GameState,
    type MapLandmark,
    variantShuffling,
} from '@gameslate/sdk';
import { getLandmarkDoneState, isLandmarkHidden, nextTier, shortenChipText } from './llm.js';
import { inShownCategory, type CategoryShown } from '../map/pinVisibility.js';
import { findDifficultyLabel, promptAreaName } from '../prompt/prompt-names.js';
import { inLayer, pinAsShown, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/*
 * The 3-4 suggested questions above the chat composer, from the player's room, boss fight,
 * objectives, uncollected pins on this map, the pack's own chips, and the hint tier.
 *
 * Follow-up for the architecture goal: the boss-arena, magic-meter and Small Key heuristics below
 * are Zelda knowledge and belong in the packs as chips once a condition kind can say "an
 * uncollected pin labelled X is on this map" (game-packs.md: a new check is a new condition kind).
 */

export interface ContextualPromptChip {
    id: string;
    label: string;
    prompt: string;
    tierOverride?: 1 | 2 | 3;
    landmark?: MapLandmark;
}

export interface ChipParams {
    pack: PackData | undefined;
    manifest: GameManifest | null;
    state: GameState | null;
    chatCount: number;
    currentTier: 1 | 2 | 3;
    manualDoneForGame?: Set<string>;
    /** whether pins of this category may be offered (`categoryOfferedFor`) */
    categoryShown: CategoryShown;
    /** the game's spoiler level and reveals: no chip names what it keeps back (SPOILERS-16) */
    spoilers: SpoilerScope;
}

const MAX_CHIPS = 4;
/* Some sections stop at three so the general "next step" / "secrets" chips still fit. */
const ROOM_FOR_GENERAL = 3;

/** At most four chips, no two with the same label (case-insensitive), none naming something the
 * spoiler level keeps back (SPOILERS-16). */
class ChipList {
    readonly chips: ContextualPromptChip[] = [];
    private readonly spoilers: SpoilerScope;

    constructor(spoilers: SpoilerScope) {
        this.spoilers = spoilers;
    }

    get count(): number {
        return this.chips.length;
    }

    /** level 1: the prompt names no objective not done (SPOILERS-15), so no chip asks about one */
    get namesOpenObjectives(): boolean {
        return this.spoilers.level !== 'found';
    }

    /** SPOILERS-26: below level 3 a pack chip with a `revealWhen` waits for it to hold */
    offersChip(id: string, catalogue: Catalogue, state: GameState): boolean {
        const revealWhen = catalogue.chips.find(c => c.id === id)?.revealWhen;
        return !isChipWithheld(this.spoilers.level, { revealWhen }, state);
    }

    push(chip: ContextualPromptChip): void {
        if (this.chips.length >= MAX_CHIPS) return;
        if (this.spoilers.namesUnseen(chip.label) || this.spoilers.namesUnseen(chip.prompt)) return;
        const label = chip.label.toLowerCase();
        if (this.chips.some(c => c.label.toLowerCase() === label)) return;
        this.chips.push(chip);
    }
}

interface Scene {
    state: GameState;
    manifest: GameManifest;
    locName: string;
    /** Pins on this map that aren't calibration, enemies, done or in a hidden category. */
    uncollected: MapLandmark[];
    /** item locations may be randomised (`variantShuffling` isn't plain): holding an item
     * doesn't complete an objective */
    shuffled: boolean;
    catalogue: Catalogue | undefined;
}

/** Below this share of the magic meter, a boss fight offers "Refill Magic here?" */
const LOW_MAGIC_FRACTION = 0.35;

function bossChips(list: ChipList, { state, locName, catalogue }: Scene): void {
    const bossName = locName.replace(/('s Lair| Boss)$/i, '').trim();
    list.push({
        id: `boss-how-${state.locationId}`,
        label: shortenChipText(`How to beat ${bossName}`, 30),
        prompt: `How do I stun and defeat ${bossName} in ${locName} using my current inventory?`,
    });
    const magic = counterByRole(catalogue, state, 'magic')?.fraction;
    if (typeof magic === 'number' && magic < LOW_MAGIC_FRACTION) {
        list.push({
            id: 'boss-low-magic',
            label: 'Refill Magic here?',
            prompt: `My Magic Meter is at ${Math.round(magic * 100)}% in ${locName}. How can I refill magic during this fight?`,
        });
    } else {
        list.push({
            id: `boss-gear-${state.locationId}`,
            label: 'Best gear for this fight',
            prompt: `Which weapon, shield, tunic, or item in my inventory works best in ${locName}?`,
        });
    }
    list.push({
        id: `boss-timing-${state.locationId}`,
        label: 'Weak point & timing',
        prompt: `What is the main attack pattern or timing window to watch for in ${locName}?`,
    });
}

/* Failed objectives first, then incomplete ones (with "N left" when partly done). */
function objectiveChips(
    list: ChipList,
    { state, manifest, locName, uncollected, shuffled }: Scene,
): void {
    const objectives = getActiveObjectivesForDifficulty(
        manifest,
        state.locationId,
        state.difficulty,
    );
    for (const obj of objectives) {
        if (getObjectiveStatus(obj, state, shuffled) !== 'failed') continue;
        list.push({
            id: `obj-failed-${obj.id}`,
            label: shortenChipText(`Why failed: ${obj.label}`, 30),
            prompt: `Objective "${obj.label}" just failed in ${locName}. What caused that and how do I prevent it?`,
        });
    }
    for (const obj of objectives) {
        if (list.count >= ROOM_FOR_GENERAL || !list.namesOpenObjectives) break;
        if (getObjectiveStatus(obj, state, shuffled) !== 'incomplete') continue;
        const prog = state.objectiveProgress?.[obj.id];
        const remaining = prog ? Math.max(0, prog.target - prog.current) : 0;
        const partlyDone = prog !== undefined && prog.current > 0 && remaining > 0;
        list.push({
            id: `obj-inc-${obj.id}`,
            label: partlyDone
                ? `${shortenChipText(obj.label, 20)} (${remaining} left)`
                : shortenChipText(obj.label, 30),
            prompt: partlyDone
                ? `I've completed ${prog.current}/${prog.target} for "${obj.label}" in ${locName} (${remaining} remaining). Where are the remaining ones from where I am right now?`
                : `How do I complete "${obj.label}" in ${locName} from where I am right now?`,
            landmark: uncollected.find(lm => lm.requiresObjective === obj.id),
        });
    }
}

/* Uncollected progression chests, a Small Key when the player has none, named chests in towns. */
function pinChips(list: ChipList, { state, locName, uncollected, catalogue }: Scene): void {
    const progression = uncollected.filter(
        lm =>
            effectiveLandmarkKind(lm) === 'objective' &&
            !lm.requiresObjective &&
            lm.label !== 'Small Key Chest',
    );
    for (const ch of progression.slice(0, 2)) {
        list.push({
            id: `chest-${ch.id}`,
            label: shortenChipText(`Get ${ch.label.replace(/\s*Chest$/i, '')}`, 28),
            prompt: `How do I reach ${ch.label} in ${locName} from where I am right now?`,
            landmark: ch,
        });
    }
    if (
        counterByRole(catalogue, state, 'keys')?.value === 0 &&
        uncollected.some(lm => lm.label === 'Small Key Chest')
    ) {
        list.push({
            id: 'dungeon-small-key',
            label: 'Where is a Small Key?',
            prompt: `I have 0 Small Keys in ${locName} (Room ${state.position?.roomId ?? 0}). Which Small Key chest can I reach with my current gear?`,
        });
    }
    const namedChests = uncollected.filter(
        lm =>
            effectiveLandmarkKind(lm) === 'poi' &&
            /Chest/i.test(lm.label) &&
            !/Compass|Dungeon Map/i.test(lm.label),
    );
    for (const poi of namedChests.slice(0, 2)) {
        if (list.count >= ROOM_FOR_GENERAL) break;
        list.push({
            id: `poi-${poi.id}`,
            /* "Side Chest" → "Side"; a pin named just "Chest" keeps it (CHAT-01) */
            label: shortenChipText(poi.label.replace(/\s*Chest\s*/i, ' ').trim() || poi.label, 28),
            prompt: `How do I reach ${poi.label} in ${locName} from where I am right now?`,
            landmark: poi,
        });
    }
}

/* The pack's collectible sets with pins left on this map, then the pack's own chips. */
function packChips(list: ChipList, pack: PackData, scene: Scene, diffLabel?: string): void {
    const { state, locName, uncollected } = scene;
    for (const set of pack.catalogue.collectibles) {
        if (!uncollected.some(lm => lm.label === set.noun)) continue;
        list.push({
            id: `collectible-${set.id}`,
            label: shortenChipText(`${set.title} here`, 28),
            prompt: `Where are the ${set.title} in ${locName} and can I get them right now?`,
        });
    }
    const vars = { location: locName, ...(diffLabel ? { difficulty: diffLabel } : {}) };
    for (const chip of getActiveChips(pack.catalogue, state, vars)) {
        if (!list.offersChip(chip.id, pack.catalogue, state)) continue;
        list.push({ ...chip, label: shortenChipText(chip.label, 28) });
    }
}

const isBossArena = (locationId: string, locName: string) =>
    locationId.endsWith('_boss') || locationId.endsWith('_lair') || /\bLair\b/i.test(locName);

/* Always last: the next step here (on a mapped area) and easily missed secrets. */
function generalChips(list: ChipList, { state, locName }: Scene, hasMap: boolean): void {
    if (hasMap) {
        list.push({
            id: `next-step-${state.locationId}`,
            label: `Next step in ${shortenChipText(locName, 18)}`,
            prompt: `I'm in Room ${state.position?.roomId ?? 0} of ${locName}. Based on the items I already have, where should I go next here?`,
        });
    }
    list.push({
        id: `room-overlooked-${state.locationId}`,
        label: shortenChipText(`Secrets in ${locName}`, 28),
        prompt: `Are there any hidden chests, Heart Pieces, or easily missed secrets in ${locName} I can grab with my current gear?`,
    });
}

function uncollectedPins(scene: Omit<Scene, 'uncollected'>, p: ChipParams): MapLandmark[] {
    const { state, manifest } = scene;
    const pinRules = p.pack?.catalogue.pinRules ?? [];
    return (manifest.locations[state.locationId]?.map?.layers ?? []).flatMap(l => {
        const sc = inLayer(
            {
                scope: p.spoilers,
                state,
                pinRules,
                manualDoneForGame: p.manualDoneForGame,
                pinCategories: p.pack?.catalogue.pinCategories,
            },
            l,
        );
        return (
            l.landmarks
                .filter(lm => {
                    const kind = effectiveLandmarkKind(lm);
                    return (
                        kind !== 'calibration' &&
                        kind !== 'enemy' &&
                        /* SPOILERS-44: not a pin the pack says isn't there, as the Map leaves it out */
                        !isLandmarkHidden(lm, state, pinRules, state.locationId) &&
                        inShownCategory(lm, p.categoryShown) &&
                        !getLandmarkDoneState(lm, state, p.manualDoneForGame, {
                            rules: pinRules,
                            place: state.locationId,
                        }).done &&
                        /* SPOILERS-16: only a pin the map draws by name */
                        pinSpoilerView(lm, state.locationId, sc) === 'shown'
                    );
                })
                /* SPOILERS-44: its context as the map draws it, as the prompt takes this pin whole */
                .map(lm => pinAsShown(lm, state.locationId, sc))
        );
    });
}

export function buildContextualChatPrompts(p: ChipParams): ContextualPromptChip[] {
    const { pack, manifest, state } = p;
    if (!manifest || !state) {
        return [
            {
                id: 'starter-next',
                label: 'Where should I start?',
                prompt: 'Give me a quick orientation once my game session starts.',
            },
        ];
    }
    /* named by the registry or in the core's words, as the prompt names them (CHAT-08) */
    const locName = promptAreaName(manifest, state.locationId, state.position);
    const diffLabel = findDifficultyLabel(manifest, state.difficulty);
    const catalogue = p.pack?.catalogue;
    const base = {
        state,
        manifest,
        locName,
        catalogue,
        shuffled: variantShuffling(state, catalogue) !== 'plain',
    };
    const scene: Scene = { ...base, uncollected: uncollectedPins(base, p) };
    const list = new ChipList(p.spoilers);
    /* Just asked something on Subtle/Guided: offer to escalate. */
    if (p.chatCount > 0 && p.currentTier < 3) {
        list.push({
            id: 'followup-more-specific',
            label: 'Be more specific',
            prompt: 'Give me a clearer, more specific step for what we just discussed.',
            tierOverride: nextTier(p.currentTier),
        });
    }
    if (isBossArena(state.locationId, locName)) {
        bossChips(list, scene);
        return list.chips;
    }
    objectiveChips(list, scene);
    pinChips(list, scene);
    if (pack) packChips(list, pack, scene, diffLabel);
    generalChips(list, scene, Boolean(manifest.locations[state.locationId]?.map));
    return list.chips;
}
