/* The size digit of a `0x<address>:<1|2|4>` spec, the one its pattern already checked. Anything
 * but 1 or 2 is 4, so a pattern that lets another digit in is the pattern's to refuse. */
export function accessSizeOf(digit: string): 1 | 2 | 4 {
    switch (digit) {
        case '1':
            return 1;
        case '2':
            return 2;
        default:
            return 4;
    }
}
