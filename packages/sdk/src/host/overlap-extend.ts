/* The walk of one run through the units: each (unit, last n-1 words) is worked out once. */
import { guard, guardNotNull } from '../guard.js';

/* Words a run took, as a linked list: a run's tail is shared by every run that leads into it,
 * so extending one copies nothing. */
export interface Chain {
    word: string;
    next: Chain | undefined;
}

export function chainToWords(chain: Chain | undefined): string[] {
    const words: string[] = [];
    for (let at = chain; at !== undefined; at = at.next) words.push(at.word);
    return words;
}

export function prepend(words: readonly string[], onto: Chain | undefined): Chain | undefined {
    let chain = onto;
    for (let i = words.length - 1; i >= 0; i--) chain = { word: words[i] ?? '', next: chain };
    return chain;
}

export interface Extension {
    /** the words a run takes past the ones it has */
    extra: Chain | undefined;
    length: number;
    end: number;
}

/* One (unit, tail) being worked out: `at` is the reading it is on, `got` that reading's words
 * while the next unit's answer is awaited. */
interface Frame {
    key: string;
    from: number;
    tail: readonly string[];
    at: number;
    got: readonly string[];
    best: Extension;
}
const keyOf = (from: number, tail: readonly string[]) => `${from}|${tail.join(' ')}`;
const join = (got: readonly string[], rest: Extension): Extension => ({
    extra: prepend(got, rest.extra),
    length: got.length + rest.length,
    end: rest.end,
});
const endsAt = (end: number): Extension => ({ extra: undefined, length: 0, end });
interface Reading {
    options: readonly (readonly string[])[];
}

/* `shared` says whether a source has the n words it is given the last of; `take` continues a run
 * from unit `from` with `pending` words and the last n-1 words `tail` already taken. */
export function makeTake(
    units: readonly Reading[],
    shared: (words: readonly string[]) => boolean,
    n: number,
    maxSteps: number,
): (from: number, tail: readonly string[], pending: readonly string[]) => Extension {
    let steps = 0;
    /* The last n-1 words, all the next word needs to complete a window. */
    const tailOf = (words: readonly string[]) => (n > 1 ? words.slice(-(n - 1)) : []);
    /* What one reading of a unit gives from the tail: it ends inside the unit (a window no source
     * has), or it takes every word and the run goes on at the next unit with these last n-1 words. */
    const scan = (
        tail: readonly string[],
        pending: readonly string[],
    ): { cut: string[] } | { through: string[]; words: readonly string[] } => {
        let words = tail;
        const got: string[] = [];
        for (const word of pending) {
            if (!shared([...words, word])) return { cut: got };
            words = tailOf([...words, word]);
            got.push(word);
        }
        return { through: got, words };
    };
    const open = (from: number, tail: readonly string[]): Frame => {
        guard(++steps <= maxSteps, () => `overlap search passed ${maxSteps} states: not linear`);
        return {
            key: keyOf(from, tail),
            from,
            tail,
            at: 0,
            got: [],
            best: { extra: undefined, length: 0, end: from },
        };
    };
    /* The longest further run from unit `from` given the last n-1 words taken; the first of equal
     * readings wins. It depends on nothing else, so each (unit, tail) is worked out once: a run
     * through m split words stays linear instead of 2^m. The units a run passes through are
     * frames on a list of our own, not calls, so a run of any length takes no more stack. */
    const memo = new Map<string, Extension>();
    const extend = (from: number, tail: readonly string[]): Extension => {
        const known = memo.get(keyOf(from, tail));
        if (known !== undefined) return known;
        const frames = [open(from, tail)];
        let answer: Extension | undefined;
        for (let top = frames.at(-1); top !== undefined; top = frames.at(-1)) {
            const consider = (found: Extension) => {
                if (found.length > top.best.length) top.best = found;
                top.at++;
            };
            if (answer !== undefined) {
                consider(join(top.got, answer));
                answer = undefined;
            }
            const options = units[top.from]?.options ?? [];
            let descended = false;
            while (!descended && top.at < options.length) {
                const scanned = scan(top.tail, options[top.at] ?? []);
                if ('cut' in scanned) {
                    consider(join(scanned.cut, endsAt(top.from + 1)));
                    continue;
                }
                const next = memo.get(keyOf(top.from + 1, scanned.words));
                if (next !== undefined) {
                    consider(join(scanned.through, next));
                    continue;
                }
                top.got = scanned.through;
                frames.push(open(top.from + 1, scanned.words));
                descended = true;
            }
            if (descended) continue;
            memo.set(top.key, top.best);
            frames.pop();
            answer = top.best;
        }
        guardNotNull(answer, 'overlap search ended with no answer');
        return answer;
    };
    /* take `pending` word by word while each window is shared, then go on at the next unit */
    const take = (from: number, tail: readonly string[], pending: readonly string[]): Extension => {
        const scanned = scan(tail, pending);
        if ('cut' in scanned) return join(scanned.cut, endsAt(from));
        return join(scanned.through, extend(from, scanned.words));
    };
    return take;
}
