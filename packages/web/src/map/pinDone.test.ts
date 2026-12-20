import { describe, expect, it } from 'vitest';
import { autoDoneWord, offersMarkDone } from './pinDone.js';
import { pin } from '../testing/fixtures.js';

describe('pin done wording', () => {
    it('MAP-48: a pin the game tracks is Collected and takes no hand tick; others keep Opened', () => {
        const emblem = pin('emblem', { collectedBy: { flag: 'emblem_1' } });
        expect([autoDoneWord(emblem), offersMarkDone(emblem)]).toEqual(['Collected', false]);
        const door = pin('door');
        expect([autoDoneWord(door), offersMarkDone(door)]).toEqual(['Opened', true]);
    });
});
