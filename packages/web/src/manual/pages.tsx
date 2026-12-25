import type { ReactNode } from 'react';
import type {
    EvaluationContext,
    GameState,
    ManualKind,
    ManualSection,
    ReferenceSection,
} from '@gameslate/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { StoryPage } from './StoryPage.js';

/*
 * One small component a section kind (docs/specs/ref-manual.md, REFMAN-26). The core draws a kind
 * only once its page is built; a section of any other kind is not offered in the bar. The next kinds
 * (people, controls, onScreen, items, moves, bestiary, obstacles) each add a case here and a name to
 * DRAWN_KINDS, nothing else.
 */

export interface PageProps {
    /** the Reference sections as drawn now (an unmet `when` already left out) */
    reference: readonly ReferenceSection[];
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
}

/** The kinds that have a page. */
export const DRAWN_KINDS: readonly ManualKind[] = ['story'];

/** The page of a section, or null for a kind the core does not draw yet. */
export function drawPage(section: ManualSection, props: PageProps): ReactNode {
    return section.kind === 'story' ? <StoryPage section={section} {...props} /> : null;
}

export const hasPage = (section: ManualSection): boolean => DRAWN_KINDS.includes(section.kind);
