/* Settings → About: the problems the PC recorded, and "Report a problem" (docs/specs/reports.md,
 * REPORTS-01..06). Nothing leaves the PC or this page until the tester taps Open or Copy. */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { ProblemFocus } from '../problem-focus.js';
import {
    ProblemMessagesResponseSchema,
    ProblemsResponseSchema,
    guard,
    type ProblemsResponse,
} from '@gameslate/sdk';
import { IconClose, IconCopy } from '../icons.js';
import { keepFocusIn, useRestoreFocus } from './useModalFocus.js';
import {
    buildReport,
    issueLink,
    ISSUE_URL,
    MAX_NOTE_CHARS,
    problemWhere,
    problemWords,
    type Report,
} from '../connection/problem-report.js';
import { CORE_VERSION } from '../connection/version.js';
import { settleIntoView } from './settle-into-view.js';

const STATUS_WORDS = {
    new: 'goes in the next report',
    reported: 'reported',
    'over-cap': 'left out: enough of these went in already',
} as const;

/* what the page says when the PC's records can't be had: a fixed sentence, the detail to the
 * console (an HTTP status or a schema dump means nothing to a tester) */
const UNREACHED = "The PC's problem list couldn't be read.";
const LOG_UNREADABLE =
    "The PC's problem log can't be read: delete problems.json in GameSlate's settings folder on the PC.";

/* the error sentence for a failed answer, its detail kept for the console */
async function failure(r: Response): Promise<Error> {
    const body: unknown = await r.json().catch(() => null);
    const unreadable =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        body.error === 'PROBLEM_LOG_UNREADABLE';
    return new Error(unreadable ? LOG_UNREADABLE : UNREACHED, { cause: `HTTP ${r.status}` });
}

const sentence = (e: unknown): string => {
    console.warn('[problems]', e);
    return e instanceof Error && e.message === LOG_UNREADABLE ? LOG_UNREADABLE : UNREACHED;
};

/* said when the PC's page couldn't read the plugins' words: never mistaken for "they said none" */
const WORDS_UNREAD = "The plugins' own words couldn't be read from the PC.";

const NO_WORDS: ReadonlyMap<number, string> = new Map();

/** Each plugin problem's own words by its id, asked for only on the PC's own page: the route
 * refuses every other device (REPORTS-26). None elsewhere, and until they come; a failed read is
 * said (the detail to the console). */
function usePluginWords(onThePc: boolean): {
    words: ReadonlyMap<number, string>;
    wordsError: string | null;
} {
    const [words, setWords] = useState<ReadonlyMap<number, string>>(NO_WORDS);
    const [wordsError, setWordsError] = useState<string | null>(null);
    useEffect(() => {
        if (!onThePc) return;
        let stopped = false;
        fetch('/api/problems/messages', { cache: 'no-store' })
            .then(async r => {
                guard(r.ok, `HTTP ${r.status}`);
                const { messages } = ProblemMessagesResponseSchema.parse(await r.json());
                if (!stopped) setWords(new Map(messages.map(m => [m.id, m.text])));
            })
            .catch((e: unknown) => {
                console.warn("[problems] the plugins' own words:", e);
                if (!stopped) setWordsError(WORDS_UNREAD);
            });
        return () => {
            stopped = true;
        };
    }, [onThePc]);
    /* words read while this was the PC's page aren't shown once it isn't */
    return onThePc ? { words, wordsError } : { words: NO_WORDS, wordsError: null };
}

/** The PC's records; null until they come (or when the PC can't be reached). On the PC's own
 * page, the plugins' own words too (REPORTS-26). */
/** `reloadKey`: a new one reads the list again (REPORTS-25: a Details tap while About is open
 * lands on a problem logged since it was read). */
export function useProblems(
    onThePc: boolean,
    reloadKey = 0,
): {
    data: ProblemsResponse | null;
    error: string | null;
    words: ReadonlyMap<number, string>;
    wordsError: string | null;
    markReported: (ids: readonly number[]) => void;
} {
    const [data, setData] = useState<ProblemsResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const { words, wordsError } = usePluginWords(onThePc);
    useEffect(() => {
        let stopped = false;
        fetch('/api/problems', { cache: 'no-store' })
            .then(async r => {
                if (!r.ok) throw await failure(r);
                const parsed = ProblemsResponseSchema.parse(await r.json());
                if (!stopped) setData(parsed);
            })
            .catch((e: unknown) => {
                if (!stopped) setError(sentence(e));
            });
        return () => {
            stopped = true;
        };
    }, [reloadKey]);
    /* sent as the link opens: keepalive, so leaving for GitHub doesn't cancel it. A lost mark
     * lets nothing more out: the PC chose what can be reported when it wrote it (REPORTS-13) */
    const markReported = useCallback((ids: readonly number[]) => {
        if (ids.length === 0) return;
        void fetch('/api/problems/reported', {
            method: 'POST',
            keepalive: true,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        })
            .then(async r => {
                if (!r.ok) throw await failure(r);
                setData(ProblemsResponseSchema.parse(await r.json()));
            })
            .catch((e: unknown) => setError(sentence(e)));
    }, []);
    return { data, error, words, wordsError, markReported };
}

/** REPORTS-25: brings the problem a stopped line's Details named into view, and keeps it there
 * while Settings above it fills in, and moves focus to it, once the list is there; a problem the
 * list doesn't hold brings the list itself. */
/* `listed`: the list as last read (or why it couldn't be), so a list read again lands again */
function useFocusedProblem(focus: ProblemFocus | null, listed: object | string | null) {
    const block = useRef<HTMLDivElement>(null);
    const seq = focus?.seq;
    const problemId = focus?.problemId ?? null;
    useEffect(() => {
        if (seq === undefined || listed === null) return;
        const row =
            problemId === null
                ? null
                : block.current?.querySelector<HTMLElement>(`#problem-${problemId}`);
        const target = row ?? block.current;
        if (!target) return;
        row?.focus({ preventScroll: true });
        return settleIntoView(target);
    }, [seq, problemId, listed]);
    return block;
}

/** The list (REPORTS-06) and the button that opens the report sheet. */
export function ProblemsBlock(props: {
    data: ProblemsResponse | null;
    error: string | null;
    /** a plugin problem's own words by its id: the PC's own page only (REPORTS-26) */
    words: ReadonlyMap<number, string>;
    /** why the words couldn't be read, on the PC's own page */
    wordsError?: string | null;
    markReported: (ids: readonly number[]) => void;
    /** the problem a stopped line's Details opened About at (REPORTS-25) */
    focus?: ProblemFocus | null;
}) {
    const [open, setOpen] = useState(false);
    const problems = props.data?.problems ?? [];
    const focusedId = props.focus?.problemId ?? null;
    const block = useFocusedProblem(props.focus ?? null, props.data ?? props.error);
    return (
        <div className="about-problems" ref={block}>
            <span>Problems</span>
            {props.error && <p className="problem-help">{props.error}</p>}
            {props.wordsError && <p className="problem-help">{props.wordsError}</p>}
            {/* not read yet, or not read at all, is never "none" */}
            {props.data === null ? (
                !props.error && <p className="problem-help">Reading the PC's list…</p>
            ) : problems.length === 0 ? (
                <p className="problem-help">None recorded.</p>
            ) : (
                <ul>
                    {problems.map(p => (
                        <li
                            key={p.id}
                            id={`problem-${p.id}`}
                            /* REPORTS-25: marked, and focusable for the move to it */
                            {...(p.id === focusedId
                                ? { className: 'is-focused', tabIndex: -1 }
                                : {})}
                        >
                            <span className="problem-what">{problemWords(p.record)}</span>
                            {problemWhere(p.record) !== null && (
                                <span className="problem-where">{problemWhere(p.record)}</span>
                            )}
                            {/* the plugin's text, hostile: a text node only, never markup or a
                             * link; its label muted like the row's other details, its words in
                             * quotes so they can't run on as GameSlate's, and above the status,
                             * which is about the record, not the words (REPORTS-26) */}
                            {p.record.source === 'plugin' && props.words.has(p.id) && (
                                <span className="problem-said">
                                    <span className="problem-said-label">The plugin said:</span> “
                                    <bdi>{props.words.get(p.id)}</bdi>”
                                </span>
                            )}
                            <span className="problem-status">{STATUS_WORDS[p.status]}</span>
                        </li>
                    ))}
                </ul>
            )}
            <button type="button" className="tool-btn" onClick={() => setOpen(true)}>
                Report a problem
            </button>
            {open && (
                <ReportSheet
                    data={props.data}
                    onClose={() => setOpen(false)}
                    onSent={props.markReported}
                />
            )}
        </div>
    );
}

type CopyResult = 'copied' | 'select';

/* what the tester does with a copied report: names no service, as the person who asked them to
 * test chose how they hear back (REPORTS-27) */
const PASTE_WHERE = 'in a message to the person who asked you to test GameSlate.';

/* the clipboard API where there is one; on plain http (the usual case) the selected text through
 * the browser's copy command, within the tap (REPORTS-04) */
function copyReport(text: string, box: HTMLTextAreaElement | null): Promise<CopyResult> {
    const fallback = (): CopyResult => {
        if (!box) return 'select';
        box.focus();
        box.select();
        return document.execCommand('copy') ? 'copied' : 'select';
    };
    if (window.isSecureContext && typeof navigator.clipboard?.writeText === 'function') {
        return navigator.clipboard.writeText(text).then(
            () => 'copied',
            () => fallback(),
        );
    }
    return Promise.resolve(fallback());
}

/** The report's exact text, the tester's note, and the two ways to send it (REPORTS-01..04). */
export function ReportSheet(props: {
    data: ProblemsResponse | null;
    onClose: () => void;
    onSent: (ids: readonly number[]) => void;
}) {
    const [note, setNote] = useState('');
    /* the records as the sheet opened: marking them reported mustn't rewrite the text the tester
     * is copying or has just opened */
    const [data] = useState(props.data);
    const box = useRef<HTMLTextAreaElement>(null);
    const report: Report = buildReport(data, note, CORE_VERSION);
    const { onClose, onSent } = props;
    const sheet = useRef<HTMLElement>(null);
    useRestoreFocus(sheet);
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape') return;
            /* closes the sheet and nothing else: the shell's own Escape leaves Settings (STEAMENTRY-03) */
            ev.preventDefault();
            ev.stopPropagation();
            onClose();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);
    return (
        <div className="settings-backdrop" onClick={onClose}>
            <section
                ref={sheet}
                className="settings-modal problem-sheet"
                role="dialog"
                aria-modal="true"
                aria-label="Report a problem"
                onClick={e => e.stopPropagation()}
                onKeyDown={ev => keepFocusIn(sheet, ev)}
            >
                <div className="modal-header">
                    <h2>Report a problem</h2>
                    <button
                        type="button"
                        className="tool-btn icon-only"
                        aria-label="Close"
                        onClick={onClose}
                    >
                        <IconClose />
                    </button>
                </div>
                <label className="problem-note">
                    <span>What happened? (optional)</span>
                    <textarea
                        value={note}
                        maxLength={MAX_NOTE_CHARS}
                        rows={3}
                        autoFocus
                        onChange={e => setNote(e.target.value)}
                    />
                </label>
                <p className="problem-help">
                    This is the whole report. It holds versions, ids and places in GameSlate's code;
                    no error text, attachments, personal names or game data. Nothing is sent until
                    you tap a button below.
                </p>
                <textarea
                    ref={box}
                    className="problem-text"
                    aria-label="The report"
                    readOnly
                    value={report.text}
                    rows={10}
                />
                {/* keyed on the text: a note changed after Copy isn't what the clipboard holds */}
                <SheetActions key={report.text} report={report} box={box} onSent={onSent} />
            </section>
        </div>
    );
}

/* Open (a link to GitHub with the text) or Copy: the only ways a report leaves (REPORTS-02..04) */
function SheetActions(props: {
    report: Report;
    box: RefObject<HTMLTextAreaElement | null>;
    onSent: (ids: readonly number[]) => void;
}) {
    const { report, box, onSent } = props;
    const [copy, setCopy] = useState<CopyResult | null>(null);
    const link = issueLink(report);
    return (
        <>
            <div className="qr-actions-row">
                {/* Copy first: the tester may have no GitHub account, and pastes the report into
                 * a message (REPORTS-27) */}
                <button
                    type="button"
                    className="tool-btn"
                    onClick={() => {
                        /* marked only once it's on the clipboard: selected for the tester to
                         * copy isn't sent yet */
                        void copyReport(report.text, box.current).then(result => {
                            if (result === 'copied') onSent(report.ids);
                            setCopy(result);
                        });
                    }}
                >
                    <IconCopy />
                    <span>{copy === 'copied' ? 'Copied' : 'Copy'}</span>
                </button>
                {link ? (
                    <a
                        className="tool-btn"
                        href={link}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={() => onSent(report.ids)}
                    >
                        Open on GitHub (sends this text to GitHub)
                    </a>
                ) : (
                    <p className="problem-help">
                        This report is too long to open on GitHub as a link: copy it, then paste it
                        into a new issue at {ISSUE_URL}.
                    </p>
                )}
            </div>
            {copy === 'copied' && (
                <p className="problem-help" role="status">
                    Copied. Paste it {PASTE_WHERE}
                </p>
            )}
            {copy === 'select' && (
                <p className="problem-help" role="status">
                    This browser won't copy from here: the report is selected above, copy it
                    yourself, then paste it {PASTE_WHERE}
                </p>
            )}
        </>
    );
}
