import type { FactLabels } from '@mabelguide/sdk';
import { formatNeeds } from './common.js';

/**
 * ITEMS-108: the words of a row's requirement line. A thing's list reads its alternatives as a
 * choice, "Ryu or Scias"; a quest's keeps the long form of `formatNeeds`. The requirements of one
 * alternative stay joined as they are.
 */
export function needsWords(
    needs: string[][] | undefined,
    labels: FactLabels | undefined,
): string | null {
    if (labels !== 'thing' || !needs || needs.length === 0) return formatNeeds(needs);
    return needs.map(alt => alt.join(' · ')).join(' or ');
}
