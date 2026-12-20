import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FREE_AS_OF, FREE_OPTIONS, HELP_PAGES } from './ai-help.js';
import { AI_KINDS } from './ai-settings.js';

/* referral and tracking parameters a link must never carry (CHAT-06) */
const TRACKING =
    /[?&#](ref|ref_?id|referral|referrer|utm_[a-z]+|aff[a-z_]*|affiliate|via|partner|campaign|fbclid|gclid)=/i;

const allLinks = () => [
    ...Object.values(HELP_PAGES).flatMap(p => p.links.map(l => l.url)),
    ...FREE_OPTIONS.map(o => o.source),
];

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) return sourceFiles(p);
        return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
    });
}

describe('setup pages', () => {
    /* SETTINGS-31: a key with a spending limit, from the provider's own page, linked */
    it.each([
        ['anthropic', 'https://platform.claude.com/docs/en/manage-claude/workspaces'],
        ['openai', 'https://developers.openai.com/api/docs/guides/production-best-practices'],
        ['gemini', 'https://aistudio.google.com/docs/billing'],
        ['openrouter', 'https://openrouter.ai/docs/api/reference/limits'],
        ['litellm', 'https://docs.litellm.ai/docs/proxy/key_budgets'],
    ] as const)(
        "SETTINGS-31: %s's page recommends a spending limit, citing the provider's page",
        (kind, source) => {
            const page = HELP_PAGES[kind];
            expect(page.steps.some(step => /spend|credit limit|budget/i.test(step))).toBe(true);
            expect(page.links.map(l => l.url)).toContain(source);
        },
    );

    it('SETTINGS-19: every type of AI key has its setup page, in the app', () => {
        for (const kind of AI_KINDS) {
            expect(HELP_PAGES[kind].steps.length, kind).toBeGreaterThan(0);
        }
    });

    it.each([
        ['anthropic', 'https://platform.claude.com/keys/api-keys'],
        ['anthropic', 'https://code.claude.com/docs/en/legal-and-compliance'],
        ['openai', 'https://platform.openai.com/api-keys'],
        ['gemini', 'https://aistudio.google.com/api-keys'],
        ['openrouter', 'https://openrouter.ai/keys'],
    ] as const)('SETTINGS-19: %s links %s', (kind, url) => {
        expect(HELP_PAGES[kind].links.map(l => l.url)).toContain(url);
    });

    it.each([
        ['litellm', /max_budget/],
        ['litellm', /LITELLM_CORS_ORIGINS/],
        ['local', /OLLAMA_ORIGINS/],
        ['local', /Enable CORS/],
        ['local', /plain http/],
        ['litellm', /plain http/],
        /* since 2026-12-18 a phone's page is https (pairing.md): only the PC's own page reaches it */
        ['local', /from GameSlate in the PC's own browser/],
        ['openai-compatible', /On a phone or tablet GameSlate is a secure \(https\) page/],
    ] as const)('SETTINGS-19: %s explains %s', (kind, words) => {
        expect(HELP_PAGES[kind].steps.join(' ')).toMatch(words);
    });
});

describe("what's free", () => {
    it("CHAT-07: one dated list, each with its source on the provider's own site", () => {
        expect(FREE_AS_OF).toBe('December 2026');
        const hosts = FREE_OPTIONS.map(o => new URL(o.source).hostname);
        expect(hosts).toEqual(['aistudio.google.com', 'openrouter.ai', 'docs.ollama.com']);
    });

    it('CHAT-07: the paid-only APIs are never listed as free', () => {
        expect(FREE_OPTIONS.map(o => o.kind)).toEqual(['gemini', 'openrouter', 'local']);
    });

    it('CHAT-07: no other source file writes a free claim of its own', () => {
        /* all of src/, not only ai/: the web app's code is every folder beside this one */
        const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
        const offenders = sourceFiles(dir).filter(
            f =>
                !f.endsWith('ai-help.ts') &&
                /free tier|:free\b|requests a (minute|day)/i.test(readFileSync(f, 'utf8')),
        );
        expect(offenders).toEqual([]);
    });
});

describe('provider links', () => {
    it('CHAT-06: carry no referral or tracking parameters', () => {
        for (const url of allLinks()) expect(url, url).not.toMatch(TRACKING);
    });

    it('CHAT-06: nor does any link written anywhere in the web app', () => {
        /* all of src/, not only ai/: the web app's code is every folder beside this one */
        const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
        const urls = sourceFiles(dir).flatMap(
            f => readFileSync(f, 'utf8').match(/https?:\/\/[^\s'"`)<>]+/g) ?? [],
        );
        expect(urls.length).toBeGreaterThan(10);
        expect(urls.filter(u => TRACKING.test(u))).toEqual([]);
    });

    it('CHAT-06: the check catches the usual referral shapes', () => {
        for (const bad of [
            'https://x.ai/?ref=gs',
            'https://x.ai/a?utm_source=gs',
            'https://x.ai/?aff=1',
            'https://x.ai/?via=gs',
        ])
            expect(bad).toMatch(TRACKING);
    });
});
