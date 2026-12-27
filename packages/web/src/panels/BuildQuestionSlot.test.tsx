import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { render } from '../testing/render.js';
import { BuildAskedProvider, BuildQuestionSlot, useBuildSaid } from './BuildQuestionSlot.js';

/* "Said" is an answer for this game (FIRSTRUN-21): the list kept from the game before is not one. */

afterEach(() => vi.unstubAllGlobals());

const modelFor = (gameId: string) =>
    ({
        gameId,
        gameState: null,
        pack: { buildsAssets: true },
        live: { consent: null },
    }) as unknown as AppModel;

function Said() {
    return <p data-testid="said">{String(useBuildSaid())}</p>;
}

describe('FIRSTRUN-21: the build question slot says "said" only for an answer to this game', () => {
    it('after a switch of game, the list kept from the game before does not count, in the same render', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify(questionData(questionPlugin({ games: [questionGame()] }))),
                    ),
                ),
            ),
        );
        const tree = (gameId: string) => (
            <BuildAskedProvider>
                <BuildQuestionSlot m={modelFor(gameId)} mayChange streaming hold={false} />
                <Said />
            </BuildAskedProvider>
        );
        const r = render(tree('a'));
        const said = () => r.container.querySelector('[data-testid="said"]')?.textContent;
        for (let i = 0; i < 6; i++) await act(async () => {});
        expect(said()).toBe('true');
        r.rerender(tree('b'));
        expect(said()).toBe('false');
    });
});
