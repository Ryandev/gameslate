/*
 * The sdk's change files (docs/specs/sdk-changes.md): `packages/sdk/changes/<ticket>.md`, each one
 * release-note bullet with its version left as **NEXT**. Pure checks, plus one that reads the folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ID_PREFIX } from './spec-trace.mjs';

const NAME = /^[A-Za-z0-9][A-Za-z0-9-]*\.md$/;
const FIRST = /^- \*\*NEXT\*\* \(([^()\n]+)\): \S/;
const TICKET = new RegExp(`${ID_PREFIX}-\\d+|#\\d+`);

/** What is wrong with one change file, as sentences; empty when it is a good one. */
export function changeProblems(name, text) {
    const problems = [];
    if (!NAME.test(name))
        problems.push('the name is not <ticket-or-topic>.md (letters, digits, dashes)');
    const lines = text.split('\n');
    if (lines.pop() !== '') problems.push('it does not end with a newline');
    const first = FIRST.exec(lines[0] ?? '');
    if (!first) problems.push('the first line is not `- **NEXT** (<ids>): <text>`');
    else if (!TICKET.test(first[1] ?? ''))
        problems.push('the brackets name no ticket id or #number');
    for (const line of lines.slice(1)) {
        if (!/^ {2}\S/.test(line)) {
            problems.push(
                line === ''
                    ? 'it has a blank line (one bullet only)'
                    : `a line is not indented two spaces: "${line}"`,
            );
        }
    }
    return problems;
}

/** The problems of every change file in `dir` as `name: problem`; a missing folder has none. */
export function changeFolderProblems(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir)
        .filter(name => name !== '.gitkeep')
        .sort()
        .flatMap(name =>
            changeProblems(name, fs.readFileSync(path.join(dir, name), 'utf8')).map(
                p => `${name}: ${p}`,
            ),
        );
}
