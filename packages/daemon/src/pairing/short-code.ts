/*
 * The typed half of an Add a device code (docs/specs/only-paired.md, PAIRING-75): eight digits,
 * shown "1234 5678". Eight digits are not a secret on their own: what holds them is the cap on
 * wrong tries and the code's short life (PAIRING-77), not that the PC stores them hashed.
 */

const SHORT_CODE_DIGITS = 8;
const SHORT_CODE_RANGE = 10 ** SHORT_CODE_DIGITS;
const UINT32_RANGE = 2 ** 32;
/* the largest multiple of the range below 2^32: a draw at or past it is made again, so no
 * digit string is likelier than another */
const UNBIASED_LIMIT = Math.floor(UINT32_RANGE / SHORT_CODE_RANGE) * SHORT_CODE_RANGE;
/* a typed code: the digits, with or without one space after the fourth */
const TYPED_PATTERN = /^(\d{4}) ?(\d{4})$/;

/** Eight random digits from four random bytes at a time, as a string so leading zeros stay. */
export function makeShortDigits(random: (size: number) => Buffer): string {
    let draw = random(4).readUInt32BE(0);
    while (draw >= UNBIASED_LIMIT) draw = random(4).readUInt32BE(0);
    return String(draw % SHORT_CODE_RANGE).padStart(SHORT_CODE_DIGITS, '0');
}

/** The digits as the PC's screen shows them: "1234 5678". */
export const showShortCode = (digits: string): string => `${digits.slice(0, 4)} ${digits.slice(4)}`;

/** The eight digits of a typed code, or null when `text` is not one (a link's code, anything
 * else): the route tells the two apart by shape. */
export function typedDigits(text: string): string | null {
    const match = TYPED_PATTERN.exec(text);
    return match === null ? null : `${match[1]}${match[2]}`;
}
