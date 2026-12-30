import type { EnemyActor, GameState } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { useGameGaveHealth } from '../hooks/useGameGaveHealth.js';
import { cellMap, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { renderHook } from '../testing/renderHook.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { EnemyCardBar } from './EnemyCardBar.js';

/* MAP-376: what MAP-344 learns, it learns where the state arrives, card open or not. */

const LINE = "Its health shows once you're near it";
const cells = cellMap([], ['a', 'b']);
const spot = {
    payload: {
        title: 'Dracula',
        tier1: 'An enemy.',
        landmark: {
            id: 'e1',
            label: 'Dracula',
            world: [10, 0, 10] as [number, number, number],
            kind: 'enemy' as const,
        },
    },
    step2Open: false,
    aiLoading: false,
    aiReply: null,
};
const zombie = (health: EnemyActor['health']): EnemyActor => ({
    id: 'other',
    label: 'Zombie',
    x: 10,
    y: 0,
    z: 10,
    health,
});

/* the Map panel: it holds the state, and opens a card only when `open` */
function Panel({
    gameId,
    gameState,
    open,
}: {
    gameId: string | null;
    gameState: GameState;
    open: boolean;
}) {
    const givesHealth = useGameGaveHealth(gameId, gameState);
    return underSpoilers(
        open ? (
            <EnemyCardBar
                spot={spot}
                gameState={gameState}
                bars={{ layers: cells.layers, givesHealth }}
                done={false}
            />
        ) : (
            <div />
        ),
        scopeAt('all', { state: gameState }),
    );
}

describe('the game that gives health is learned without a card (MAP-376)', () => {
    it('MAP-376: states with health and no card open, then a card in a room with no enemies, says the line', () => {
        const draw = (gameState: GameState, open: boolean) => (
            <Panel gameId="learn-1" gameState={gameState} open={open} />
        );
        const ui = render(draw(state({ enemies: [zombie({ left: 5, full: 5 })] }), false));
        ui.rerender(draw(state({ enemies: [zombie({ left: 4, full: 5 })] }), false));
        ui.rerender(draw(state({ enemies: [] }), true));
        expect(ui.text()).toContain(LINE);
    });

    it('MAP-376: what one game gave is not said of another', () => {
        const none = state({ enemies: [] });
        const a = render(
            <Panel
                gameId="learn-a"
                gameState={state({ enemies: [zombie({ left: 5, full: 5 })] })}
                open={false}
            />,
        );
        a.rerender(<Panel gameId="learn-a" gameState={none} open={true} />);
        /* it did learn A: A says the line in a room with no enemies */
        expect(a.text()).toContain(LINE);
        const other = render(<Panel gameId="learn-b" gameState={none} open={true} />);
        expect(other.text()).not.toContain(LINE);
    });

    it('MAP-376: a game that has not given health is not remembered as giving it, then is once it has', () => {
        const withHealth = state({ enemies: [zombie({ left: 5, full: 5 })] });
        const none = state({ enemies: [] });
        const probe = renderHook(() => useGameGaveHealth('learn-c', none));
        expect(probe.result.current).toBe(false);
        probe.unmount();
        const first = renderHook(() => useGameGaveHealth('learn-c', withHealth));
        expect(first.result.current).toBe(true);
        first.unmount();
        const later = renderHook(() => useGameGaveHealth('learn-c', none));
        expect(later.result.current).toBe(true);
        later.unmount();
    });

    it('MAP-376: with no game id only the present state counts', () => {
        const withHealth = state({ enemies: [zombie({ left: 5, full: 5 })] });
        const hook = renderHook(() => useGameGaveHealth(null, withHealth));
        expect(hook.result.current).toBe(true);
        hook.unmount();
        const none = renderHook(() => useGameGaveHealth(null, state({ enemies: [] })));
        expect(none.result.current).toBe(false);
        none.unmount();
    });
});
