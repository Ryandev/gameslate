interface Ticket {
    number: number;
    title: string;
    body: string | null;
    url?: string;
    author?: { login?: string } | null;
    authorAssociation?: string;
    comments: {
        author?: { login?: string } | null;
        authorAssociation?: string;
        createdAt?: string;
        body?: string | null;
    }[];
}
interface GhRan {
    status: number | null;
    stdout: string;
    stderr: string;
    missing: boolean;
}

export const HEADER: string;
export const TRUST_LINE: string;
export const USAGE: string;

/** The brief's ticket text: the header, title, body and every comment. */
export function briefTextOf(ticket: Ticket): string;

/** The command: returns the exit code. Everything it touches is passed in. */
export function runAgentBrief(
    argv: string[],
    deps: {
        run: (ghArgs: string[]) => GhRan;
        writeNew: (file: string, text: string) => { kind: 'written' | 'exists' };
        print: (line: string) => void;
        printError: (line: string) => void;
    },
): number;
