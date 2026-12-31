import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';
import ts from 'typescript';
import { createEvaluationContext, type CatalogueMission, type SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { InventoryLayouts } from '../widgets/InventoryLayouts.js';
import { MissionList, TimelineList } from '../widgets/MissionList.js';
import { AskAction } from '../widgets/GuideBits.js';
import { MissionsPanel } from '../panels/MissionsPanel.js';
import { CollectiblesSheet } from '../panels/CollectiblesSheet.js';
import { NudgeCard } from './NudgeCard.js';
import { MapTopBar } from '../map/MapChrome.js';
import { MapPlaceholder } from '../panels/ShellChrome.js';
import { SpotPopover } from '../map/SpotPopover.js';
import { packData, pin, state } from '../testing/fixtures.js';
import type { NudgeCardState } from '../map/map-types.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { AiReadyContext, aiAsk, aiReady } from './canAsk.js';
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
            guide={stubGuide()}
        />
    );
};

const OPEN_NUDGE: NudgeCardState = {
    title: 'Nudge',
    text: 'Go on.',
    loading: false,
    tier: 1,
    actions: [],
};
const noMapPage = (nudgeCard: NudgeCardState | null) => (
    <MapPlaceholder
        locationTitle="Forest"
        locationLabel="Forest"
        hasGame
        phase="in_stage"
        mapStatus="ready"
        mapBuild="not-offered"
        mapsJob={null}
        nudgeCard={nudgeCard}
        onNudge={noop}
    />
);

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
                nav={{ onOpenList: () => undefined, canOpenList: () => false, onBack: undefined }}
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
        words: /Continue in Chat|Where next\?|Clearer direction/,
    },
    {
        site: 'the Map: Nudge',
        page: () => (
            <MapTopBar
                floors={[]}
                activeFloorId="f1"
                onSelectFloor={noop}
                noteActive={false}
                onNote={noop}
                nudgeActive={false}
                onNudge={noop}
                place={{ title: 'Town' }}
                optionsOpen={false}
                onToggleOptions={noop}
            />
        ),
        words: /^Nudge$/,
    },
    {
        site: 'a place with no map: Nudge',
        page: () => noMapPage(null),
        words: /^Nudge$/,
    },
    {
        site: 'a place with no map: an open nudge, Clearer direction',
        page: () => noMapPage(OPEN_NUDGE),
        words: /^Clearer direction$/,
    },
];

function drawn(c: Asking, around: (page: ReactElement) => ReactElement) {
    const r = render(around(underSpoilers(c.page(), all())));
    c.open?.(r);
    return [...r.container.querySelectorAll('button')].filter(b => c.words.test(b.textContent));
}

describe('CHAT-13: a button that only asks the chat needs an AI', () => {
    /* everything Chat checks before it can answer, as far as it is known when a page is drawn */
    const keyed = { ...settingsForKind('anthropic', 'host'), apiKey: 'sk-x' };
    const limited = { ...keyed, tokensPerDay: 100000 };
    const own = { ...settingsForKind('local', '192.168.1.5'), model: 'llama3' };
    const remote = { ...own, baseUrl: 'http://203.0.113.9:11434' };
    const lan = { host: '192.168.1.5', origin: 'http://192.168.1.5:3000' };
    const https = { host: '192.168.1.5', origin: 'https://mabel.example' };

    it.each([
        ['no key', settingsForKind('anthropic', 'host'), lan, false],
        ['a key, but no usage limit where one is needed (SETTINGS-36)', keyed, lan, false],
        ['a key and a limit', limited, lan, true],
        ['a server on the own network, which needs no limit', own, lan, true],
        ['an http server from an https page (PAIRING-38)', own, https, false],
        ['an http server from a plain page', own, lan, true],
        ['a server of another network with no limit', remote, lan, false],
    ])('asks the chat to be answerable with %s: %s', (_what, settings, page, ready) => {
        expect(aiReady(settings, page)).toBe(ready);
    });

    it('splits what Chat\u2019s own panel tells apart: set up, limit needed, unreachable', () => {
        expect(aiAsk(keyed, lan)).toMatchObject({ setUp: true, needsLimit: true, ready: false });
        expect(aiAsk(settingsForKind('anthropic', 'host'), lan)).toMatchObject({
            setUp: false,
            needsLimit: false,
        });
        expect(aiAsk(own, https)).toMatchObject({ setUp: true, unreachable: true, ready: false });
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

    it('leaves a way to close a nudge that was open when the AI went, on a place with no map', () => {
        const r = render(
            <AiReadyContext.Provider value={false}>
                {noMapPage(OPEN_NUDGE)}
            </AiReadyContext.Provider>,
        );
        const words = [...r.container.querySelectorAll('button')].map(b => b.textContent);
        expect(words).toEqual(['Hide Nudge']);
    });
});

/* A new asking button anywhere would be drawn for everyone. So every element that does something on
 * a tap by one of the chat-asking callbacks must be drawn inside <AskOnly>, or in a function that
 * calls useCanAsk: checked per element, not per file. Chat's own panel is the one place that asks. */
const ASKING_HANDLER =
    /\b(onAsk|askCompanion|onContinueNudgeInChat|onAskAiAboutSpot|askAiAboutSpot|onNudge|onUpgradeNudge|onRequestNudge|guide\.ask)\b/;
const CHATS_OWN = ['panels/ChatPanel.tsx'];

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) return sources(file);
        return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [file] : [];
    });
}

/** The elements of a source that run a chat-asking callback on a tap, each with whether it is gated. */
function askingElements(text: string): Array<{ line: number; gated: boolean }> {
    const file = ts.createSourceFile(
        'x.tsx',
        text,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
    );
    const found: Array<{ line: number; gated: boolean }> = [];
    const gatedBy = (node: ts.Node): boolean => {
        for (let up = node.parent; up; up = up.parent) {
            if (ts.isJsxElement(up) && up.openingElement.tagName.getText() === 'AskOnly')
                return true;
            if (ts.isFunctionLike(up) && /\buseCanAsk\(/.test(up.getText())) return true;
        }
        return false;
    };
    const visit = (node: ts.Node) => {
        const opening = ts.isJsxSelfClosingElement(node)
            ? node
            : ts.isJsxElement(node)
              ? node.openingElement
              : undefined;
        const click = opening?.attributes.properties.find(
            p => ts.isJsxAttribute(p) && p.name.getText() === 'onClick',
        );
        if (opening && click && ASKING_HANDLER.test(click.getText()))
            found.push({
                line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1,
                gated: gatedBy(node),
            });
        ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
}

describe('CHAT-13: every button that asks the chat is gated, one by one', () => {
    const webSrc = path.resolve(__dirname, '..');
    const files = sources(webSrc).filter(f => !CHATS_OWN.includes(path.relative(webSrc, f)));

    it('finds the buttons above (the scan sees what the list names)', () => {
        const names = files
            .filter(f => askingElements(readFileSync(f, 'utf8')).length > 0)
            .map(f => path.basename(f));
        for (const n of [
            'AskGuideButton.tsx',
            'GuideBits.tsx',
            'ChecklistRow.tsx',
            'SpotPopover.tsx',
            'NudgeCard.tsx',
        ])
            expect(names, n).toContain(n);
    });

    it.each(files.map(f => [path.relative(webSrc, f), f]))(
        '%s: no ungated asking button',
        (_n, f) => {
            const ungated = askingElements(readFileSync(String(f), 'utf8')).filter(e => !e.gated);
            expect(ungated.map(e => `line ${e.line}`)).toEqual([]);
        },
    );

    it('scans the manual\u2019s pages too (REFMAN-51)', () => {
        const names = files.map(f => path.relative(webSrc, f));
        for (const n of ['manual/AskThis.tsx', 'manual/ItemsPage.tsx', 'widgets/PictureGrid.tsx'])
            expect(names, n).toContain(n);
    });

    it('REFMAN-51: a manual card\u2019s asking row is drawn inside AskOnly', () => {
        const text = readFileSync(path.join(webSrc, 'manual/AskThis.tsx'), 'utf8');
        expect(text).toMatch(/<AskOnly>[\s\S]*className="guide-acts"[\s\S]*<\/AskOnly>/);
    });

    it('sees an ungated button, and a gated one', () => {
        const bare = `const A = () => <button onClick={() => onAsk('x')}>Ask</button>;`;
        const wrapped = `const A = () => <AskOnly><button onClick={() => onAsk('x')}>Ask</button></AskOnly>;`;
        const hooked = `function A() { const can = useCanAsk(); return can && <button onClick={askCompanion}>Ask</button>; }`;
        const other = `const A = () => <button onClick={() => close()}>Close</button>;`;
        expect(askingElements(bare).map(e => e.gated)).toEqual([false]);
        expect(askingElements(wrapped).map(e => e.gated)).toEqual([true]);
        expect(askingElements(hooked).map(e => e.gated)).toEqual([true]);
        expect(askingElements(other)).toEqual([]);
    });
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

describe('CHAT-13: the decision follows the AI with no reload (the app feeds it: App.test.tsx)', () => {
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
