import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* GUIDES-15: a player's own guide is another site's text, name and address; none of it may reach
 * the model. The chat and prompt code never imports the guides' code, so nothing of a guide can
 * be handed to it. */
const SRC = path.resolve(__dirname, '..');
const PROMPT_SIDE = (file: string) =>
    /^(llm|prompt|system-prompt|chat-chips|reply|ai-|app-props)/.test(file) ||
    /^useChat|^useCompanion/.test(file);

const GUIDES = path.join(SRC, 'guides');

/** The module a relative import names, as a source file (`./x.js` is `./x.ts` or `./x.tsx`). */
function resolveImport(from: string, spec: string): string | null {
    const base = path.resolve(path.dirname(from), spec.replace(/\.js$/, ''));
    for (const c of [
        `${base}.ts`,
        `${base}.tsx`,
        path.join(base, 'index.ts'),
        path.join(base, 'index.tsx'),
    ])
        if (fs.existsSync(c)) return c;
    return null;
}

/** Every source file `file` imports, directly or through others (relative imports only). */
function reachableFrom(file: string): Set<string> {
    const seen = new Set<string>();
    const todo = [file];
    for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
        const text = fs.readFileSync(f, 'utf8');
        for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]*)['"]/g)) {
            const spec = m[1];
            if (spec === undefined || /\.(css|json|svg|png|webp|woff2?)$/.test(spec)) continue;
            const next = resolveImport(f, spec);
            if (next === null) throw new Error(`${f} imports ${spec}, which is no source file`);
            if (!seen.has(next)) {
                seen.add(next);
                todo.push(next);
            }
        }
    }
    return seen;
}

const sourceFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const full = path.join(dir, e.name);
        if (e.isDirectory())
            return e.name === 'guides' || e.name === 'testing' ? [] : sourceFiles(full);
        return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
    });

describe('guides stay out of the AI', () => {
    const files = sourceFiles(SRC);
    const promptSide = files.filter(f => PROMPT_SIDE(path.basename(f)));

    it('GUIDES-15: there is prompt code to check', () => {
        expect(promptSide.length).toBeGreaterThan(10);
    });

    it('GUIDES-15: no prompt, chat or AI-setting file reaches the guides’ code, through any chain of imports', () => {
        const reaching = promptSide.filter(f =>
            [...reachableFrom(f)].some(r => r.startsWith(`${GUIDES}${path.sep}`)),
        );
        expect(reaching.map(f => path.relative(SRC, f))).toEqual([]);
    });

    it('GUIDES-15: the walk sees through a chain of imports (it finds a guide file two hops away)', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-iso-'));
        fs.mkdirSync(path.join(dir, 'guides'));
        fs.writeFileSync(path.join(dir, 'guides', 'g.ts'), 'export const g = 1;\n');
        fs.writeFileSync(path.join(dir, 'mid.ts'), "export { g } from './guides/g.js';\n");
        fs.writeFileSync(path.join(dir, 'llm.ts'), "import { g } from './mid.js';\n");
        const seen = [...reachableFrom(path.join(dir, 'llm.ts'))].map(f => path.relative(dir, f));
        fs.rmSync(dir, { recursive: true, force: true });
        expect(seen.sort()).toEqual([path.join('guides', 'g.ts'), 'mid.ts']);
    });

    it('GUIDES-15: the shell reaches the guides’ code, so the walk can tell (positive control)', () => {
        const seen = [...reachableFrom(path.join(SRC, 'App.tsx'))];
        expect(seen.some(r => r.startsWith(`${GUIDES}${path.sep}`))).toBe(true);
    });

    it('GUIDES-15: the chat panel and the AI settings reach no guide code, through any chain', () => {
        const chat = files.filter(f =>
            /panels\/(ChatPanel|AiHelp|AiSection|AiUsage)\.tsx$/.test(f),
        );
        expect(chat.length).toBe(4);
        for (const f of chat)
            expect([...reachableFrom(f)].filter(r => r.startsWith(`${GUIDES}${path.sep}`))).toEqual(
                [],
            );
    });
});
