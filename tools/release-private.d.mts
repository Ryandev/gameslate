export const MAX_LINE_CHARS: number;
export function visible(line: string): string;
export function privateIn(text: string, secretPatterns: readonly RegExp[]): string | undefined;
