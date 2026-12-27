/*
 * An objective's number, for the gold square its pin and its Missions row share (MAP-512). The
 * number is the one its label already gives, never its place in the list, which counts rows the
 * pack doesn't number. Two exact forms only: "2. Locate the hangar" and "Secret 3 of 4". Any other
 * number in a label ("Collect 2 of 5 hearts", "1.5 km") is not the objective's own.
 */

export interface ObjectiveNumber {
    number: string;
    /** what is said beside the square, on the Map's tag and the Missions row: never the number again */
    words: string;
}

/* two digits at most: what the square holds */
const LEADING = /^([1-9]\d?)\. (\S.*)$/;
const ONE_OF_TOTAL = /^(\p{L}+) ([1-9]\d?) of ([1-9]\d?)$/u;

export function findObjectiveNumber(label: string): ObjectiveNumber | undefined {
    const [, lead, words] = LEADING.exec(label) ?? [];
    if (lead && words) return { number: lead, words };
    const [, thing, number, total] = ONE_OF_TOTAL.exec(label) ?? [];
    if (!thing || !number || Number(number) > Number(total)) return undefined;
    return { number, words: thing };
}
