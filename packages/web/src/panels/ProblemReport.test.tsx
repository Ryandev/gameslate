import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProblemsResponse } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import type { ProblemFocus } from '../problem-focus.js';
import { ProblemsBlock, ReportSheet, useProblems } from './ProblemReport.js';

const data: ProblemsResponse = {
    coreVersion: '2.3.0',
    os: 'win32 x64',
    problems: [
        {
            id: 4,
            status: 'over-cap',
            record: {
                source: 'plugin',
                plugin: { id: 'ps1', version: '0.3.4', sdkApi: 5 },
                problem: { kind: 'over-time', gameId: 'sotn' },
            },
        },
        {
            id: 3,
            status: 'new',
            record: {
                source: 'plugin',
                plugin: { id: 'ps1', version: '0.3.4', sdkApi: 5 },
                problem: { kind: 'threw', gameId: 'sotn', line: 12 },
            },
        },
    ],
};

/* types into a React-controlled field, as a tester would */
function typeInto(el: HTMLTextAreaElement, text: string): void {
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
            el,
            text,
        );
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

afterEach(() => vi.restoreAllMocks());

const NO_WORDS: ReadonlyMap<number, string> = new Map();

/* the block as About draws it, with the PC's list fetched */
function Block(props: { onThePc?: boolean; focus?: ProblemFocus }) {
    const problems = useProblems(props.onThePc ?? false, props.focus?.seq);
    return <ProblemsBlock {...problems} focus={props.focus ?? null} />;
}

describe('Report a problem', () => {
    it('REPORTS-06: lists the recorded problems with what, where and whether they were reported', () => {
        const r = render(
            <ProblemsBlock data={data} error={null} words={NO_WORDS} markReported={() => {}} />,
        );
        const rows = [...r.container.querySelectorAll('li')].map(li => li.textContent);
        expect(rows).toEqual([
            'Plugin ps1: it ran past its time budgetps1 · sotnleft out: enough of these went in already',
            'Plugin ps1: its code threw an errorps1 · sotngoes in the next report',
        ]);
    });

    it("REPORTS-06: before the PC answers, or when it can't be read, the list never says none", () => {
        const reading = render(
            <ProblemsBlock data={null} error={null} words={NO_WORDS} markReported={() => {}} />,
        );
        expect(reading.text()).toContain("Reading the PC's list");
        expect(reading.text()).not.toContain('None recorded');
        const failed = render(
            <ProblemsBlock
                data={null}
                error="The PC's problem list couldn't be read."
                words={NO_WORDS}
                markReported={() => {}}
            />,
        );
        expect(failed.text()).not.toContain('None recorded');
        const empty = render(
            <ProblemsBlock
                data={{ ...data, problems: [] }}
                error={null}
                words={NO_WORDS}
                markReported={() => {}}
            />,
        );
        expect(empty.text()).toContain('None recorded.');
    });

    it("REPORTS-15: a log the PC can't read is said in a sentence, with what to do", async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ error: 'PROBLEM_LOG_UNREADABLE' }), { status: 503 }),
        );
        const r = render(<Block />);
        await act(async () => {});
        expect(r.text()).toContain('delete problems.json');
        expect(r.text()).not.toMatch(/HTTP|503/);
    });

    it('REPORTS-01: the sheet shows the exact text, the note changes it, and opening it sends nothing', async () => {
        const fetchSpy = vi
            .spyOn(globalThis, 'fetch')
            .mockImplementation(() => Promise.resolve(new Response(JSON.stringify(data))));
        const r = render(<Block />);
        await act(async () => {});
        r.click(r.button('Report a problem'));
        const shown = r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text');
        expect(shown?.readOnly).toBe(true);
        expect(shown?.value).toContain('live.js line 12');
        const note = r.container.querySelector<HTMLTextAreaElement>('.problem-note textarea');
        if (!note) throw new Error('no note box');
        typeInto(note, 'The map froze in the Clock Tower');
        expect(shown?.value).toContain('The map froze in the Clock Tower');
        /* the one request is the list's own GET */
        expect(fetchSpy.mock.calls.map(c => c[0])).toEqual(['/api/problems']);
    });

    it('REPORTS-02: Open is a link to the shown text, with no referrer, and marks the records it sends', () => {
        const sent = vi.fn();
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={sent} />);
        const open = r.container.querySelector<HTMLAnchorElement>('a.tool-btn');
        expect(open?.textContent).toBe('Open on GitHub (sends this text to GitHub)');
        expect(open?.rel).toBe('noreferrer noopener');
        expect(open?.target).toBe('_blank');
        const shown = r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text');
        expect(new URL(open?.href ?? '').searchParams.get('body')).toBe(shown?.value);
        open?.addEventListener('click', e => e.preventDefault());
        r.click(open ?? undefined);
        expect(sent).toHaveBeenCalledWith([3]);
    });

    it('REPORTS-03: a report too long for a link offers Copy only, and says why', () => {
        const many: ProblemsResponse = {
            ...data,
            problems: Array.from({ length: 80 }, (_, i) => ({
                id: i + 1,
                status: 'new' as const,
                record: {
                    source: 'plugin' as const,
                    plugin: { id: 'ps1', version: '0.3.4', sdkApi: 5 },
                    problem: { kind: 'threw' as const, line: i + 1 },
                },
            })),
        };
        const r = render(<ReportSheet data={many} onClose={() => {}} onSent={() => {}} />);
        expect(r.container.querySelector('a.tool-btn')).toBeNull();
        expect(r.text()).toContain('too long to open on GitHub');
        expect(r.button('Copy')).toBeDefined();
    });

    it('REPORTS-04: Copy on plain http copies the selected text through the copy command, and nothing else', async () => {
        const exec = vi.fn(() => true);
        Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
        const sent = vi.fn();
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={sent} />);
        const shown = r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text');
        r.click(r.button('Copy'));
        await act(async () => {});
        expect(exec).toHaveBeenCalledWith('copy');
        expect(shown?.selectionStart).toBe(0);
        expect(shown?.selectionEnd).toBe(shown?.value.length);
        expect(sent).toHaveBeenCalledWith([3]);
        expect(r.button('Copied')).toBeDefined();
    });

    it('REPORTS-04: Copy in a secure page puts exactly the shown text on the clipboard, and falls back when refused', async () => {
        const write = vi.fn((_text: string) => Promise.resolve());
        Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: write },
            configurable: true,
        });
        const exec = vi.fn(() => true);
        Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
        try {
            const r = render(<ReportSheet data={data} onClose={() => {}} onSent={() => {}} />);
            const shown = r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text');
            r.click(r.button('Copy'));
            await act(async () => {});
            expect(write).toHaveBeenCalledWith(shown?.value);
            expect(exec).not.toHaveBeenCalled();
            write.mockImplementation(() => Promise.reject(new Error('denied')));
            r.click(r.button(/Cop/));
            await act(async () => {});
            expect(exec).toHaveBeenCalledWith('copy');
        } finally {
            Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
        }
    });

    it('REPORTS-04: text left selected for the tester to copy marks nothing, and the text stays as it opened', async () => {
        Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
        const sent = vi.fn();
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={sent} />);
        const before =
            r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text')?.value;
        r.click(r.button('Copy'));
        await act(async () => {});
        expect(sent).not.toHaveBeenCalled();
        /* the records marked meanwhile (another screen) don't rewrite the open sheet */
        r.rerender(
            <ReportSheet
                data={{
                    ...data,
                    problems: data.problems.map(p => ({ ...p, status: 'reported' as const })),
                }}
                onClose={() => {}}
                onSent={sent}
            />,
        );
        expect(r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text')?.value).toBe(
            before,
        );
    });

    it('REPORTS-04: where the copy command is refused too, the text is left selected and the sheet says so', async () => {
        Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={() => {}} />);
        r.click(r.button('Copy'));
        await act(async () => {});
        expect(r.text()).toContain('copy it yourself');
    });

    it('REPORTS-27: once copied, the sheet says to paste it in a message, and only then', async () => {
        const exec = vi.fn(() => true);
        Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={() => {}} />);
        expect(r.text()).not.toContain('Paste it in a message');
        r.click(r.button('Copy'));
        await act(async () => {});
        /* the exact sentence: a service named in it would break it */
        expect(r.container.querySelector('[role="status"]')?.textContent).toBe(
            'Copied. Paste it in a message to the person who asked you to test GameSlate.',
        );
    });

    it('REPORTS-27: a note changed after Copy takes back "Copied", as the clipboard holds the old text', async () => {
        Object.defineProperty(document, 'execCommand', { value: () => true, configurable: true });
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={() => {}} />);
        r.click(r.button('Copy'));
        await act(async () => {});
        expect(r.text()).toContain('Paste it in a message');
        const note = r.container.querySelector<HTMLTextAreaElement>('.problem-note textarea');
        if (!note) throw new Error('no note box');
        typeInto(note, 'and then it crashed');
        expect(r.text()).not.toContain('Paste it in a message');
        expect(r.button('Copy')).toBeDefined();
    });

    it('REPORTS-27: text left selected names the same next step', async () => {
        Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={() => {}} />);
        r.click(r.button('Copy'));
        await act(async () => {});
        expect(r.text()).toContain(
            'copy it yourself, then paste it in a message to the person who asked you to test GameSlate.',
        );
        expect(r.text()).not.toContain('Copied.');
    });

    it('REPORTS-27: Copy comes before Open on GitHub, which is unchanged', () => {
        const r = render(<ReportSheet data={data} onClose={() => {}} onSent={() => {}} />);
        const actions = [...r.container.querySelectorAll('.qr-actions-row .tool-btn')].map(
            b => b.textContent,
        );
        expect(actions).toEqual(['Copy', 'Open on GitHub (sends this text to GitHub)']);
    });
});

describe("a plugin's own words, on the PC's own page only (REPORTS-26)", () => {
    const CANARY = 'CANARY-71b0-SteamTicket';
    const HOSTILE = `${CANARY} <b>bold</b> [link](https://evil.example) <img src=x onerror=alert(1)>`;

    /* the PC answering the list, and its words for the plugin's problem 3 */
    const answer = (url: unknown) =>
        Promise.resolve(
            new Response(
                JSON.stringify(
                    url === '/api/problems/messages'
                        ? { messages: [{ id: 3, text: HOSTILE }] }
                        : data,
                ),
            ),
        );

    it('REPORTS-26: shows them under the plugin\'s problem as plain text, after "The plugin said:"; the report holds none of them', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
        const r = render(<Block onThePc />);
        await act(async () => {});
        expect(fetchSpy.mock.calls.map(c => c[0]).sort()).toEqual([
            '/api/problems',
            '/api/problems/messages',
        ]);
        const [over, threw] = [...r.container.querySelectorAll('li')];
        expect(threw?.querySelector('.problem-said')?.textContent).toBe(
            `The plugin said: “${HOSTILE}”`,
        );
        /* above the status: "goes in the next report" is about the record, not the words */
        expect([...(threw?.children ?? [])].map(c => c.className).slice(-2)).toEqual([
            'problem-said',
            'problem-status',
        ]);
        expect(over?.querySelector('.problem-said')).toBeNull();
        /* text, not markup: no element the words could make */
        expect(threw?.querySelector('b, a, img')).toBeNull();

        r.click(r.button('Report a problem'));
        const shown = r.container.querySelector<HTMLTextAreaElement>('textarea.problem-text');
        expect(shown?.value).toContain('live.js line 12');
        expect(shown?.value).not.toContain('CANARY');
        const link = r.container.querySelector<HTMLAnchorElement>('a.tool-btn')?.href ?? '';
        expect(link).not.toBe('');
        expect(decodeURIComponent(link)).not.toContain('CANARY');
        /* and the clipboard: Copy writes the shown report, none of the words */
        const written = vi.fn((_text: string) => Promise.resolve());
        vi.stubGlobal('isSecureContext', true);
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: written } });
        await act(async () => {
            r.click(r.button('Copy'));
            await Promise.resolve();
        });
        expect(written).toHaveBeenCalledWith(shown?.value);
        expect(written.mock.calls.flat().join('')).not.toContain('CANARY');
        vi.unstubAllGlobals();
    });

    it("REPORTS-26: words the PC couldn't give are said, and the list still shows", async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(globalThis, 'fetch').mockImplementation(url =>
            url === '/api/problems/messages'
                ? Promise.resolve(new Response('{}', { status: 500 }))
                : answer(url),
        );
        const r = render(<Block onThePc />);
        await act(async () => {});
        expect(r.container.querySelectorAll('li')).toHaveLength(2);
        expect(r.text()).toContain("The plugins' own words couldn't be read from the PC.");
        expect(r.text()).not.toContain('The plugin said');
    });

    it("REPORTS-26: words given for a core part's problem are never shown as a plugin's", () => {
        const page: ProblemsResponse = {
            ...data,
            problems: [
                {
                    id: 9,
                    status: 'new',
                    day: '2026-12-19',
                    count: 'once',
                    record: { source: 'page', kind: 'uncaught-error' },
                },
            ],
        };
        const r = render(
            <ProblemsBlock
                data={page}
                error={null}
                words={new Map([[9, 'CANARY']])}
                markReported={() => {}}
            />,
        );
        expect(r.container.querySelector('.problem-said')).toBeNull();
        expect(r.text()).not.toContain('CANARY');
    });

    it("REPORTS-26: a phone or tablet doesn't ask for them, and shows none", async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
        const r = render(<Block onThePc={false} />);
        await act(async () => {});
        expect(fetchSpy.mock.calls.map(c => c[0])).toEqual(['/api/problems']);
        expect(r.text()).not.toContain('The plugin said');
    });
});

describe('REPORTS-25: Details lands on the problem', () => {
    /* attached, so focus moves; the list comes after, as the PC's answer does */
    function landed(problemId: number | null) {
        const scrolled: Element[] = [];
        vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
            scrolled.push(this);
        });
        const focus = { problemId, seq: 1 };
        const block = (d: ProblemsResponse | null) => (
            <ProblemsBlock
                data={d}
                error={null}
                words={NO_WORDS}
                markReported={() => {}}
                focus={focus}
            />
        );
        const r = render(block(null));
        document.body.append(r.container);
        expect(scrolled).toEqual([]);
        r.rerender(block(data));
        const marked = [...r.container.querySelectorAll('li.is-focused')];
        const result = { r, scrolled, marked, active: document.activeElement };
        r.container.remove();
        return result;
    }

    it("marks the problem's row, moves focus to it and brings it into view, once the list is there", () => {
        const { r, scrolled, marked, active } = landed(3);
        const row = r.container.querySelector('#problem-3');
        expect(row).not.toBeNull();
        expect(marked).toEqual([row]);
        expect(active).toBe(row);
        expect(scrolled).toEqual([row]);
    });

    it('brings the list into view when it no longer holds the problem, marking none', () => {
        const { r, scrolled, marked } = landed(99);
        expect(marked).toEqual([]);
        expect(scrolled).toEqual([r.container.querySelector('.about-problems')]);
    });

    it('a second Details reads the list again, and lands on a problem logged since', async () => {
        const logged = { ...data, problems: [{ ...data.problems[1], id: 5 }, ...data.problems] };
        const fetchSpy = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response(JSON.stringify(data)))
            .mockResolvedValueOnce(new Response(JSON.stringify(logged)));
        const r = render(<Block focus={{ problemId: 5, seq: 1 }} />);
        document.body.append(r.container);
        await act(async () => {});
        expect(r.container.querySelector('#problem-5')).toBeNull();
        r.rerender(<Block focus={{ problemId: 5, seq: 2 }} />);
        await act(async () => {});
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        const row = r.container.querySelector('#problem-5');
        expect(row?.classList.contains('is-focused')).toBe(true);
        expect(document.activeElement).toBe(row);
        r.container.remove();
    });

    it("brings the list into view when the PC's log had no id for it", () => {
        const { r, scrolled, marked } = landed(null);
        expect(marked).toEqual([]);
        expect(scrolled).toEqual([r.container.querySelector('.about-problems')]);
    });
});
