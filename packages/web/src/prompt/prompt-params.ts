import type {
    CustomMapPin,
    GameManifest,
    GameState,
    HintGraph,
    MapLandmark,
    PackData,
    SessionEvent,
} from '@mabelguide/sdk';
import type { CategoryShown } from '../map/pinVisibility.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/** What a question's instructions are built from. */
export interface SystemPromptParams {
    manifest: GameManifest;
    hintGraph: HintGraph | null;
    state: GameState;
    recentEvents: SessionEvent[];
    maxTier: 1 | 2 | 3;
    allowMapTrail?: boolean;
    includeReplyActions?: boolean;
    focusedLandmark?: MapLandmark;
    manualDoneForGame?: Set<string>;
    customPinsForGame?: CustomMapPin[];
    /** Pin rules + AI facts; absent for games without a pack yet. */
    pack?: PackData;
    /** the pack's facts about the live state, computed by the daemon */
    progressFacts?: readonly string[];
    /** whether pins of this category may be listed (`categoryOfferedFor`): a hidden spoiler isn't */
    categoryShown: CategoryShown;
    /** the question as the player sees it: what it names is matched, never copied (CHAT-17, 25) */
    question?: string;
    /** a Nudge asks for places to go (CHAT-27) */
    isNudge?: boolean;
    /** the game's spoiler level and reveals: what it keeps back never reaches the prompt (SPOILERS-15) */
    spoilers: SpoilerScope;
}
