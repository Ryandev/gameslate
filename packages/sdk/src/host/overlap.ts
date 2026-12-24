/*
 * Prose overlap: the runs of words our guide text shares with the walkthroughs it was checked
 * against (.claude/rules/data-licensing.md: reword any run of 6 or more shared words before a
 * commit). `gameslate-plugin overlap` runs it over a plugin's files and its private/ sources.
 */

import { guard } from '../guard.js';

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

/* One place in the text: the readings it can have, each a list of words. A plain word has one
 * reading. A split word has several, and each hyphen is read on its own, so a text with two
 * kinds of split ("con-⏎trols of a well-⏎known ship") still matches under one mixed reading. */
interface Unit {
    line: number;
    options: string[][];
}

/* OCR splits a word at a line end with a not-sign, a soft hyphen or a hyphen ("con¬⏎trols"). A hyphen counts
 * only before a lowercase letter, so a list dash or a capital stays apart. A not-sign always
 * joins. A hyphen is ambiguous: "con-⏎trols" is one word, "well-⏎known" is a compound that
 * keeps its hyphen. So each hyphen reads two ways, 'join' and 'keep', independently of the
 * others, and a run found in any mix counts (the check errs towards reporting). A word split
 * over several lines rejoins whole. The tail of the word moves up and the newlines follow it,
 * so the line count stays. */
const SPLIT_WORD =
    /[A-Za-z]+(?:[¬\u00AD][ \t]*\r?\n[ \t]*[A-Za-z]+|[-‐‑][ \t]*\r?\n[ \t]*[a-z]+)+/g;
/* ASCII hyphen, U+2010 and U+2011: the marks that read both ways */
const HYPHEN_MARKS = /^[-‐‑]$/;
const SPLIT_BREAK = /([¬\u00AD\u2010\u2011-])[ \t]*\r?\n[ \t]*/;

/* more hyphens than this in one word read only all joined or all kept */
const MAX_MIXED_HYPHENS = 6;

const WORD = /[a-z0-9]+(?:'[a-z]+)?/g;

/* words only: case, punctuation and markup (wiki, HTML, code quotes) don't make text original */
function plainWords(text: string): string[] {
    return [...text.toLowerCase().matchAll(WORD)].map(m => m[0]);
}

function newlines(text: string): number {
    return text.split('\n').length - 1;
}

function chainOptions(chain: string): string[][] {
    const parts = chain.split(SPLIT_BREAK);
    const isHyphen = (p: string | undefined) => p !== undefined && HYPHEN_MARKS.test(p);
    const hyphens = parts.filter(isHyphen).length;
    /* each hyphen joins or keeps; past the cap, all of them do the same */
    const choose = (sign: string | undefined): string[] => (isHyphen(sign) ? ['', '-'] : ['']);
    const all = (j: string) =>
        parts.reduce((acc, p, i) => acc + (i % 2 === 0 ? p : isHyphen(p) ? j : ''), '');
    let texts: string[] = [all(''), all('-')];
    if (hyphens <= MAX_MIXED_HYPHENS) {
        texts = [parts[0] ?? ''];
        for (let i = 1; i < parts.length; i += 2) {
            const tail = parts[i + 1] ?? '';
            texts = texts.flatMap(t => choose(parts[i]).map(j => t + j + tail));
        }
    }
    return dedupe(texts.map(plainWords));
}

function dedupe(options: string[][]): string[][] {
    const seen = new Set<string>();
    return options.filter(o => {
        const key = o.join(' ');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/* the text as units; each unit's line is where its first word is, a split word's at its head */
function tokenize(text: string): Unit[] {
    const units: Unit[] = [];
    let line = 1;
    const addPlain = (piece: string) => {
        const lower = piece.toLowerCase();
        let at = 0;
        let l = line;
        for (const m of lower.matchAll(WORD)) {
            l += newlines(lower.slice(at, m.index));
            at = m.index;
            units.push({ line: l, options: [[m[0]]] });
        }
        line += newlines(piece);
    };
    let last = 0;
    for (const m of text.matchAll(SPLIT_WORD)) {
        addPlain(text.slice(last, m.index));
        units.push({ line, options: chainOptions(m[0]) });
        line += newlines(m[0]);
        last = m.index + m[0].length;
    }
    addPlain(text.slice(last));
    return units;
}

/* A word no source has: a run can't cross it. */
const BREAK = '\u0000';

/* A string literal in code: single, double or back quotes, escapes kept for unescaping. */
const STRING_LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

/* In code only the strings are prose, each its own: a run across two of them (a song's notes
 * array, an id beside its name) is structure no rewording can change (Wind Waker, 2026-12-15) */
function tokenizeCode(text: string): Unit[] {
    const units: Unit[] = [];
    for (const m of text.matchAll(STRING_LITERAL)) {
        const startLine = text.slice(0, m.index).split('\n').length;
        const body = m[0].slice(1, -1).replace(/\\(.)/g, '$1');
        for (const u of tokenize(body))
            units.push({ line: startLine + u.line - 1, options: u.options });
        units.push({ line: startLine, options: [[BREAK]] });
    }
    return units;
}

/** Whether a checked file is code, whose strings alone are its prose. */
export function isCodeFile(name: string): boolean {
    return /\.(?:[cm]?[jt]sx?|json)$/.test(name);
}

/* Every n-word window that starts at the head of a unit's reading, the units after it filling
 * it out; a split word's readings each give their own windows. */
function shingles(units: readonly Unit[], n: number): Set<string> {
    const out = new Set<string>();
    const fill = (from: number, prefix: readonly string[]): void => {
        if (prefix.length >= n) {
            out.add(prefix.slice(0, n).join(' '));
            return;
        }
        for (const option of units[from]?.options ?? []) fill(from + 1, [...prefix, ...option]);
    };
    units.forEach((unit, i) => {
        for (const option of unit.options) {
            for (let k = 0; k < option.length; k++) fill(i + 1, option.slice(k));
        }
    });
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
    return searchRuns({ text, sources, minWords, code });
}

/** `findSharedRuns` with its own step bound, which throws when the search passes it. */
export function findSharedRunsWithin(
    text: string,
    sources: ReadonlyMap<string, string>,
    maxSteps: number,
): SharedRun[] {
    return searchRuns({ text, sources, minWords: OVERLAP_MIN_WORDS, code: false, maxSteps });
}

function searchRuns(args: {
    text: string;
    sources: ReadonlyMap<string, string>;
    minWords: number;
    code: boolean;
    maxSteps?: number;
}): SharedRun[] {
    const { text, sources, minWords, code } = args;
    const sourceShingles = [...sources].map(
        ([name, body]) => [name, shingles(tokenize(body), minWords)] as const,
    );
    const units = code ? tokenizeCode(text) : tokenize(text);
    return runsIn(units, sourceShingles, minWords, args.maxSteps);
}

/* Words a run took, as a linked list: a run's tail is shared by every run that leads into it,
 * so extending one copies nothing. */
interface Chain {
    word: string;
    next: Chain | undefined;
}

function chainToWords(chain: Chain | undefined): string[] {
    const words: string[] = [];
    for (let at = chain; at !== undefined; at = at.next) words.push(at.word);
    return words;
}

function prepend(words: readonly string[], onto: Chain | undefined): Chain | undefined {
    let chain = onto;
    for (let i = words.length - 1; i >= 0; i--) chain = { word: words[i] ?? '', next: chain };
    return chain;
}

interface Found {
    head: string[];
    extra: Chain | undefined;
    /** the words in head and extra together */
    length: number;
    /** the unit after the last one the run took a word from */
    end: number;
    sources: string[];
}

interface Extension {
    /** the words a run takes past the ones it has */
    extra: Chain | undefined;
    length: number;
    end: number;
}

/* The run search works out each (unit, last n-1 words) once: a memo state. A unit is reached with
 * as many distinct tails as the readings before it give, which can be many (2^6 for a word of six
 * hyphens, and more where a tail spans several such units), so the bound counts the states the
 * text can actually reach, found the same way the search reaches them. Linear work stays under
 * it; a search that lost its memo (2^m over m split words) passes it within a few dozen splits. */
function defaultMaxSteps(units: readonly Unit[], n: number): number {
    let tails = [''];
    let states = 0;
    for (const unit of units) {
        states += tails.length;
        const reached = tails.flatMap(tail =>
            unit.options.map(o => [...tail.split(' ').filter(Boolean), ...o]),
        );
        tails = [...new Set(reached.map(w => w.slice(Math.max(0, w.length - n + 1)).join(' ')))];
    }
    return 2 * (states + tails.length + 1); // twice the states the memo can hold, the tails past the last unit included
}

type SourceShingles = readonly (readonly [string, Set<string>])[];

/* The search for the run that starts at a unit: `begin` gathers a run's first n words. */
function makeBegin(
    units: readonly Unit[],
    sourceShingles: SourceShingles,
    n: number,
    maxSteps = defaultMaxSteps(units, n),
): (from: number, words: readonly string[]) => Found | undefined {
    let steps = 0;
    const shared = (words: readonly string[]) => {
        const key = words.slice(-n).join(' ');
        return sourceShingles.some(([, set]) => set.has(key));
    };
    /* The last n-1 words, all the next word needs to complete a window. */
    const tailOf = (words: readonly string[]) => (n > 1 ? words.slice(-(n - 1)) : []);
    /* The longest further run from unit `from` given the last n-1 words taken; the first of equal
     * readings wins. It depends on nothing else, so each (unit, tail) is worked out once: a run
     * through m split words stays linear instead of 2^m. */
    const memo = new Map<string, Extension>();
    const extend = (from: number, tail: readonly string[]): Extension => {
        const key = `${from}|${tail.join(' ')}`;
        const known = memo.get(key);
        if (known !== undefined) return known;
        guard(++steps <= maxSteps, () => `overlap search passed ${maxSteps} states: not linear`);
        let best: Extension = { extra: undefined, length: 0, end: from };
        for (const option of units[from]?.options ?? []) {
            const found = take(from + 1, tail, option);
            if (found.length > best.length) best = found;
        }
        memo.set(key, best);
        return best;
    };
    /* take `pending` word by word while each window is shared, then try each reading of the next unit */
    const take = (from: number, tail: readonly string[], pending: readonly string[]): Extension => {
        let words = tail;
        const got: string[] = [];
        for (const word of pending) {
            if (!shared([...words, word])) {
                return { extra: prepend(got, undefined), length: got.length, end: from };
            }
            words = tailOf([...words, word]);
            got.push(word);
        }
        const rest = extend(from, words);
        return {
            extra: prepend(got, rest.extra),
            length: got.length + rest.length,
            end: rest.end,
        };
    };
    /* gather the first n words, trying each reading, and start the run if a source has them */
    const begin = (from: number, words: readonly string[]): Found | undefined => {
        if (words.length >= n) {
            const key = words.slice(0, n).join(' ');
            const sources = sourceShingles.filter(([, set]) => set.has(key)).map(([name]) => name);
            if (sources.length === 0) return undefined;
            const head = words.slice(0, n);
            const found = take(from, tailOf(head), words.slice(n));
            return {
                head,
                extra: found.extra,
                length: n + found.length,
                end: found.end,
                sources,
            };
        }
        let best: Found | undefined;
        for (const option of units[from]?.options ?? []) {
            const found = begin(from + 1, [...words, ...option]);
            if (found !== undefined && (best === undefined || found.length > best.length))
                best = found;
        }
        return best;
    };
    return begin;
}

function runsIn(
    units: readonly Unit[],
    sourceShingles: SourceShingles,
    n: number,
    maxSteps?: number,
): SharedRun[] {
    const begin = makeBegin(units, sourceShingles, n, maxSteps);
    const runs: SharedRun[] = [];
    let i = 0;
    while (i < units.length) {
        const unit = units[i];
        let best: Found | undefined;
        for (const option of unit?.options ?? []) {
            for (let k = 0; k < option.length; k++) {
                const found = begin(i + 1, option.slice(k));
                if (found !== undefined && (best === undefined || found.length > best.length))
                    best = found;
            }
        }
        if (best === undefined || unit === undefined) {
            i++;
            continue;
        }
        const words = [...best.head, ...chainToWords(best.extra)].join(' ');
        runs.push({ line: unit.line, words, sources: best.sources });
        i = Math.max(best.end, i + 1);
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
    for (const word of plainWords(sentence)) {
        if (!STOP_WORDS.has(word)) stems.add(stem(word));
    }
    return stems;
}

interface Sentence {
    /** the sentence as each reading of its split words has it: hyphens joined, then kept */
    texts: string[];
    line: number;
}

/* In a sentence's text a split word's tail sits next to its head. A newline it took with it is
 * LINE_BREAK (counted for the line, never a blank line) and a hyphen that could be read either
 * way is HYPHEN_SPLIT (a hyphen in one reading, nothing in the other). */
const LINE_BREAK = '\u0001';
const HYPHEN_SPLIT = '\u0002';

function markSplitWords(text: string): string {
    return text.replace(SPLIT_WORD, chain => {
        let breaks = 0;
        const word = chain.replace(new RegExp(SPLIT_BREAK, 'g'), (_, sign: string) => {
            breaks++;
            return HYPHEN_MARKS.test(sign) ? HYPHEN_SPLIT : '';
        });
        return word + LINE_BREAK.repeat(breaks);
    });
}

function readSentence(marked: string): string[] {
    const bare = marked.replaceAll(LINE_BREAK, '');
    return [...new Set([bare.replaceAll(HYPHEN_SPLIT, ''), bare.replaceAll(HYPHEN_SPLIT, '-')])];
}

/* Sentences end at . ! ? or a blank line, and wrapped lines join; a line is where one starts. */
function splitSentences(raw: string, firstLine = 1): Sentence[] {
    const text = markSplitWords(raw);
    const out: Sentence[] = [];
    for (const m of text.matchAll(/[^.!?]+(?:[.!?]+|$)/g)) {
        for (const part of m[0].split(/\n\s*\n/)) {
            const trimmed = part.trim();
            if (trimmed === '') continue;
            const at = (m.index ?? 0) + m[0].indexOf(part) + part.indexOf(trimmed);
            const lines = [...text.slice(0, at)].filter(c => c === '\n' || c === LINE_BREAK).length;
            out.push({ texts: readSentence(trimmed), line: firstLine + lines });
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
        splitSentences(body).flatMap(s =>
            s.texts.map(text => ({ source, text, stems: contentStems(text) })),
        ),
    );
    const found: ParaphraseCandidate[] = [];
    for (const sentence of checkedSentences(text, code)) {
        let best: ParaphraseCandidate | undefined;
        for (const sentenceText of sentence.texts) {
            const stems = contentStems(sentenceText);
            if (stems.size === 0) continue;
            for (const src of sourceSentences) {
                const shared = [...stems].filter(s => src.stems.has(s));
                const share = shared.length / stems.size;
                if (shared.length < PARAPHRASE_MIN_SHARED || share < PARAPHRASE_MIN_SHARE) continue;
                if (best === undefined || share > best.share) {
                    best = {
                        line: sentence.line,
                        sentence: sentenceText,
                        source: src.source,
                        sourceSentence: src.text,
                        shared: shared.sort(),
                        share,
                    };
                }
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
