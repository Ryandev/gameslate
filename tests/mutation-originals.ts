import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where Stryker's copy of the repo (`<repo>/.stryker-tmp/sandbox-…`) has a package's source file
 * rewritten, the original in the repo; else the file as asked for. Some tests read a source as text
 * ("the entry file starts the thread"), and must read what we wrote (MUTATION-11).
 */
export function originalOf<T>(file: T, cwd: string): T | string {
    const asked = file instanceof URL && file.protocol === 'file:' ? fileURLToPath(file) : file;
    if (typeof asked !== 'string') return file;
    if (path.basename(path.dirname(cwd)) !== '.stryker-tmp') return file;
    const inRepo = path.relative(cwd, path.resolve(cwd, asked)).split(path.sep).join('/');
    if (!/^packages\/[^/]+\/src\/.*\.tsx?$/.test(inRepo)) return file;
    return path.resolve(cwd, '../..', inRepo);
}
