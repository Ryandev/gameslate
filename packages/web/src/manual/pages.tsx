import type { ReactNode } from 'react';
import type {
    EvaluationContext,
    GameState,
    ManualKind,
    ManualSection,
    ReferenceSection,
} from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import type { EnemyFocus } from '../hooks/useEnemyFocus.js';
import type { ActorNotes, ActorPictureSrc } from '../notes/actorNotes.js';
import type { ActorNotesReference } from '@mabelguide/sdk';
import type { ActorsWait } from './actorsWait.js';
import { BestiaryPage } from './BestiaryPage.js';
import { ControlsPage } from './ControlsPage.js';
import { ItemsPage } from './ItemsPage.js';
import { MovesPage } from './MovesPage.js';
import { ObstaclesPage } from './ObstaclesPage.js';
import { OnScreenPage } from './OnScreenPage.js';
import { PeoplePage } from './PeoplePage.js';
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
    /** the pack's actor facts and the section that lists them, once built; null before */
    actors: ActorsProps | null;
    /** what the actor list waits on while the maps are not built: none, or a line (REFMAN-53) */
    actorsWait?: ActorsWait | null;
}

/** What the bestiary page draws from: the actor list of #533 and each one's picture. */
export interface ActorsProps {
    section: ActorNotesReference;
    notes: ActorNotes;
    pictureSrc: ActorPictureSrc;
    /** the enemy an item's "Dropped by" name asked to open (ITEMS-94) */
    focus?: EnemyFocus | null;
    /** the ask is applied: the app drops it */
    onFocusApplied?: (() => void) | undefined;
}

/** The kinds that have a page. */
export const DRAWN_KINDS: readonly ManualKind[] = [
    'story',
    'people',
    'controls',
    'onScreen',
    'items',
    'moves',
    'bestiary',
    'obstacles',
];

/** The page of a section, or null for a kind the core does not draw yet. */
export function drawPage(section: ManualSection, props: PageProps): ReactNode {
    if (section.kind === 'story') return <StoryPage section={section} {...props} />;
    if (section.kind === 'people') return <PeoplePage section={section} {...props} />;
    if (section.kind === 'controls') return <ControlsPage section={section} {...props} />;
    if (section.kind === 'onScreen') return <OnScreenPage section={section} {...props} />;
    if (section.kind === 'items') return <ItemsPage section={section} {...props} />;
    if (section.kind === 'moves') return <MovesPage section={section} {...props} />;
    if (section.kind === 'bestiary') return <BestiaryPage section={section} {...props} />;
    if (section.kind === 'obstacles') return <ObstaclesPage section={section} {...props} />;
    return null;
}

export const hasPage = (section: ManualSection): boolean => DRAWN_KINDS.includes(section.kind);
