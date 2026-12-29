/*
 * `gameslate-plugin overlap --order`: a passage of ours that retells a source passage's points in
 * the source's order, with its words swapped. The 6-word run check and `--paraphrase` (one
 * sentence against one source sentence) both miss it. docs/specs/overlap.md, OVERLAP-13 to 16.
 */

import {
    plainWords,
    splitSentences,
    stem,
    STOP_WORDS,
    STRING_LITERAL,
    type Sentence,
} from './overlap.js';

/** The longest common subsequence of content words, as a share of the shorter passage's: at least this... */
export const ORDER_MIN_SHARE = 0.6;
/** ...and at least this many words. */
export const ORDER_MIN_WORDS = 5;
/** A passage is compared only with one whose content-word count is at least this share of the longer. */
const ORDER_MIN_LENGTH_RATIO = 0.5;
/** A source with this many words per sentence or more, from this many words up, has no whole sentences. */
export const FEW_SENTENCES_WORDS_PER_SENTENCE = 60;
const CUT_WORDS = 8;

export interface OrderRetelling {
    /** 1-based line in the checked text where the passage starts */
    line: number;
    passage: string;
    source: string;
    /** 1-based line in the source where its passage starts */
    sourceLine: number;
    sourcePassage: string;
    /** length of the longest common subsequence of content words */
    common: number;
    /** the common subsequence as a share of the shorter passage's content words */
    share: number;
    /** content words of the shorter passage (what `share` is of) */
    shorter: number;
}

interface Passage {
    line: number;
    text: string;
}

function contentSequence(text: string): string[] {
    return plainWords(text)
        .filter(w => !STOP_WORDS.has(w))
        .map(stem);
}

/* A paragraph of a text file, or a string of a code file: what a person wrote as one tip or step. */
function passagesOf(text: string, code: boolean): Passage[] {
    if (code) {
        return [...text.matchAll(STRING_LITERAL)].map(m => ({
            line: text.slice(0, m.index).split('\n').length,
            text: m[0].slice(1, -1).replace(/\\(.)/g, '$1'),
        }));
    }
    const out: Passage[] = [];
    let offset = 0;
    for (const part of text.split(/\n\s*\n/)) {
        const trimmed = part.trim();
        if (trimmed !== '') {
            const at = offset + part.indexOf(trimmed);
            out.push({ line: text.slice(0, at).split('\n').length, text: trimmed });
        }
        offset += part.length;
        offset += /^\n\s*\n/.exec(text.slice(offset))?.[0].length ?? 0;
    }
    return out;
}

function lcsLength(a: readonly string[], b: readonly string[]): number {
    let prev = new Array<number>(b.length + 1).fill(0);
    for (const x of a) {
        const row = new Array<number>(b.length + 1).fill(0);
        b.forEach((y, j) => {
            row[j + 1] = x === y ? (prev[j] ?? 0) + 1 : Math.max(prev[j + 1] ?? 0, row[j] ?? 0);
        });
        prev = row;
    }
    return prev[b.length] ?? 0;
}

interface SourceSentence {
    source: string;
    line: number;
    text: string;
    stems: string[];
}

function sourceSentences(sources: ReadonlyMap<string, string>): SourceSentence[][] {
    return [...sources].map(([source, body]) =>
        splitSentences(body).flatMap((s: Sentence) => {
            const text = (s.texts[0] ?? '').replace(/\s+/g, ' ');
            return [{ source, line: s.line, text, stems: contentSequence(text) }];
        }),
    );
}

/* From each sentence, the sentences after it until they hold as many content words as ours. */
function windowsFor(sentences: readonly SourceSentence[], wanted: number) {
    return sentences.map((first, i) => {
        const stems = [...first.stems];
        const texts = [first.text];
        for (let j = i + 1; stems.length < wanted && j < sentences.length; j++) {
            stems.push(...(sentences[j]?.stems ?? []));
            texts.push(sentences[j]?.text ?? '');
        }
        return { source: first.source, line: first.line, text: texts.join(' '), stems };
    });
}

/**
 * The passages of `text` that tell a source passage's points in its order: the longest common
 * subsequence of stemmed content words is at least ORDER_MIN_SHARE of the shorter passage's (and
 * ORDER_MIN_WORDS), against a source passage of like length. A list for a person to read, no gate.
 * It cannot see a retelling in synonyms alone.
 */
export function findOrderRetellings(
    text: string,
    sources: ReadonlyMap<string, string>,
    code = false,
): OrderRetelling[] {
    const perSource = sourceSentences(sources);
    const found: OrderRetelling[] = [];
    for (const passage of passagesOf(text, code)) {
        const ours = splitSentences(passage.text)
            .map(s => s.texts[0] ?? '')
            .join(' ')
            .replace(/\s+/g, ' ');
        const stems = contentSequence(ours);
        if (stems.length < ORDER_MIN_WORDS) continue;
        const own = new Set(stems);
        let best: OrderRetelling | undefined;
        for (const win of perSource.flatMap(s => windowsFor(s, stems.length))) {
            const shorter = Math.min(stems.length, win.stems.length);
            const longer = Math.max(stems.length, win.stems.length);
            if (shorter / longer < ORDER_MIN_LENGTH_RATIO) continue;
            const needed = Math.max(ORDER_MIN_WORDS, Math.ceil(ORDER_MIN_SHARE * shorter));
            if (win.stems.filter(w => own.has(w)).length < needed) continue;
            const common = lcsLength(stems, win.stems);
            const share = common / shorter;
            if (common < ORDER_MIN_WORDS || share < ORDER_MIN_SHARE) continue;
            if (
                best === undefined ||
                share > best.share ||
                (share === best.share && common > best.common)
            ) {
                best = {
                    line: passage.line,
                    passage: ours,
                    source: win.source,
                    sourceLine: win.line,
                    sourcePassage: win.text,
                    common,
                    share,
                    shorter,
                };
            }
        }
        if (best !== undefined) found.push(best);
    }
    return found;
}

/** Highest share first, then the more words in order. */
export function rankOrderRetellings<T extends OrderRetelling>(list: readonly T[]): T[] {
    return [...list].sort((a, b) => b.share - a.share || b.common - a.common);
}

/** A passage cut to its first words, so a person can find it. */
export function cutWords(text: string, count: number): string {
    const words = text.split(/\s+/).filter(w => w !== '');
    return words.length <= count ? words.join(' ') : words.slice(0, count).join(' ') + ' …';
}

/** A retelling as the CLI prints it: where it is, how much is in order, and the source passage. */
export function formatOrderRetelling(file: string, c: OrderRetelling): string {
    return [
        `${file}:${c.line}: ${Math.round(c.share * 100)}% in order (${c.common} of ${c.shorter}): "${cutWords(c.passage, CUT_WORDS)}"`,
        `    follows ${c.source}:${c.sourceLine}: "${cutWords(c.sourcePassage, CUT_WORDS)}"`,
    ].join('\n');
}

/** What `--order` cannot see, printed under its list. */
export const ORDER_MISSES =
    'misses a retelling in synonyms alone (no content word in common); and a fight often has one natural order, so read each before rewording';

/** Sources with very few whole sentences (a scan with its columns mixed together): they prove nothing in any mode. */
export function sourcesWithFewSentences(sources: ReadonlyMap<string, string>): string[] {
    return [...sources]
        .filter(([, body]) => {
            const words = plainWords(body).length;
            const sentences = Math.max(1, splitSentences(body).length);
            return (
                words >= FEW_SENTENCES_WORDS_PER_SENTENCE &&
                words / sentences >= FEW_SENTENCES_WORDS_PER_SENTENCE
            );
        })
        .map(([name]) => name);
}
