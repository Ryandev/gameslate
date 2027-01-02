import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/* code and configuration; Markdown, the specs and the captured older installs' files tell history.
 * A file with no extension (a hook, a script run by name) is code too. */
const CODE = /\.(ts|tsx|mjs|mts|js|json|ya?ml|sh|iss|cmd|ps1)$/;

/** The tracked and new files of a repo that exist now (testing.md "Policy scans"). */
export function repoFiles(root: string): string[] {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
        cwd: root,
        encoding: 'utf8',
    })
        .split('\n')
        .filter(file => file !== '' && fs.existsSync(path.join(root, file)));
}

/** Those of them a policy scan reads: code and configuration, with no extension or a known one. */
export function codeFiles(root: string, skip: (file: string) => boolean): string[] {
    return repoFiles(root).filter(
        file => (CODE.test(file) || path.extname(file) === '') && !skip(file),
    );
}
