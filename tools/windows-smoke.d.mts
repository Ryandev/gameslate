export function smokeTest(
    dir: string,
    options?: { node?: string; port?: number; budgetMs?: number },
): Promise<{ port: number }>;
