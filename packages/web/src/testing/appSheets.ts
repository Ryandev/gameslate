import { readFileSync } from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(import.meta.dirname, '..');

/** The stylesheets a source file imports, in its order, as paths from `packages/web/src`. */
export function sheetsImportedBy(file: string): string[] {
    const code = readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...code.matchAll(/\bimport\s*\(?\s*(?:[\w{}*,\s]+from\s*)?['"]([^'"]+\.css)['"]/g)].map(
        m => path.posix.join(path.posix.dirname(file), m[1] ?? ''),
    );
}

/** The app's own sheets, in the order a browser gets them (`app-styles.ts`). */
export const appSheets = (): string[] => sheetsImportedBy('app-styles.ts');

export const readSheet = (sheet: string): string => readFileSync(path.join(SRC, sheet), 'utf8');
