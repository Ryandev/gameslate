import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WHAT_IS_SENT } from '../packages/web/src/ai/what-is-sent.js';

const ROOT = path.resolve(import.meta.dirname, '..');
/* the same words, however a file breaks its lines or writes an apostrophe */
const plain = (text: string) => text.replace(/’/g, "'").replace(/\s+/g, ' ');

describe('what a question sends', () => {
    it.each(['docs/how-ai-is-used.md', 'PRINCIPLES.md', 'docs/safety.md', 'docs/specs/chat.md'])(
        'CHAT-28: %s says it in the words Settings does',
        file => {
            expect(plain(readFileSync(path.join(ROOT, file), 'utf8'))).toContain(
                plain(WHAT_IS_SENT),
            );
        },
    );

    /* a second, shorter list goes stale unseen: the README's once left out two things */
    it.each(['docs/how-ai-is-used.md', 'PRINCIPLES.md', 'docs/safety.md'])(
        'CHAT-28: %s lists it once',
        file => {
            const text = plain(readFileSync(path.join(ROOT, file), 'utf8'));
            for (const part of ['where you are', "the map's pins", 'the last messages of'])
                expect(text.split(part).length - 1, part).toBe(1);
        },
    );

    it('CHAT-28: names what LIVE_STATE and the notes send', () => {
        for (const part of ['your progress', 'who is nearby', 'your notes from every area'])
            expect(WHAT_IS_SENT).toContain(part);
    });
});
