export function outGitProblem(input: {
    out: string;
    files: readonly string[];
    run: (args: string[], cwd: string) => { status: number | null; stdout: string };
    exists: (folder: string) => boolean;
}): string | undefined;
