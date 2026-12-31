import { describe, expect, it } from 'vitest';
import { settingsForKind } from './ai/ai-settings.js';
import { AskOnly } from './chat/canAsk.js';
import type { AppModel } from './hooks/useAppModel.js';
import type { PanelId } from './settings/appConfig.js';
import { render } from './testing/render.js';
import { PageContexts } from './PageContexts.js';

/* only what PageContexts reads of the model; the providers it feeds are not read here */
function model(over: { apiKey: string; panels: PanelId[] }): AppModel {
    const partial = {
        prefs: {
            llmSettings: {
                ...settingsForKind('anthropic', 'pc.local'),
                apiKey: over.apiKey,
                model: 'a-model',
                tokensPerDay: 100_000,
            },
        },
        nav: { enabledPanels: over.panels },
    };
    return partial as unknown as AppModel;
}

const drawn = (m: AppModel) =>
    render(
        <PageContexts m={m}>
            <AskOnly>
                <button type="button">Ask Guide</button>
            </AskOnly>
        </PageContexts>,
    ).button('Ask Guide') !== undefined;

describe('asking buttons follow the Chat tab (SETTINGS-868)', () => {
    it('SETTINGS-868: drawn with an AI set up and Chat shown', () => {
        expect(drawn(model({ apiKey: 'k', panels: ['map', 'chat'] }))).toBe(true);
    });

    it('SETTINGS-868: not drawn while Chat is hidden, an AI set up or not', () => {
        expect(drawn(model({ apiKey: 'k', panels: ['map'] }))).toBe(false);
        expect(drawn(model({ apiKey: '', panels: ['map'] }))).toBe(false);
    });
});
