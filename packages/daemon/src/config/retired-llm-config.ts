import fs from 'node:fs';
import path from 'node:path';

/*
 * Until 2026-12-12 the daemon relayed chat to Anthropic with a token in `llm.json`. Chat now runs
 * in the browser only (docs/architecture.md, decided 2026-12-12), so a file left behind would
 * silently do nothing: say once, at startup, that it's no longer read. Remove this notice when no
 * install from before 2026-12-12 is left.
 */
export const RETIRED_LLM_CONFIG = 'llm.json';

/** The startup notice for a leftover `llm.json` in the config folder, or null when none is there. */
export function retiredLlmConfigNotice(configDir: string): string | null {
    const file = path.join(configDir, RETIRED_LLM_CONFIG);
    if (!fs.existsSync(file)) return null;
    return (
        `[gameslate] ${file} is no longer used: chat goes from each phone or tablet straight to ` +
        'its AI, with the key set on that device in Settings → Chat AI. You can delete the file.'
    );
}
