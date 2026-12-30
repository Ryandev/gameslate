import { describe, expect, it } from 'vitest';
import type { ProblemsResponse, ProblemView } from '@gameslate/sdk';
import {
    buildReport,
    ISSUE_URL,
    issueLink,
    MAX_LINK_CHARS,
    problemWords,
    reportable,
} from './problem-report.js';

const pluginView = (
    id: number,
    line: number,
    status: ProblemView['status'] = 'new',
): ProblemView => ({
    id,
    status,
    record: {
        source: 'plugin',
        plugin: { id: 'ps1', version: '0.3.4', sdkApi: 5 },
        problem: { kind: 'threw', gameId: 'sotn', buildId: 'SLUS-00067', line },
    },
});
const pageView = (id: number): ProblemView => ({
    id,
    status: 'new',
    record: {
        source: 'page',
        kind: 'uncaught-error',
        at: { file: 'packages/web/src/App.tsx', line: 9 },
    },
    day: '2026-12-17',
    count: 'several',
});

const pc = (problems: ProblemView[]): ProblemsResponse => ({
    coreVersion: '2.3.0',
    os: 'win32 x64',
    problems,
});

describe('the problem report', () => {
    it("REPORTS-02: the link is GameSlate's own new-issue page, its body the shown text byte for byte", () => {
        const report = buildReport(
            pc([pluginView(1, 40), pageView(2)]),
            'Map froze & ?title=x',
            '2.3.0',
        );
        const link = issueLink(report);
        expect(link?.startsWith(`${ISSUE_URL}?`)).toBe(true);
        expect(ISSUE_URL).toBe('https://github.com/Ryandev/gameslate/issues/new');
        const params = new URL(link ?? '').searchParams;
        expect(params.get('body')).toBe(report.text);
        expect(params.get('title')).toBe('Problem report from GameSlate 2.3.0');
        /* the note can't add GitHub's own parameters */
        expect([...params.keys()].sort()).toEqual(['body', 'title']);
        expect(report.text).toContain('Map froze & ?title=x');
        expect(report.text).toContain('fault: plugin');
        expect(report.text).toContain('fault: core');
        expect(report.text).toContain('last 2026-12-17, several times');
    });

    it('REPORTS-03: a report over the link limit gets no link, and its text is whole', () => {
        const note = 'x'.repeat(1900);
        const many = Array.from({ length: 60 }, (_, i) => pluginView(i + 1, i + 1));
        const report = buildReport(pc(many), note, '2.3.0');
        expect(issueLink(report)).toBeNull();
        expect(report.text).toContain(note);
        expect(report.text.match(/fault: plugin/g)).toHaveLength(60);
        expect(issueLink(buildReport(pc([]), '', '2.3.0'))?.length).toBeLessThan(MAX_LINK_CHARS);
    });

    it('REPORTS-13: only records still to report go in, and the report names which they are', () => {
        const report = buildReport(
            pc([pluginView(1, 1), pluginView(2, 2, 'reported'), pluginView(3, 3, 'over-cap')]),
            '',
            '2.3.0',
        );
        expect(report.ids).toEqual([1]);
        expect(report.text.match(/fault:/g)).toHaveLength(1);
    });

    it('REPORTS-21: records go in by their content, not by when, and no id is in the text', () => {
        const a = [pluginView(707, 30), pageView(808), pluginView(909, 10)];
        const b = [pluginView(101, 10), pluginView(102, 30), pageView(103)];
        const ra = buildReport(pc(a), '', '2.3.0');
        const rb = buildReport(pc(b), '', '2.3.0');
        expect(ra.text).toBe(rb.text);
        expect(ra.text).not.toMatch(/\b(707|808|909|101|102|103)\b/);
        expect(reportable(a).map(v => v.id)).toEqual([808, 909, 707]);
    });

    it('REPORTS-01: a PC not reached is records not read, never none', () => {
        const text = buildReport(null, '', '2.3.0').text;
        expect(text).toContain("- not read: the PC wasn't reached");
        expect(text).not.toContain('- none');
        expect(buildReport(pc([]), '', '2.3.0').text).toContain('- none');
    });

    it("REPORTS-08: a plugin's line in the report holds no day and no count", () => {
        const text = buildReport(pc([pluginView(1, 40)]), '', '2.3.0').text;
        expect(text).toContain('live.js line 40');
        expect(text).not.toMatch(/once|several|2026-/);
    });
});

describe('a Map the device could not draw, in a report', () => {
    it('REPORTS-56: says what the device refused, in words', () => {
        expect(
            problemWords({ source: 'page', kind: 'map-not-drawn', reason: 'upload-refused' }),
        ).toBe("The Map couldn't be drawn: the device refused the Map's picture");
    });
});
