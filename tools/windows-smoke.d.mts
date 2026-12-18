export function smokeTest(
    dir: string,
    options?: { start?: readonly [string, ...string[]]; port?: number; budgetMs?: number },
): Promise<{ port: number }>;
export function exeDescription(exe: string): string;
export function processExe(pid: number): { image: string; description: string };
export function checkOwnExe(pid: number, exe: string): void;
