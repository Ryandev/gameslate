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

/* OCR splits a word at a line end with a not-sign, a soft hyphen or a hyphen ("con¬⏎trols"). A hyphen counts
 * only before a lowercase letter, so a list dash or a capital stays apart. A not-sign always
 * joins. A hyphen is ambiguous: "con-⏎trols" is one word, "well-⏎known" is a compound that
 * keeps its hyphen. So a hyphen reads two ways, 'join' and 'keep', and a run found in either
 * counts (the check errs towards reporting). A word split over several lines rejoins whole.
 * The tail of the word moves up and the newlines follow it, so the line count stays. */
type Reading = 'join' | 'keep';

const SPLIT_WORD = /[A-Za-z]+(?:[¬\u00AD][ \t]*\r?\n[ \t]*[A-Za-z]+|-[ \t]*\r?\n[ \t]*[a-z]+)+/g;

function rejoinSplitWords(text: string, reading: Reading = 'join'): string {
    return text.replace(SPLIT_WORD, chain => {
        let breaks = 0;
        const word = chain.replace(/([¬\u00AD-])[ \t]*\r?\n[ \t]*/g, (_, sign: string) => {
            breaks++;
            return sign === '-' && reading === 'keep' ? '-' : '';
        });
        return word + '\n'.repeat(breaks);
    });
}

/* the readings of a text that differ: just 'join' when no hyphen is split at a line end */
function readings(text: string): Reading[] {
    return rejoinSplitWords(text, 'join') === rejoinSplitWords(text, 'keep')
        ? ['join']
        : ['join', 'keep'];
}

/* words only: case, punctuation and markup (wiki, HTML, code quotes) don't make text original */
function tokenize(text: string, reading: Reading = 'join'): Token[] {
    const tokens: Token[] = [];
    rejoinSplitWords(text, reading)
        .split('\n')
        .forEach((lineText, i) => {
            for (const m of lineText.toLowerCase().matchAll(/[a-z0-9]+(?:'[a-z]+)?/g)) {
                tokens.push({ word: m[0], line: i + 1 });
            }
        });
    return tokens;
}

/* A word no source has: a run can't cross it. */
const BREAK = '\u0000';

/* A string literal in code: single, double or back quotes, escapes kept for unescaping. */
const STRING_LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

/* In code only the strings are prose, each its own: a run across two of them (a song's notes
 * array, an id beside its name) is structure no rewording can change (Wind Waker, 2026-12-15) */
function tokenizeCode(text: string, reading: Reading = 'join'): Token[] {
    const tokens: Token[] = [];
    for (const m of text.matchAll(STRING_LITERAL)) {
        const startLine = text.slice(0, m.index).split('\n').length;
        const body = m[0].slice(1, -1).replace(/\\(.)/g, '$1');
        for (const t of tokenize(body, reading))
            tokens.push({ word: t.word, line: startLine + t.line - 1 });
        tokens.push({ word: BREAK, line: startLine });
    }
    return tokens;
}

/** Whether a checked file is code, whose strings alone are its prose. */
export function isCodeFile(name: string): boolean {
    return /\.(?:[cm]?[jt]sx?|json)$/.test(name);
}

function shingles(words: readonly string[], n: number): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(' '));
    return out;
}

/**
 * Every maximal run of at least `minWords` words that `text` shares with any source. A run
 * covered by several sources is reported once, naming them all. With `code`, only the words
 * inside string literals count, and no run crosses from one literal to the next.
 */
export function findSharedRuns(
    text: string,
    sources: ReadonlyMap<string, string>,
    minWords = OVERLAP_MIN_WORDS,
    code = false,
): SharedRun[] {
    /* a source's shingles come from every reading of it; the checked text is run once per reading */
    const sourceShingles = [...sources].map(([name, body]) => {
        const set = new Set<string>();
        for (const reading of readings(body)) {
            const words = tokenize(body, reading).map(t => t.word);
            for (const k of shingles(words, minWords)) set.add(k);
        }
        return [name, set] as const;
    });
    const runs: SharedRun[] = [];
    const seen = new Set<string>();
    for (const reading of readings(text)) {
        const tokens = code ? tokenizeCode(text, reading) : tokenize(text, reading);
        for (const run of runsIn(tokens, sourceShingles, minWords)) {
            /* the same run in both readings differs only where a hyphen splits a word */
            const id = `${run.line}\u0000${run.words.replace(/ /g, '')}`;
            if (seen.has(id)) continue;
            seen.add(id);
            runs.push(run);
        }
    }
    /* a run a longer one (found in the other reading) already holds is the same copy, cut short */
    const padded = (r: SharedRun) => ` ${r.words} `;
    return runs
        .filter(
            r =>
                !runs.some(
                    o =>
                        o.line <= r.line &&
                        o.words.length > r.words.length &&
                        padded(o).includes(padded(r)),
                ),
        )
        .sort((x, y) => x.line - y.line);
}

function runsIn(
    tokens: readonly Token[],
    sourceShingles: readonly (readonly [string, Set<string>])[],
    minWords: number,
): SharedRun[] {
    const words = tokens.map(t => t.word);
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

/** A sentence is flagged when this share of its content words is in one source sentence... */
export const PARAPHRASE_MIN_SHARE = 0.6;
/** ...and at least this many of them are. */
export const PARAPHRASE_MIN_SHARED = 4;

export interface ParaphraseCandidate {
    /** 1-based line in the checked text where the sentence starts */
    line: number;
    sentence: string;
    /** the source and the sentence of it that the checked sentence follows */
    source: string;
    sourceSentence: string;
    /** the stemmed content words they share */
    shared: string[];
    /** shared words as a share of the checked sentence's content words */
    share: number;
}

const STOP_WORDS = new Set(
    (
        'a an the and or but nor so yet of in on at to for from by with into onto over under up down out off ' +
        'as is are was were be been being am do does did done have has had having it its this that these those ' +
        'he him his she her they them their you your we us our i me my not no if then than there here when ' +
        'while which who whom whose what will would can could shall should may might must also very just ' +
        'about after before again all any both each more most other some such only own same too'
    ).split(' '),
);

/* A cheap stem: enough to make "walked", "walks" and "walking" one word. */
function stem(word: string): string {
    const w = word.replace(/'s$/, '');
    for (const suffix of ['ing', 'ed', 'es', 'ly', 's']) {
        if (w.endsWith(suffix) && w.length - suffix.length >= 3) return w.slice(0, -suffix.length);
    }
    return w;
}

function contentStems(sentence: string): Set<string> {
    const stems = new Set<string>();
    for (const t of tokenize(sentence)) {
        if (!STOP_WORDS.has(t.word)) stems.add(stem(t.word));
    }
    return stems;
}

interface Sentence {
    text: string;
    line: number;
}

/* Sentences end at . ! ? or a blank line, and wrapped lines join; a line is where one starts. */
function splitSentences(raw: string, firstLine = 1): Sentence[] {
    const text = rejoinSplitWords(raw);
    const out: Sentence[] = [];
    for (const m of text.matchAll(/[^.!?]+(?:[.!?]+|$)/g)) {
        for (const part of m[0].split(/\n\s*\n/)) {
            const trimmed = part.trim();
            if (trimmed === '') continue;
            const at = (m.index ?? 0) + m[0].indexOf(part) + part.indexOf(trimmed);
            out.push({ text: trimmed, line: firstLine + text.slice(0, at).split('\n').length - 1 });
        }
    }
    return out;
}

function checkedSentences(text: string, code: boolean): Sentence[] {
    if (!code) return splitSentences(text);
    return [...text.matchAll(STRING_LITERAL)].flatMap(m =>
        splitSentences(
            m[0].slice(1, -1).replace(/\\(.)/g, '$1'),
            text.slice(0, m.index).split('\n').length,
        ),
    );
}

/**
 * The sentences of `text` that follow a source sentence with its words swapped: of the sentence's
 * stemmed content words, at least PARAPHRASE_MIN_SHARE are in one source sentence, and at least PARAPHRASE_MIN_SHARED.
 * Noisy by design: it lists sentences for a person to read, and is no gate (a run check can't see
 * a synonym swap; the Wind Waker and Demon's Souls manuals, 2026-12-22). Each sentence names its
 * closest source sentence.
 */
export function findParaphrases(
    text: string,
    sources: ReadonlyMap<string, string>,
    code = false,
): ParaphraseCandidate[] {
    const sourceSentences = [...sources].flatMap(([source, body]) =>
        splitSentences(body).map(s => ({ source, text: s.text, stems: contentStems(s.text) })),
    );
    const found: ParaphraseCandidate[] = [];
    for (const sentence of checkedSentences(text, code)) {
        const stems = contentStems(sentence.text);
        if (stems.size === 0) continue;
        let best: ParaphraseCandidate | undefined;
        for (const src of sourceSentences) {
            const shared = [...stems].filter(s => src.stems.has(s));
            const share = shared.length / stems.size;
            if (shared.length < PARAPHRASE_MIN_SHARED || share < PARAPHRASE_MIN_SHARE) continue;
            if (best === undefined || share > best.share) {
                best = {
                    line: sentence.line,
                    sentence: sentence.text,
                    source: src.source,
                    sourceSentence: src.text,
                    shared: shared.sort(),
                    share,
                };
            }
        }
        if (best !== undefined) found.push(best);
    }
    return found;
}

/** A candidate as the CLI prints it: the sentence, the source sentence it follows, the shared words. */
export function formatParaphrase(file: string, c: ParaphraseCandidate): string {
    return [
        `${file}:${c.line}: "${c.sentence}"`,
        `    follows ${c.source}: "${c.sourceSentence}"`,
        `    shared ${c.shared.length} (${Math.round(c.share * 100)}%): ${c.shared.join(' ')}`,
    ].join('\n');
}
