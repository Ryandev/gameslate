import type { GameState, PinCategory } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { pin, state } from '../testing/fixtures.js';
import { SpotPopover, type SpotPopoverProps } from './SpotPopover.js';

/* The card of a pin the game has ticked: "Mark route" stays for a category that is still a place. */
const categories: PinCategory[] = [
    { id: 'doors', label: 'Doors', shownByDefault: true, stillAPlace: true },
    { id: 'chests', label: 'Chests', shownByDefault: true, doneWord: 'Collected' },
];

function card(category: string, manual: string[] = [], alsoByGame = false) {
    const landmark = pin('blue_door', {
        category,
        ...(manual.length > 0 && !alsoByGame ? {} : { collectedBy: { flag: 'opened' } }),
    });
    const props: SpotPopoverProps = {
        spotCard: {
            payload: { title: 'Blue door', tier1: 'A blue door.', landmark },
            step2Open: false,
            aiLoading: false,
            aiReply: null,
        },
        setSpotCard: vi.fn(),
        setNoteDraft: vi.fn(),
        noteTitleInputRef: { current: null },
        gameState: state({ locationId: 'town', flags: { opened: true } }),
        manualDoneForGame: new Set(manual),
        pinRules: [],
        pinCategories: categories,
        resolvePin: () => undefined,
        onOpenPin: vi.fn(),
        onAskAiAboutSpot: vi.fn(),
        onContinueNudgeInChat: vi.fn(),
        onDeleteCustomPin: vi.fn(),
        onPlotRouteToLandmark: vi.fn(),
        onTogglePinDone: vi.fn(),
        onTriggerWayfind: vi.fn(),
    };
    return { props, ...render(<SpotPopover {...props} />) };
}

const flushAsks = () => new Promise(resolve => setTimeout(resolve, 0));

describe('SpotPopover', () => {
    it('CHAT-30: Ask AI’s answer says a note was left out', async () => {
        const metaNote = '1 note was not sent: it looks like it holds a key';
        const { props, button, click } = card('doors');
        const answer = { text: 'Push it.', actions: [], metaNote };
        vi.mocked(props.onAskAiAboutSpot).mockResolvedValue(answer);
        click(button('Ask AI'));
        await flushAsks();
        /* the card as the answer leaves it, drawn */
        const updates = vi.mocked(props.setSpotCard).mock.calls.map(([u]) => u);
        const after = updates.reduce<SpotPopoverProps['spotCard'] | null>(
            (now, u) => (typeof u === 'function' ? u(now) : u),
            props.spotCard,
        );
        if (!after) throw new Error('the card closed');
        const drawn = render(<SpotPopover {...props} spotCard={after} />);
        expect(drawn.text()).toContain('Push it.');
        expect(drawn.text()).toContain(metaNote);
    });

    it('MAP-62: a ticked pin of a still-a-place category says its word and keeps Mark route', () => {
        const { text, button, click, props } = card('doors');
        expect(text()).toContain('Opened');
        expect(button('Mark as done')).toBeUndefined();
        click(button('Mark route'));
        expect(props.onPlotRouteToLandmark).toHaveBeenCalledWith(props.spotCard.payload.landmark);
    });
    it('MAP-62: a ticked pin of another category offers no route, as before', () => {
        const { text, button } = card('chests');
        expect(text()).toContain('Collected');
        expect(button('Mark route')).toBeUndefined();
    });
    it('MAP-190: a pin the player ticked and the game later ticked says Done, with no route', () => {
        const { text, button } = card('doors', ['town:blue_door'], true);
        expect(text()).toContain('Done');
        expect(text()).not.toContain('Opened');
        expect(button('Mark route')).toBeUndefined();
        expect(button('Mark uncollected')).toBeDefined();
    });
    it('MAP-62: a pin of the category the player ticked by hand is Done and offers no route', () => {
        const { text, button } = card('doors', ['town:blue_door']);
        expect(text()).toContain('Done');
        expect(button('Mark route')).toBeUndefined();
    });
});

describe('SpotPopover live people (MAP-657)', () => {
    const carried = pin('carrier', { kind: 'npc', label: 'Carried part' });
    const open = (npcs: NonNullable<GameState['npcs']>, landmark: typeof carried) => {
        const { props } = card('doors');
        const next: SpotPopoverProps = {
            ...props,
            gameState: state({ locationId: 'town', npcs }),
            spotCard: {
                ...props.spotCard,
                payload: { title: landmark.label, tier1: '', landmark },
            },
        };
        return render(<SpotPopover {...next} />);
    };
    it('MAP-657: a live person offers no Mark as done; a registry pin of the same kind does', () => {
        const live = open([{ id: 'carrier', label: 'Carried part', x: 0, y: 0, z: 0 }], carried);
        expect(live.button('Mark as done')).toBeUndefined();
        const fixed = open([], carried);
        expect(fixed.button('Mark as done')).toBeDefined();
    });
    it('MAP-652: a card with no line draws no empty paragraph', () => {
        const live = open([], carried);
        expect(live.container.querySelector('.spot-hint-copy')).toBeNull();
    });
});

describe('SpotPopover actors (MAP-386)', () => {
    it('MAP-386: a boss pin of two bosses shows both tips on one card', () => {
        const { props } = card('bosses');
        const r = render(
            underSpoilers(
                <SpotPopover
                    {...props}
                    actors={[
                        { key: 'slogra', facts: { tip: 'Shoot the spear.' }, picture: null },
                        { key: 'gaibon', facts: { tip: 'Duck the fireballs.' }, picture: null },
                    ]}
                />,
                scopeAt('all'),
            ),
        );
        expect(r.text()).toContain('Shoot the spear.');
        expect(r.text()).toContain('Duck the fireballs.');
    });
});
