import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** The `### N. Title` sections of PRINCIPLES.md, each with its text. */
function principlesIn(markdown: string): { n: number; text: string }[] {
    return markdown
        .split(/^### /m)
        .slice(1)
        .map(section => ({ n: Number(/^(\d+)\./.exec(section)?.[1]), text: section }));
}

/** The targets of a Markdown file's links, in order. */
const linksIn = (markdown: string): string[] =>
    [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map(m => m[1] ?? '');

const repoLinks = (markdown: string): string[] =>
    linksIn(markdown)
        .filter(target => !/^[a-z]+:/i.test(target))
        .map(target => target.split('#')[0] ?? '');

describe('PRINCIPLES.md', () => {
    const page = read('PRINCIPLES.md');

    it('PRINCIPLES-01: has thirteen principles, each with a link to what holds it', () => {
        const principles = principlesIn(page);
        expect(principles.map(p => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
        for (const p of principles)
            expect(linksIn(p.text).length, `principle ${p.n}`).toBeGreaterThan(0);
    });

    it('PRINCIPLES-01: every link to a file in the repository points at a file that exists', () => {
        const missing = repoLinks(page).filter(file => !fs.existsSync(path.join(ROOT, file)));
        expect(missing).toEqual([]);
    });

    it('PRINCIPLES-01: names no spec id that does not exist', () => {
        const specs = fs
            .readdirSync(path.join(ROOT, 'docs/specs'))
            .filter(f => f.endsWith('.md'))
            .map(f => read(`docs/specs/${f}`))
            .join('\n');
        const named = new Set([...page.matchAll(/\b([A-Z]+-\d+)\b/g)].map(m => m[1] ?? ''));
        const unknown = [...named].filter(id => !new RegExp(`[*_]${id}\\b`).test(specs));
        expect(unknown).toEqual([]);
    });
});

describe('the rule agents work to', () => {
    it('PRINCIPLES-02: CLAUDE.md names PRINCIPLES.md in its key rules', () => {
        const claude = read('CLAUDE.md');
        const keyRules = claude.slice(
            claude.indexOf('## Key rules'),
            claude.indexOf('## The gaming PC'),
        );
        expect(keyRules).toContain('`PRINCIPLES.md`');
    });

    it('PRINCIPLES-02: the rule always applies and says what is refused', () => {
        const rule = read('.claude/rules/principles.md');
        const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(rule)?.[1] ?? '';
        expect(frontmatter).toMatch(/^description: .+/m);
        expect(frontmatter).not.toMatch(/^paths:/m);
        expect(rule).toMatch(/refused and raised with the maintainer/);
        expect(rule).toMatch(/memory, files or saves/);
    });

    it('PRINCIPLES-02: the plugin template carries the same rule', () => {
        const template = read('packages/sdk/template/claude/rules/principles.md');
        expect(template).toMatch(/refused and raised with the maintainer/);
        expect(template).toMatch(/memory, files or saves/);
    });

    it.each(['review-security', 'review-ui'])(
        'PRINCIPLES-04: %s checks against the principles',
        lens => {
            expect(read(`.claude/agents/${lens}.md`)).toContain('PRINCIPLES.md');
        },
    );
});
