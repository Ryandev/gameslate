import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * SETTINGS-53 (#32's security review, item 7): a plugin's credits never go into the AI prompt.
 * Every module the chat's request is built from (completion.ts, which builds the system prompt
 * and sends the turn, and all it imports in the app) is read for the plugin list's names: none
 * may reach the plugins, so no credit, author or plugin text can be put into a prompt.
 */

const SRC = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = ['completion.ts', 'system-prompt.ts'];
/* the plugin list (`/api/plugins`) and what carries a plugin's credits */
const PLUGIN_NAMES =
    /\b(?:PluginView|PluginCredits?|PluginCreditSchema|PluginsResponse|usePlugins|creditHost|hasCredits)\b|\/api\/plugins|\.credits\b|\.author\b/;

/** The app's own modules `text` imports (relative imports, resolved to their .ts or .tsx). */
function localImports(file: string, text = fs.readFileSync(file, 'utf8')): string[] {
    /* `from '…'`, a side-effect `import '…'` and a dynamic `import('…')` */
    const specs = [...text.matchAll(/(?:from\s+|import\s*\(?\s*)'(\.[^']+)'/g)].map(
        m => m[1] ?? '',
    );
    return specs.map(spec => {
        const base = path.resolve(path.dirname(file), spec.replace(/\.js$/, ''));
        const found = ['.ts', '.tsx'].map(ext => base + ext).find(f => fs.existsSync(f));
        if (!found) throw new Error(`${file} imports ${spec}, which isn't a .ts or .tsx file`);
        return found;
    });
}

function promptModules(): string[] {
    const seen = new Set<string>();
    const todo = ROOTS.map(r => path.join(SRC, r));
    for (let file = todo.pop(); file !== undefined; file = todo.pop()) {
        if (seen.has(file)) continue;
        seen.add(file);
        todo.push(...localImports(file));
    }
    return [...seen];
}

describe('the AI prompt', () => {
    it('SETTINGS-53: is built from modules that never reach the plugin list or its credits', () => {
        const modules = promptModules();
        /* the walk found the prompt's own modules, so an empty pass can't hide a broken walk */
        expect(modules.map(f => path.relative(SRC, f))).toEqual(
            expect.arrayContaining(['completion.ts', 'system-prompt.ts', 'llm-stream.ts']),
        );
        const reaching = modules
            .filter(f => PLUGIN_NAMES.test(fs.readFileSync(f, 'utf8')))
            .map(f => path.relative(SRC, f));
        expect(reaching).toEqual([]);
    });

    it('SETTINGS-53: the walk follows side-effect and dynamic imports', () => {
        const from = path.join(SRC, 'completion.ts');
        const text =
            "import './llm.js';\nconst m = await import('./system-prompt.js');\nimport { x } from './prompt-data.js';";
        expect(localImports(from, text).map(f => path.relative(SRC, f))).toEqual([
            'llm.ts',
            'system-prompt.ts',
            'prompt-data.ts',
        ]);
    });

    it('SETTINGS-53: the check finds a module that reads the credits', () => {
        expect(PLUGIN_NAMES.test('const lines = plugins.flatMap(p => p.credits);')).toBe(true);
        expect(PLUGIN_NAMES.test("import type { PluginView } from '@gameslate/sdk';")).toBe(true);
        expect(PLUGIN_NAMES.test('`${credits(d.usage)} credits used`')).toBe(false);
    });
});
