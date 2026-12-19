import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* GUIDES-15: a player's own guide is another site's text, name and address; none of it may reach
 * the model. The chat and prompt code never imports the guides' code, so nothing of a guide can
 * be handed to it. */
const SRC = path.resolve(__dirname, '..');
const PROMPT_SIDE = (file: string) =>
    /^(llm|prompt|system-prompt|chat-chips|reply|ai-|app-props)/.test(file) ||
    /^useChat|^useCompanion/.test(file);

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

    it('GUIDES-15: no prompt, chat or AI-setting file imports the guides’ code', () => {
        const importing = promptSide.filter(f =>
            /from ['"][./]*\/?guides\//.test(fs.readFileSync(f, 'utf8')),
        );
        expect(importing.map(f => path.relative(SRC, f))).toEqual([]);
    });

    it('GUIDES-15: only the shell imports the guides’ code, not the chat panel', () => {
        const chat = files.filter(f => /panels\/(ChatPanel|AiHelp|AiSection)\.tsx$/.test(f));
        expect(chat.length).toBe(3);
        for (const f of chat) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/guides\//);
    });
});
