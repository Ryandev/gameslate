export function problemWithList(list: unknown): string | undefined;
export function problemWithPrograms(list: unknown): string | undefined;
export function checkedList<T>(list: T, tag: string): T;
export function windowsBuildsOf(list: unknown, tag: string): string[];
export function problemWithPlugins(file: unknown): string | undefined;
export function manifestBuildsOf(
    file: unknown,
    tag: string,
): { id: string; name: string; kind?: string }[];
