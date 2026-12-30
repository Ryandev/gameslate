import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { holdsKey, settingsForKind, withApiKey } from './ai-settings.js';
import { hideKeyShapes, holdsKeyShape } from './key-shapes.js';

/* put together here, so no scan of the repo's files takes one for a real key */
const run = (n: number) => 'aB3'.repeat(20).slice(0, n);
const SHAPES: Record<string, string> = {
    Anthropic: `sk-ant-${run(24)}`,
    OpenRouter: `sk-or-v1-${run(40)}`,
    'OpenAI project': `sk-proj-${run(48)}`,
    OpenAI: `sk-${run(48)}`,
    'Google, standard': `AIza${run(35)}`,
    'Google, since May 2026': `AQ.${run(40)}`,
    GitHub: `ghp_${run(36)}`,
    'GitHub, fine-grained': `github_pat_${run(44)}`,
    npm: `npm_${run(36)}`,
    'a private key': `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----\n${run(20)}`,
    'a PGP private key': `-----BEGIN ${'PGP'} PRIVATE KEY BLOCK-----\n\n${run(20)}`,
    xAI: `xai-${run(48)}`,
    Groq: `gsk_${run(48)}`,
    'Hugging Face': `hf_${run(34)}`,
    'a bearer token': `Bearer ${run(24)}`,
    'a bearer token in small letters': `bearer ${run(24)}`,
    'a bearer token in capitals': `BEARER ${run(24)}`,
};

describe('what looks like a key (CHAT-30)', () => {
    it.each(Object.entries(SHAPES))('CHAT-30: %s, alone and inside other words', (_name, key) => {
        for (const text of [key, `my key is ${key}, keep it`, `my_${key}`]) {
            expect(holdsKeyShape(text)).toBe(true);
            expect(hideKeyShapes(text)).not.toContain(key);
            /* nor what follows its first words */
            expect(hideKeyShapes(text)).not.toContain(run(20));
        }
    });

    it('CHAT-30: every shape the repo’s own secret scan knows', () => {
        const ere = readFileSync(path.resolve('tools/secret-patterns.ere'), 'utf8');
        const patterns = ere.split('\n').filter(Boolean);
        expect(patterns.length).toBeGreaterThan(0);
        const samples = Object.values(SHAPES);
        for (const pattern of patterns) {
            const hit = samples.filter(s => new RegExp(pattern).test(s));
            expect(hit, `a sample for ${pattern}`).not.toEqual([]);
            expect(hit.every(holdsKeyShape)).toBe(true);
        }
    });

    it.each([
        'Bearer of the Curse',
        'the risk-taker’s ring',
        'AQ. ask the owl',
        'npm_x',
        'bearer of bad news',
        'half_finished',
        '',
    ])('CHAT-30: "%s" is words', text => expect(holdsKeyShape(text)).toBe(false));

    it('CHAT-30: this device’s own key, whatever its shape', () => {
        const ai = withApiKey(settingsForKind('openrouter', 'pc.local'), 'plain-words-9');
        expect(holdsKey(ai, 'note: plain-words-9')).toBe(true);
        expect(holdsKey(ai, 'note: other words')).toBe(false);
        /* a local server's stand-in key is in every other word */
        expect(holdsKey(withApiKey(ai, 'x'), 'the exit')).toBe(false);
    });
});
