import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';
import { createEvaluationContext, type CatalogueMission, type SpoilerLevel } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
import { InventoryLayouts } from '../widgets/InventoryLayouts.js';
import { MissionList, TimelineList } from '../widgets/MissionList.js';
import { AskAction } from '../widgets/GuideBits.js';
import { MissionsPanel } from '../panels/MissionsPanel.js';
import { CollectiblesSheet } from '../panels/CollectiblesSheet.js';
import { NudgeCard } from './NudgeCard.js';
import { SpotPopover } from '../map/SpotPopover.js';
import { packData, pin, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { AiReadyContext, aiReady } from './canAsk.js';
import { ChatOffContext } from './chatOff.js';
import { settingsForKind } from '../ai/ai-settings.js';

/*
 * CHAT-13: with no AI set up on the device, or Chat off, no page draws a button that only asks the
 * chat. Every such button is LISTED here, drawn once with an AI and once without.
 */

const noop = () => undefined;
const all = (level: SpoilerLevel = 'all') => scopeAt(level);

const owed: CatalogueMission = {
    id: 'escort',
    title: 'Escort the convoy',
    group: 'main',
    done: { flag: 'escort_done' },
    ask: 'How do I escort the convoy?',
};

/* the card of a pin, with a reply of the AI that has a follow-up button */
function spotCard() {
    return (
        <SpotPopover
            spotCard={{
                payload: {
                    title: 'Blue door',
                    tier1: 'A blue door.',
                    landmark: pin('blue_door'),
                },
                step2Open: false,
                aiLoading: false,
                aiReply: 'Try the key.',
                aiActions: [{ kind: 'followup', id: 'f', label: 'And then?', prompt: 'and then' }],
            }}
            setSpotCard={noop}
            setNoteDraft={noop}
            noteTitleInputRef={{ current: null }}
            gameState={state({ locationId: 'town' })}
            manualDoneForGame={new Set()}
            pinRules={[]}
            pinCategories={[]}
            resolvePin={() => undefined}
            onOpenPin={noop}
            onAskAiAboutSpot={vi.fn()}
            onContinueNudgeInChat={noop}
            onDeleteCustomPin={noop}
            onPlotRouteToLandmark={noop}
            onTogglePinDone={noop}
            onTriggerWayfind={noop}
        />
    );
}

const missionsPanel = () => (
    <MissionsPanel
        titleStrip={null}
        openPanelOptions={null}
        setOpenPanelOptions={noop}
        pack={packData({ missions: [owed] })}
        packLoading={false}
        timelines={[]}
        gameState={state()}
        manifest={null}
        locationTitle="Here"
        contextLabel=""
        options={{
            hideCompletedSideQuests: false,
            showPersonalNotes: false,
            hideFinishedChapters: false,
        }}
        onChangeOptions={noop}
        subTab="main"
        onChangeSubTab={noop}
        activeObjectives={[]}
        pinnableObjectiveIds={new Set()}
        spotlight={null}
        activeTrail={null}
        sendSpotlight={noop}
        askCompanion={() => Promise.resolve()}
        customPins={[]}
        onPlotRouteToLandmark={noop}
        guide={stubGuide()}
    />
);

interface Asking {
    /** where it is drawn */
    site: string;
    /** the page, with the button open when it has to be opened */
    page: () => ReactElement;
    /** taps what opens it, if anything */
    open?: (r: ReturnType<typeof render>) => void;
    /** the button's words */
    words: RegExp;
}

const missionList = () => {
    const s = state();
    const catalogue = packData({ missions: [owed] }).catalogue;
    return (
        <MissionList
            missions={catalogue.missions}
            group="main"
            state={s}
            ctx={createEvaluationContext(catalogue, s)}
            hideDone={false}
            onAsk={noop}
        />
    );
};

const ASKING: readonly Asking[] = [
    { site: 'Missions: an objective', page: missionsPanel, words: /^Ask Guide$/ },
    { site: 'a mission list', page: missionList, words: /^Ask Guide$/ },
    {
        site: 'a timeline entry',
        page: () => (
            <TimelineList
                timeline={{
                    id: 't',
                    title: 'Levels',
                    entries: [
                        { id: 'e', title: 'MAP07', when: 'Best', status: 'partial', ask: 'Left?' },
                    ],
                }}
                onAsk={noop}
            />
        ),
        words: /^Ask Guide$/,
    },
    {
        site: 'Items: a missing item',
        page: () => (
            <InventoryLayouts
                catalogue={
                    packData({
                        items: [{ id: 'sword', label: 'Sword' }],
                        inventoryLayouts: [
                            {
                                kind: 'slotGrid',
                                id: 'pouch',
                                title: 'Pouch',
                                columns: 3,
                                slots: ['sword'],
                            },
                        ],
                    }).catalogue
                }
                state={state({ inventory: [] })}
                iconUrl={() => null}
                onAsk={noop}
                onOpenCounter={noop}
                guide={stubGuide()}
                checklistSets={new Set()}
                hideFound={false}
            />
        ),
        open: r => r.click(r.container.querySelector<HTMLElement>('.mm-mask-slot') ?? undefined),
        words: /^Ask Guide$/,
    },
    {
        site: 'Ref and the walkthrough: Ask about this',
        page: () => <AskAction guide={stubGuide()} prompt="What is this?" />,
        words: /Ask about this/,
    },
    {
        site: 'a collectible: Ask in Chat',
        page: () => (
            <CollectiblesSheet
                set={{ id: 'jars', title: 'Jars', noun: 'jar' }}
                entries={[{ id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' } }]}
                gameState={state({ flags: { gone: false } })}
                manifest={null}
                locationTitle="Here"
                hintTier={1}
                chatEnabled={false}
                collectiblePin={() => null}
                onSetWaypoint={noop}
                onShowChat={noop}
                askCompanion={() => Promise.resolve()}
                hideFound={false}
                onClose={noop}
                catalogue={packData().catalogue}
                guide={stubGuide()}
                iconUrl={() => null}
                onShowCells={noop}
            />
        ),
        open: r => {
            r.click(r.button('All'));
            r.click(r.button('Not yet'));
        },
        words: /Ask in Chat/,
    },
    { site: 'the Map: a pin card, Ask AI', page: spotCard, words: /^Ask AI$/ },
    {
        site: 'the Map: a pin card reply, a follow-up',
        page: spotCard,
        words: /^And then\?$/,
    },
    {
        site: 'the Map: the Nudge card, Carry On in Chat',
        page: () => (
            <NudgeCard
                card={{
                    title: 'Nudge',
                    text: 'Go on.',
                    loading: false,
                    tier: 1,
                    actions: [{ kind: 'followup', id: 'a', label: 'Where next?', prompt: 'next' }],
                }}
                trail={null}
                position={null}
                unitsPerMeter={undefined}
                onTriggerWayfind={noop}
                onContinueNudgeInChat={noop}
                onUpgradeNudge={noop}
                onDismissNudgeCard={noop}
            />
        ),
        words: /Continue in Chat|Where next\?/,
    },
];

function drawn(c: Asking, around: (page: ReactElement) => ReactElement) {
    const r = render(around(underSpoilers(c.page(), all())));
    c.open?.(r);
    return [...r.container.querySelectorAll('button')].filter(b => c.words.test(b.textContent));
}

describe('CHAT-13: a button that only asks the chat needs an AI', () => {
    it('knows an AI from none: the settings Chat itself asks', () => {
        expect(aiReady(settingsForKind('anthropic', 'host'))).toBe(false);
        expect(aiReady({ ...settingsForKind('anthropic', 'host'), apiKey: 'sk-x' })).toBe(true);
    });

    it.each(ASKING)('draws $site with an AI set up', c => {
        expect(drawn(c, p => p).length).toBeGreaterThan(0);
    });

    it.each(ASKING)('draws no $site with no AI set up', c => {
        expect(
            drawn(c, p => <AiReadyContext.Provider value={false}>{p}</AiReadyContext.Provider>),
        ).toHaveLength(0);
    });

    it.each(ASKING)('draws no $site with Chat off', c => {
        expect(
            drawn(c, p => (
                <ChatOffContext.Provider value="Chat is off.">{p}</ChatOffContext.Provider>
            )),
        ).toHaveLength(0);
    });
});

/* A new asking button in a new file would be drawn for everyone: any file that draws one by the
 * marks below must read the one decision, or be listed above. */
const MARKS = /bomber-ask-btn|Ask about this|'Ask AI'|Ask in Chat|Carry On in Chat|is-chat-jump/;

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) return name === 'manual' ? [] : sources(file);
        return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [file] : [];
    });
}

describe('CHAT-13: every file that draws an asking button reads the decision', () => {
    const webSrc = path.resolve(__dirname, '..');
    const drawing = sources(webSrc).filter(
        f => f.endsWith('.tsx') && MARKS.test(readFileSync(f, 'utf8')),
    );

    it('finds the files above', () => {
        const names = drawing.map(f => path.basename(f));
        for (const n of [
            'AskGuideButton.tsx',
            'GuideBits.tsx',
            'ChecklistRow.tsx',
            'SpotPopover.tsx',
            'NudgeCard.tsx',
        ])
            expect(names, n).toContain(n);
    });

    it.each(drawing.map(f => [path.relative(webSrc, f), f]))(
        '%s reads useCanAsk or AskOnly',
        (_n, f) => {
            expect(readFileSync(String(f), 'utf8')).toMatch(/\b(useCanAsk|AskOnly)\b/);
        },
    );
});

describe('CHAT-13: the room a hidden button leaves closes up', () => {
    const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');

    it.each([
        '.guide-acts',
        '.bomber-actions',
        '.reply-actions',
        '.spot-actions',
        '.nudge-suggestions-stack',
    ])('hides %s when nothing is left in it', row => {
        const rule = /([^{}]*\.guide-acts:empty[^{}]*)\{([^}]*)\}/.exec(css);
        expect(rule?.[2]).toContain('display: none');
        expect(rule?.[1]).toContain(`${row}:empty`);
    });

    it('draws no row at all for an item\u2019s Ask Guide with no AI', () => {
        const item = ASKING.find(a => a.site.startsWith('Items'));
        if (!item) throw new Error('the Items case is listed above');
        const r = render(
            <AiReadyContext.Provider value={false}>
                {underSpoilers(item.page(), all())}
            </AiReadyContext.Provider>,
        );
        item.open?.(r);
        expect(r.container.querySelector('.bomber-actions')).toBeNull();
    });
});

describe('CHAT-13: the app feeds the decision once, and it follows the AI with no reload', () => {
    it('gives the page its AI from the device settings', () => {
        const read = (f: string) => readFileSync(path.resolve(__dirname, f), 'utf8');
        expect(read('../App.tsx')).toMatch(/<PageContexts m=\{m\}>/);
        expect(read('../PageContexts.tsx')).toMatch(
            /AiReadyContext\.Provider value=\{aiReady\(m\.prefs\.llmSettings\)\}/,
        );
    });

    it('draws the button the moment an AI is set up, and drops it when it is removed', () => {
        const asking = ASKING.find(a => a.site.startsWith('Ref'));
        if (!asking) throw new Error('the Ref case is listed above');
        const page = (ready: boolean) => (
            <AiReadyContext.Provider value={ready}>{asking.page()}</AiReadyContext.Provider>
        );
        const r = render(page(false));
        expect(r.button(/Ask about this/)).toBeUndefined();
        r.rerender(page(true));
        expect(r.button(/Ask about this/)).toBeDefined();
        r.rerender(page(false));
        expect(r.button(/Ask about this/)).toBeUndefined();
    });
});
