/*
 * Prose overlap: the runs of words our guide text shares with the walkthroughs it was checked
 * against (.claude/rules/data-licensing.md: reword any run of 6 or more shared words before a
 * commit). `gameslate-plugin overlap` runs it over a plugin's files and its private/ sources.
 */

/** The default run length the licensing rule names. */
export const OVERLAP_MIN_WORDS = 6;

export interface SharedRun {
    /** 1-based line in the checked text where the run starts */
    line: number;
    /** the shared words, lowercased, as the checked text has them */
    words: string;
    /** the sources (by name) that contain the run */
    sources: string[];
}

interface Token {
    word: string;
    line: number;
}

/* words only: case, punctuation and markup (wiki, HTML, code quotes) don't make text original */
function tokenize(text: string): Token[] {
    const tokens: Token[] = [];
    text.split('\n').forEach((lineText, i) => {
        for (const m of lineText.toLowerCase().matchAll(/[a-z0-9]+(?:'[a-z]+)?/g)) {
            tokens.push({ word: m[0], line: i + 1 });
        }
    });
    return tokens;
}

function shingles(words: readonly string[], n: number): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(' '));
    return out;
}

/**
 * Every maximal run of at least `minWords` words that `text` shares with any source. A run
 * covered by several sources is reported once, naming them all.
 */
export function findSharedRuns(
    text: string,
    sources: ReadonlyMap<string, string>,
    minWords = OVERLAP_MIN_WORDS,
): SharedRun[] {
    const tokens = tokenize(text);
    const words = tokens.map(t => t.word);
    const sourceShingles = [...sources].map(
        ([name, body]) =>
            [
                name,
                shingles(
                    tokenize(body).map(t => t.word),
                    minWords,
                ),
            ] as const,
    );
    const runs: SharedRun[] = [];
    let i = 0;
    while (i + minWords <= words.length) {
        const key = words.slice(i, i + minWords).join(' ');
        const hits = sourceShingles.filter(([, set]) => set.has(key)).map(([name]) => name);
        if (hits.length === 0) {
            i++;
            continue;
        }
        /* extend while the next window is still shared with some source */
        let end = i + minWords;
        while (
            end < words.length &&
            sourceShingles.some(([, set]) =>
                set.has(words.slice(end - minWords + 1, end + 1).join(' ')),
            )
        ) {
            end++;
        }
        runs.push({
            line: tokens[i]?.line ?? 0,
            words: words.slice(i, end).join(' '),
            sources: hits,
        });
        i = end;
    }
    return runs;
}

/** The fewest independent sites a guide's sources may come from (`guide-writer`). */
export const MIN_SOURCE_SITES = 3;

/**
 * The site a source file came from: its first folder under `sources/` (`zeldadungeon/ch1.txt`),
 * else its name up to the first `-` (`fandom-bomb.txt`). One wiki's hundred pages are one site:
 * a guide written from them repeats one site's errors with nothing to check them against.
 */
export function sourceSite(name: string): string {
    const parts = name.split(/[\\/]/);
    const first = parts[0] ?? '';
    if (parts.length > 1) return first;
    const dash = first.indexOf('-');
    return (dash > 0 ? first.slice(0, dash) : first.replace(/\.[^.]*$/, '')).toLowerCase();
}

/** The distinct sites among source names, sorted. */
export function sourceSites(names: Iterable<string>): string[] {
    return [...new Set([...names].map(sourceSite))].sort();
}
