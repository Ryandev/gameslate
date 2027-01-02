import { describe, expect, it } from 'vitest';
import { guardNotNull } from '@mabelguide/sdk';
import { ANSWERS, missingFromAnswer } from '../../../../tools/windows-path-no-game.mjs';
import { render } from '../testing/render.js';
import { NoGameQuestions } from './NoGameQuestions.js';

/*
 * What the run on a real Windows expects of the page with no game (docs/specs/windows.md, WINDOWS-35),
 * here on the page's own markup: a question or an answer reworded fails here first.
 */

function open(question: string, windowsGames = true) {
    const shown = render(<NoGameQuestions pc={{ pcOs: 'windows', windowsGames }} />);
    const button = [...shown.container.querySelectorAll('button')].find(
        each => each.textContent?.trim() === question,
    );
    shown.click(button);
    return shown.container.querySelector('.no-game-q-body')?.textContent ?? '';
}

describe('WINDOWS-35: the no-game page as the Windows run reads it', () => {
    it.each(ANSWERS)('"$question" holds the words it looks for', answer => {
        expect(missingFromAnswer(answer, open(answer.question))).toEqual([]);
    });

    it('misses the Windows steps where the page shows others', () => {
        const [, setup] = ANSWERS;
        guardNotNull(setup, 'no setup question');
        expect(missingFromAnswer(setup, open(setup.question, false))).not.toEqual([]);
    });
});
