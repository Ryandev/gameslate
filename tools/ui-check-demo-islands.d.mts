/* types for the tests: the implementation is ui-check-demo-islands.mjs */
export function levelDrawnInTime(
    seen: ReadonlyArray<{ built: number | null; builtOf: number | null; drawn: boolean }>,
): boolean;
