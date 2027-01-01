import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@mabelguide/sdk';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import { pairingApi } from '../testing/pairing.js';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const job = (over: Partial<JobStatus> = {}): JobStatus => ({
    id: 1,
    gameId: 'game-a',
    folder: 'f',
    state: 'running',
    total: 68,
    done: 41,
    built: 41,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
    ...over,
});

function props(running: JobStatus | null, mayChange = true): SettingsPageProps {
    return {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: true,
        gameId: 'game-a',
        gameTitle: 'Doom',
        connectedClients: 1,
        stayAwakeOn: false,
        stayAwakeHeld: false,
        onToggleStayAwake: () => undefined,
        llmSettings: settingsForKind('anthropic', 'pc.local'),
        onChangeLlmSettings: () => undefined,
        aiUsage: emptyUsage(new Date()),
        onReplyUsage: () => undefined,
        onStartChat: () => undefined,
        chatTabHidden: false,
        tabs: { offered: ['map'], rules: { hidden: [], aiSetUp: true }, onToggle: () => undefined },
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        plugins: pluginsApi({ plugins: [pluginView()], job: running }),
        pairing: pairingApi(mayChange ? {} : { view: { asker: 'unpaired', hasMain: true } }),
        spoilers: {
            gameTitle: 'Doom',
            level: 'left',
            revealed: 0,
            onLevel: () => undefined,
            onHideRevealed: () => undefined,
        },
    };
}

beforeEach(() => {
    window.location.hash = '';
});
afterEach(() => {
    window.location.hash = '';
});

describe('Settings starts with the job (NOTICE-07, 08)', () => {
    it('NOTICE-07: the first row of the home page, above the header card, is the job, a real progressbar', () => {
        const r = render(<SettingsPage {...props(job())} />);
        const first = r.container.querySelector('.settings-page')?.firstElementChild;
        expect(first?.classList).toContain('settings-busy');
        expect(r.text()).toContain('Building maps for Doom');
        expect(r.text()).toContain('41 of 68');
        const bar = first?.querySelector('[role=progressbar]');
        expect(bar?.getAttribute('aria-valuenow')).toBe('60');
        expect(bar?.getAttribute('aria-label')).toBe('Building maps for Doom');
        expect(
            first?.compareDocumentPosition(r.container.querySelector('.settings-head') ?? first),
        ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('NOTICE-07: a gentle build says it goes slowly; before the parts are counted the bar has no value', () => {
        const slow = render(<SettingsPage {...props(job({ gentle: true }))} />);
        expect(slow.text()).toContain('41 of 68, slowly while you play');
        slow.unmount();
        const none = render(<SettingsPage {...props(job({ total: 0, done: 0 }))} />);
        expect(
            none.container.querySelector('[role=progressbar]')?.hasAttribute('aria-valuenow'),
        ).toBe(false);
    });

    it('NOTICE-07: no job, a job that failed or was cancelled: no row', () => {
        for (const j of [null, job({ state: 'failed' }), job({ state: 'cancelled' })]) {
            const r = render(<SettingsPage {...props(j)} />);
            expect(r.container.querySelector('.settings-busy')).toBeNull();
            r.unmount();
        }
    });

    it('NOTICE-10: a screen that may not change things sees the row too', () => {
        const r = render(<SettingsPage {...props(job(), false)} />);
        expect(r.container.querySelector('.settings-busy [role=progressbar]')).not.toBeNull();
    });

    it('SETTINGS-550: the row opens the page of the game being built, in Games, where its maps are', async () => {
        const r = render(<SettingsPage {...props(job())} />);
        await act(async () => {
            r.click(r.container.querySelector<HTMLElement>('.settings-busy a') ?? undefined);
            await new Promise(done => setTimeout(done, 0));
        });
        expect(window.location.hash).toBe('#settings/games/game-a');
        expect(r.container.querySelector('.game-page')).not.toBeNull();
        expect(r.container.querySelector('#game-maps-title')?.textContent).toBe('Maps');
        vi.restoreAllMocks();
    });

    it('SETTINGS-551: the row is a real link to that address', () => {
        const r = render(<SettingsPage {...props(job())} />);
        const link = r.container.querySelector<HTMLAnchorElement>('.settings-busy a');
        expect(link?.getAttribute('href')).toBe('#settings/games/game-a');
    });

    it('SETTINGS-552: a job for a game no plugin lists opens the Games list, not a page that is not there', () => {
        const r = render(<SettingsPage {...props(job({ gameId: 'nobody-lists-me' }))} />);
        const link = r.container.querySelector<HTMLAnchorElement>('.settings-busy a');
        expect(link?.getAttribute('href')).toBe('#settings/games');
    });
});
