/*
 * The top of an agent's brief for a machine that has no `gh`: the ticket's title, body and every
 * comment (docs/specs/agent-brief.md). `briefTextOf` is pure; `runAgentBrief` takes what touches
 * the world (`gh`, the file, the output) as arguments, so tests run with no network.
 *   node tools/agent-brief.mjs <ticket-number> [--out <file>]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const HEADER = 'The ticket (this machine has no gh: this is it):';
export const USAGE = 'usage: node tools/agent-brief.mjs <ticket-number> [--out <file>]';
const NO_TEXT = '(no text)';
const GH_FIELDS = 'number,title,body,comments';

const textOrNone = text => (typeof text === 'string' && text.trim() !== '' ? text : NO_TEXT);

function commentText(comment) {
    const author = comment.author?.login ?? 'unknown author';
    return `--- ${author}, ${comment.createdAt ?? 'unknown date'}\n${textOrNone(comment.body)}`;
}

/** The brief's ticket text: header, title, body, then every comment in the order given. */
export function briefTextOf({ number, title, body, comments }) {
    const commentBlocks = comments.length === 0 ? ['(no comments)'] : comments.map(commentText);
    return `${[HEADER, `#${number}: ${title}`, textOrNone(body), ...commentBlocks].join('\n\n')}\n`;
}

/* `gh`'s answer as a ticket, or the reason it isn't one: the shape is checked once, here. */
function parseTicket(stdout, asked) {
    let data;
    try {
        data = JSON.parse(stdout);
    } catch (error) {
        return { kind: 'invalid', why: `gh's answer is not JSON (${error.message})` };
    }
    const isTicket =
        data !== null &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        Number.isInteger(data.number) &&
        typeof data.title === 'string' &&
        data.title.trim() !== '' &&
        Array.isArray(data.comments) &&
        data.comments.every(comment => comment !== null && typeof comment === 'object');
    if (!isTicket)
        return { kind: 'invalid', why: "gh's answer has no number, title and comments list" };
    if (data.number !== asked)
        return { kind: 'invalid', why: `gh answered ticket #${data.number}, not #${asked}` };
    return { kind: 'ticket', ticket: data };
}

/* argv as a ticket number and an optional file, or the usage line's reason. */
function parseArgs(argv) {
    let number;
    let out;
    for (let index = 0; index < argv.length; index += 1) {
        const word = argv[index];
        if (word === '--out') {
            index += 1;
            out = argv[index];
            if (out === undefined || out === '') return { kind: 'usage' };
        } else if (/^[1-9]\d*$/.test(word) && number === undefined) {
            number = Number(word);
        } else {
            return { kind: 'usage' };
        }
    }
    return number === undefined ? { kind: 'usage' } : { kind: 'args', number, out };
}

/**
 * The command. Returns the exit code; prints only through `print` and `printError`, and writes only
 * through `writeNew`, and only once the ticket has been read and checked.
 */
export function runAgentBrief(argv, { run, writeNew, print, printError }) {
    const args = parseArgs(argv);
    if (args.kind === 'usage') {
        printError(USAGE);
        return 2;
    }
    const ran = run(['issue', 'view', String(args.number), '--json', GH_FIELDS]);
    if (ran.missing) {
        printError(
            `gh is not installed on this machine: the ticket #${args.number} was not read. Run this where gh is.`,
        );
        return 1;
    }
    if (ran.status !== 0) {
        printError(
            `GitHub did not answer for #${args.number} (gh exited ${ran.status}): ${ran.stderr.trim()}`,
        );
        return 1;
    }
    const parsed = parseTicket(ran.stdout, args.number);
    if (parsed.kind === 'invalid') {
        printError(`What gh printed for #${args.number} isn't a ticket: ${parsed.why}`);
        return 1;
    }
    const text = briefTextOf(parsed.ticket);
    if (args.out === undefined) {
        print(text.trimEnd());
        return 0;
    }
    if (writeNew(args.out, text).kind === 'exists') {
        printError(`${args.out} already exists: name a new file`);
        return 1;
    }
    print(args.out);
    return 0;
}

function ghRun(ghArgs) {
    const ran = spawnSync('gh', ghArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const missing = ran.error?.code === 'ENOENT';
    return {
        status: ran.status,
        stdout: ran.stdout ?? '',
        stderr: ran.stderr ?? ran.error?.message ?? '',
        missing,
    };
}

function writeNewFile(file, text) {
    try {
        fs.writeFileSync(file, text, { flag: 'wx' });
    } catch (error) {
        if (error.code === 'EEXIST') return { kind: 'exists' };
        throw error;
    }
    return { kind: 'written' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    process.exitCode = runAgentBrief(process.argv.slice(2), {
        run: ghRun,
        writeNew: writeNewFile,
        print: line => console.log(line),
        printError: line => console.error(line),
    });
}
