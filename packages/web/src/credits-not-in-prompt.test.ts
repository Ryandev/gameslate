import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { localImports, reachedModules } from './testing/import-walk.js';

/*
 * SETTINGS-53 (#32's security review, item 7): a plugin's credits never go into the AI prompt.
 * Every module the chat's request is built from (completion.ts, which builds the system prompt
 * and sends the turn, and all it imports in the app) is read for the plugin list's names: none
 * may reach the plugins, so no credit, author or plugin text can be put into a prompt.
 */

const SRC = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = ['chat/completion.ts', 'prompt/system-prompt.ts'];
/* the plugin list (`/api/plugins`) and what carries a plugin's credits */
const PLUGIN_NAMES =
    /\b(?:PluginView|PluginCredits?|PluginCreditSchema|PluginsResponse|usePlugins|creditHost|hasCredits)\b|\/api\/plugins|\.credits\b|\.author\b/;

function promptModules(): string[] {
    return reachedModules(ROOTS.map(r => path.join(SRC, r)));
}

describe('the AI prompt', () => {
    it('SETTINGS-53: is built from modules that never reach the plugin list or its credits', () => {
        const modules = promptModules();
        /* the walk found the prompt's own modules, so an empty pass can't hide a broken walk */
        expect(modules.map(f => path.relative(SRC, f))).toEqual(
            expect.arrayContaining([
                'chat/completion.ts',
                'prompt/system-prompt.ts',
                'ai/llm-stream.ts',
            ]),
        );
        const reaching = modules
            .filter(f => PLUGIN_NAMES.test(fs.readFileSync(f, 'utf8')))
            .map(f => path.relative(SRC, f));
        expect(reaching).toEqual([]);
    });

    it('SETTINGS-53: the walk follows side-effect and dynamic imports', () => {
        const from = path.join(SRC, 'chat/completion.ts');
        const text =
            "import '../ai/llm.js';\nconst m = await import('../prompt/system-prompt.js');\nimport { x } from '../prompt/prompt-data.js';";
        expect(localImports(from, text).map(f => path.relative(SRC, f))).toEqual([
            'ai/llm.ts',
            'prompt/system-prompt.ts',
            'prompt/prompt-data.ts',
        ]);
    });

    it('SETTINGS-53: the check finds a module that reads the credits', () => {
        expect(PLUGIN_NAMES.test('const lines = plugins.flatMap(p => p.credits);')).toBe(true);
        expect(PLUGIN_NAMES.test("import type { PluginView } from '@mabelguide/sdk';")).toBe(true);
        expect(PLUGIN_NAMES.test('`${credits(d.usage)} credits used`')).toBe(false);
    });
});
