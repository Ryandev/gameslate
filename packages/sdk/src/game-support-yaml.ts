/*
 * Minimal strict YAML parser for `<game>/README.md` support frontmatter: nested mappings,
 * scalars (`true`/`false`/strings), inline `[a, b]` arrays, and `- key: val` object lists.
 */

export type YamlScalar = string | boolean;
export type YamlNode =
    YamlScalar | YamlScalar[] | Array<Record<string, YamlScalar>> | { [k: string]: YamlNode };

function stripComment(raw: string): string {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (ch === '#' && !inSingle && !inDouble && (i === 0 || raw[i - 1] === ' ')) {
            return raw.slice(0, i).trimEnd();
        }
    }
    return raw.trimEnd();
}

function parseScalar(raw: string): YamlScalar {
    const s = raw.trim();
    if (s === 'true') return true;
    if (s === 'false') return false;
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        return s.slice(1, -1);
    }
    return s;
}

function parseInlineArray(raw: string): YamlScalar[] {
    const inner = raw.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map(part => parseScalar(part));
}

interface Line {
    num: number;
    indent: number;
    text: string;
}

function tokenizeYaml(yamlText: string): Line[] {
    const out: Line[] = [];
    const rawLines = yamlText.split(/\r?\n/);
    rawLines.forEach((raw, idx) => {
        if (raw.includes('\t')) throw new Error(`YAML line ${idx + 1}: tabs are not allowed`);
        const cleaned = stripComment(raw);
        if (!cleaned.trim()) return;
        const indent = cleaned.length - cleaned.trimStart().length;
        out.push({ num: idx + 1, indent, text: cleaned.trim() });
    });
    return out;
}

function parseSequenceOfObjects(
    lines: readonly Line[],
    start: number,
    baseIndent: number,
): { value: Array<Record<string, YamlScalar>>; next: number } {
    const items: Array<Record<string, YamlScalar>> = [];
    let i = start;
    while (i < lines.length) {
        const line = lines[i];
        if (!line || line.indent < baseIndent || !line.text.startsWith('- ')) break;
        if (line.indent !== baseIndent)
            throw new Error(`YAML line ${line.num}: unexpected list indentation`);
        const obj: Record<string, YamlScalar> = {};
        const firstRest = line.text.slice(2).trim();
        const colon = firstRest.indexOf(':');
        if (colon <= 0) throw new Error(`YAML line ${line.num}: expected "- key: value"`);
        obj[firstRest.slice(0, colon).trim()] = parseScalar(firstRest.slice(colon + 1));
        i++;
        while (i < lines.length) {
            const sub = lines[i];
            if (!sub || sub.indent <= baseIndent) break;
            const sc = sub.text.indexOf(':');
            if (sc <= 0) throw new Error(`YAML line ${sub.num}: expected "key: value"`);
            obj[sub.text.slice(0, sc).trim()] = parseScalar(sub.text.slice(sc + 1));
            i++;
        }
        items.push(obj);
    }
    return { value: items, next: i };
}

function parseMapping(
    lines: readonly Line[],
    start: number,
    baseIndent: number,
): { value: Record<string, YamlNode>; next: number } {
    const map: Record<string, YamlNode> = {};
    let i = start;
    while (i < lines.length) {
        const line = lines[i];
        if (!line || line.indent < baseIndent) break;
        if (line.indent !== baseIndent)
            throw new Error(`YAML line ${line.num}: unexpected indentation`);
        const colon = line.text.indexOf(':');
        if (colon <= 0) throw new Error(`YAML line ${line.num}: expected "key: value"`);
        const key = line.text.slice(0, colon).trim();
        const rest = line.text.slice(colon + 1).trim();
        if (rest.startsWith('[') && rest.endsWith(']')) {
            map[key] = parseInlineArray(rest);
            i++;
        } else if (rest.length > 0) {
            map[key] = parseScalar(rest);
            i++;
        } else {
            const child = lines[i + 1];
            if (!child || child.indent <= baseIndent) {
                throw new Error(`YAML line ${line.num}: "${key}:" has no nested block`);
            }
            const parsed = child.text.startsWith('- ')
                ? parseSequenceOfObjects(lines, i + 1, child.indent)
                : parseMapping(lines, i + 1, child.indent);
            map[key] = parsed.value;
            i = parsed.next;
        }
    }
    return { value: map, next: i };
}

export function parseSupportYaml(yamlBlock: string): Record<string, YamlNode> {
    const tokens = tokenizeYaml(yamlBlock);
    const { value, next } = parseMapping(tokens, 0, 0);
    if (next < tokens.length) {
        throw new Error(`YAML line ${tokens[next]?.num ?? 0}: trailing content`);
    }
    return value;
}
