export const SUPPORT_FILE: string;
export function supportOf(
    markdown: string,
    parseYaml: (block: string) => Record<string, unknown>,
    where: string,
): {
    gameId: string;
    title: string;
    builds: { id: string; label: string; verification: string }[];
} | null;
