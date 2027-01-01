import { z } from 'zod';
import { parseSupportYaml } from './yaml.js';
import { supportShape } from './support-shape-schema.js';
import { guard } from '../guard.js';
import { checkSupportBody } from './game-support.js';

/* the README YAML's shape: each feature a plain true or false (support.json says it in three words) */
export const GameSupportSchema = supportShape(z.boolean());
export type GameSupport = z.infer<typeof GameSupportSchema>;

/** Parses a per-game `<game>/README.md` into its validated `GameSupport` spec and checks required headings. */
export function parseGameSupportReadme(markdown: string): {
    support: GameSupport;
    body: string;
    problems: string[];
} {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown);
    guard(match, 'missing YAML frontmatter ("--- ... ---") at start of README.md');
    const [, yamlBlock = '', body = ''] = match;
    const value = parseSupportYaml(yamlBlock);
    const parsed = GameSupportSchema.safeParse(value);
    if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`invalid support frontmatter: ${issues}`);
    }
    return { support: parsed.data, body, problems: checkSupportBody(body) };
}
