export function reviewsOf(bodies: readonly string[]): { rounds: number; last: string | null };
export function ownChanges(
    git: (...args: string[]) => string,
    main: string,
    head: string,
): Map<string, string>;
export function changedSince(
    git: (...args: string[]) => string,
    main: string,
    reviewed: string,
    head: string,
): string[];
