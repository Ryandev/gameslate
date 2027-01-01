import type { Catalogue, CatalogueChip, CatalogueCounter } from './catalogue/catalogue.js';
import type { EvaluationContext } from './condition.js';
import { evaluate, readCounter } from './condition.js';
import { getCounterView } from './status.js';
import type { GameState } from './types.js';

/** Values a chip's label and prompt may reference: `{location}`, `{difficulty}`, `{counter:id}`. */
export interface ChipVars {
    location: string;
    difficulty?: string;
}

const PLACEHOLDER_RE = /\{(location|difficulty|counter:[A-Za-z0-9_:.-]+)\}/g;

/* a duration, time played or percent reads as its card shows it (1'23"456, 25%); a plain number stays bare, since
 * chip text spells out its own "/max" */
function counterText(
    id: string,
    state: GameState,
    counters: readonly CatalogueCounter[],
): string | undefined {
    const counter = counters.find(c => c.id === id);
    if (
        counter?.format === 'duration' ||
        counter?.format === 'playtime' ||
        counter?.format === 'percent'
    )
        return getCounterView(counter, state)?.text;
    return readCounter(state, id)?.toString();
}

function placeholderValue(
    key: string,
    vars: ChipVars,
    state: GameState,
    counters: readonly CatalogueCounter[],
): string | undefined {
    if (key.startsWith('counter:')) {
        return counterText(key.slice('counter:'.length), state, counters);
    }
    if (key === 'location') return vars.location;
    return vars.difficulty;
}

/** null when a referenced value isn't available, so the caller drops the chip instead of
 * showing "{difficulty}" or "undefined" to the player. */
export function fillChipText(
    text: string,
    vars: ChipVars,
    state: GameState,
    counters: readonly CatalogueCounter[] = [],
): string | null {
    let missing = false;
    const out = text.replace(PLACEHOLDER_RE, (_m, key: string) => {
        const value = placeholderValue(key, vars, state, counters);
        if (value === undefined) missing = true;
        return value ?? '';
    });
    return missing ? null : out;
}

export interface FilledChip {
    id: string;
    label: string;
    prompt: string;
}

/** The pack's chips whose `when` is met right now, with placeholders filled, in catalogue order. */
export function getActiveChips(
    catalogue: Catalogue,
    state: GameState,
    vars: ChipVars,
    ctx: EvaluationContext = {},
): FilledChip[] {
    return catalogue.chips.flatMap((chip: CatalogueChip) => {
        if (chip.when && evaluate(chip.when, state, ctx) !== 'met') return [];
        const label = fillChipText(chip.label, vars, state, catalogue.counters);
        const prompt = fillChipText(chip.prompt, vars, state, catalogue.counters);
        return label && prompt ? [{ id: chip.id, label, prompt }] : [];
    });
}
