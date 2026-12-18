import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProblemsResponse } from '@gameslate/sdk';
import { render } from '../testing/render.js';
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

/* the block as About draws it, with the PC's list fetched */
function Block() {
    const problems = useProblems();
    return <ProblemsBlock {...problems} />;
}

describe('Report a problem', () => {
    it('REPORTS-06: lists the recorded problems with what, where and whether they were reported', () => {
        const r = render(<ProblemsBlock data={data} error={null} markReported={() => {}} />);
        const rows = [...r.container.querySelectorAll('li')].map(li => li.textContent);
        expect(rows).toEqual([
            'Plugin ps1: it ran past its time budgetps1 · sotnleft out: enough of these went in already',
            'Plugin ps1: its code threw an errorps1 · sotngoes in the next report',
        ]);
    });

    it("REPORTS-06: before the PC answers, or when it can't be read, the list never says none", () => {
        const reading = render(<ProblemsBlock data={null} error={null} markReported={() => {}} />);
        expect(reading.text()).toContain("Reading the PC's list");
        expect(reading.text()).not.toContain('None recorded');
        const failed = render(
            <ProblemsBlock
                data={null}
                error="The PC's problem list couldn't be read."
                markReported={() => {}}
            />,
        );
        expect(failed.text()).not.toContain('None recorded');
        const empty = render(
            <ProblemsBlock data={{ ...data, problems: [] }} error={null} markReported={() => {}} />,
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
