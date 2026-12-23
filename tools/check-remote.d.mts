interface Ran {
    status: number;
    stdout: string;
    why: string;
}
interface CheckResult {
    passed: boolean;
    reason?: string;
}
export function checkHead(deps: {
    git: (args: string[]) => Ran;
    remote: (tree: { paths: string[]; head: string; tree: string }) => CheckResult;
    local: (tree: { paths: string[] }) => CheckResult;
    log: (line: string) => void;
}): CheckResult;
