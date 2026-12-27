import { describe, expect, it } from 'vitest';
import { checkQrButton } from '../tools/ui-check-qr.mjs';
import { openReportDialog } from '../tools/ui-check-reports.mjs';

/* A page that records what is pressed; `opensOnPress` is the press of Report a problem that opens
 * the sheet (an earlier one is taken away with the block it opened). */
function aboutPage(opensOnPress: number) {
    const log: string[] = [];
    let presses = 0;
    const locator = (selector: string): unknown => {
        const self = {
            selector,
            first: () => self,
            count: () => Promise.resolve(0),
            click: () => Promise.resolve(void log.push(`click ${selector}`)),
            waitFor: () => Promise.resolve(void log.push(`wait ${selector}`)),
        };
        return self;
    };
    const button = {
        scrollIntoViewIfNeeded: () => Promise.resolve(),
        click: () => Promise.resolve(void ((presses += 1), log.push('press Report a problem'))),
    };
    const sheet = {
        waitFor: () =>
            presses >= opensOnPress ? Promise.resolve() : Promise.reject(new Error('no sheet')),
    };
    return {
        log,
        page: {
            locator: (s: string) => {
                const l = locator(s) as { getByRole?: unknown };
                l.getByRole = () => button;
                return l;
            },
            getByRole: () => sheet,
        },
    };
}

describe('Report a problem, opened by the checks (REPORTS-01)', () => {
    it('is pressed again when the first press is taken away with the block it opened', async () => {
        const { log, page } = aboutPage(3);
        await openReportDialog(page);
        expect(log.filter(l => l === 'press Report a problem')).toHaveLength(3);
    });

    it('presses once when the sheet opens', async () => {
        const { log, page } = aboutPage(1);
        await openReportDialog(page);
        expect(log.filter(l => l === 'press Report a problem')).toHaveLength(1);
    });
});

describe('the camera button check (SETTINGS-80, 82)', () => {
    it("goes to Plugins' list first, where Add plugin is, and measures there", async () => {
        const log: string[] = [];
        const locator = (selector: string): unknown => {
            const self = {
                first: () => self,
                nth: () => self,
                count: () => Promise.resolve(0),
                click: () => Promise.resolve(void log.push(`click ${selector}`)),
                waitFor: () => Promise.resolve(void log.push(`wait ${selector}`)),
            };
            return self;
        };
        const page = {
            locator,
            evaluate: (_fn: unknown) =>
                Promise.resolve(
                    log.includes('click .settings-row[data-page="plugins"]')
                        ? { kind: 'list', names: ['A'] }
                        : null,
                ),
            waitForTimeout: () => Promise.resolve(),
        };
        const said: string[] = [];
        await checkQrButton(page, 'g', (_g, ok, message) => void (ok || said.push(message))).catch(
            () => undefined,
        );
        expect(log).toContain('click .settings-row[data-page="plugins"]');
    });
});
