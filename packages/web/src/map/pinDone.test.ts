import { describe, expect, it } from 'vitest';
import type { PinCategory } from '@mabelguide/sdk';
import { autoDoneWord } from './pinDone.js';
import { pin } from '../testing/fixtures.js';

const cat = (id: string, doneWord?: PinCategory['doneWord']): PinCategory => ({
    id,
    label: id,
    shownByDefault: true,
    ...(doneWord ? { doneWord } : {}),
});

describe('autoDoneWord', () => {
    it('MAP-48: the pack names the word by category; collectedBy alone changes nothing', () => {
        const categories = [cat('emblems', 'Collected'), cat('statues', 'Activated'), cat('doors')];
        const tracked = (category: string) => pin('p', { category, collectedBy: { flag: 'f' } });
        expect(autoDoneWord(categories, tracked('emblems'))).toBe('Collected');
        expect(autoDoneWord(categories, tracked('statues'))).toBe('Activated');
        expect(autoDoneWord(categories, tracked('doors'))).toBe('Opened');
        expect(autoDoneWord(categories, tracked('unlisted'))).toBe('Opened');
        expect(autoDoneWord(undefined, tracked('emblems'))).toBe('Opened');
    });
});
