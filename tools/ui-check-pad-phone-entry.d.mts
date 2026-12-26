export const ENTRY: string;
export function bundle(): Promise<string>;
export const CONSOLE: Record<string, string>;
export function onConsole(pad: string): string;
