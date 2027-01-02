import type { GameState, Walkthrough as WalkthroughData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';

const guide: GuideContext = {
    iconFor: () => null,
    iconSrc: () => null,
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => 'Somewhere',
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
};

const story: WalkthroughData = {
    chapters: [
        {
            id: 'first',
            title: 'First',
            steps: [
                {
                    id: 'gate',
                    title: 'Open the gate',
                    text: 'Push.',
                    done: { flag: 'gate' },
                    needs: ['key', 'rope'],
                },
                {
                    id: 'bridge',
                    title: 'Cross the bridge',
                    text: 'Walk.',
                    done: { flag: 'bridge' },
                    needs: ['rope'],
                },
            ],
        },
        {
            id: 'second',
            title: 'Second',
            steps: [
                {
                    id: 'tower',
                    title: 'Climb the tower',
                    text: 'Up.',
                    done: { flag: 'tower' },
                    needs: ['key', 'rope'],
                },
            ],
        },
    ],
};

type View = ReturnType<typeof show>;

function show(save: GameState) {
    return render(
        underSpoilers(
            <Walkthrough
                walkthrough={story}
                state={save}
                ctx={{}}
                guide={guide}
                shuffling="plain"
            />,
            scopeAt('all', { state: save }),
        ),
    );
}

const titleOf = (row: Element) => row.querySelector('.guide-entry-title')?.textContent;

const stepRow = (view: View, title: string) =>
    [...view.container.querySelectorAll('.guide-step')].find(row => titleOf(row) === title);

/* the finished chapter is opened, then the step, as a player taps them */
function openStep(view: View, title: string) {
    const chapterHead = [...view.container.querySelectorAll<HTMLElement>('.ref-acc-head')].find(
        head => head.textContent?.includes('First'),
    );
    view.click(chapterHead);
    view.click(stepRow(view, title)?.querySelector<HTMLElement>('.guide-entry-head') ?? undefined);
}

const needNames = (view: View, title: string) =>
    [...(stepRow(view, title)?.querySelectorAll('.guide-need') ?? [])].map(
        need => need.textContent,
    );

const held = state({
    inventory: ['key'],
    flags: { gate: true, bridge: true, tower: false },
});

describe('a finished step lists only the needs the player holds now (MISSIONS-78)', () => {
    it('MISSIONS-78: a finished step names the needs held, and leaves out one never met', () => {
        const view = show(held);
        openStep(view, 'Open the gate');
        expect(needNames(view, 'Open the gate')).toEqual(['key']);
        expect(view.container.querySelector('.guide-need.is-done')?.textContent).toBe('key');
    });

    it('MISSIONS-78: a finished step with none held has no Needs line at all', () => {
        const view = show(held);
        openStep(view, 'Cross the bridge');
        const step = stepRow(view, 'Cross the bridge');
        expect(step?.querySelector('.guide-entry-body')).not.toBeNull();
        expect(step?.querySelector('.guide-needs')).toBeNull();
        expect(step?.querySelector('.guide-needs-lbl')).toBeNull();
    });

    it('MISSIONS-78: a step not done still lists every need, held or not (the Next card too)', () => {
        const view = show(held);
        const next = [...view.container.querySelectorAll('.guide-next .guide-need')];
        expect(next.map(need => need.textContent)).toEqual(['key', 'rope']);
    });
});
