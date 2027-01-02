/*
 * The reasons a game may give for "not in this game" (docs/specs/game-support.md, SUPPORT-47). A fixed
 * list, never free text: "not done yet" written as a reason would leave a gap out of the score.
 */

interface Reason {
    /** what the record writes, word for word, and a player reads */
    says: string;
    /** the things are in the game and lack only this (an enemy with no picture), so a count that lists
     * them proves nothing: it needs a proof. Any other reason says there are none of them at all. */
    isLacking?: true;
    /** they are in the game and never on the Map: what the Manual lists of them proves nothing, a proof
     * does, and the features that take it agree, as for any reason about the whole game */
    isNeverOnMap?: true;
}

export const NOT_IN_GAME = {
    noMap: { says: 'The game has no places to draw' },
    flat: { says: 'The game is flat, or each place is one painting' },
    noHeight: { says: 'The ground of the game has no height' },
    oneFloor: { says: 'No place has a second floor' },
    floorsApart: {
        says: "No place's floors lie over each other in the game: floors drawn apart on sheets of their own do not count, they are a no",
    },
    notJoined: { says: 'The places of the game are not joined to each other' },
    oneArea: { says: 'Every drawing is of one named area' },
    nothingToZoom: { says: 'There is no picture to zoom into' },
    noHiddenRooms: { says: 'The game has no hidden rooms' },
    noRoomRecord: { says: 'The game keeps no record of rooms walked, or has none to miss' },
    noEnemies: { says: 'The game has no enemies' },
    /* for the whole game: where some enemies walk about, the Map's enemy features are `partial` or `no` */
    fightsByChance: {
        says: 'Every fight starts by chance, and no enemy of the game walks about',
        isNeverOnMap: true,
    },
    noEnemyHealth: { says: 'No enemy of the game has health', isLacking: true },
    fewEnemies: { says: 'The game has fewer than ten kinds of enemy', isLacking: true },
    noNumbers: { says: 'The game gives its enemies no numbers', isLacking: true },
    noDrops: { says: 'The enemies of the game drop nothing' },
    noBosses: { says: 'The game has no bosses' },
    noOptionalBosses: { says: 'Every boss is part of the story' },
    nobodyToMeet: { says: 'There is nobody to meet' },
    noCharacters: { says: 'The game has no characters' },
    noPicture: { says: 'The game has no picture of any', isLacking: true },
    noRivals: { says: 'The game has no races and no rivals' },
    onePlayer: { says: 'The game is for one player' },
    nothingToPickUp: { says: 'There is nothing to pick up' },
    noChests: { says: 'The game has no closed chests or boxes' },
    nothingLocked: { says: 'Nothing in the game is locked' },
    noSpots: { says: 'The game has no save points, shops or the like' },
    oneKindOfMark: {
        says: 'The game has fewer than two kinds of thing to mark',
        isLacking: true,
    },
    carryNothing: { says: 'You carry nothing in this game' },
    wearNothing: { says: 'Nothing is worn or held' },
    nothingCounted: { says: 'The game counts nothing' },
    noHealth: { says: 'The game has no health or other gauge' },
    noLevels: { says: 'The game has no levels to gain' },
    noClock: { says: 'The game shows no clock, day or chapter' },
    nothingFixed: { says: 'Nothing lies in one fixed place' },
    nothingToHunt: { says: 'The game has nothing to hunt for' },
    noStory: { says: 'The game has no story' },
    noSideQuests: { says: 'The game has no side quests' },
    nothingNeeded: { says: 'Nothing is ever needed first' },
    noTimetable: { says: 'The game has no timetable' },
    noResults: { says: 'The game keeps no times or results' },
    bareScreen: { says: 'Nothing is shown on the screen of the game' },
    noMoves: { says: 'The player has no moves, spells or songs' },
    menuMoves: { says: 'Every move is picked from a menu', isLacking: true },
    nothingInTheWay: { says: 'Nothing blocks the way' },
    nothingToUse: { says: 'The game has no switches or puzzles' },
} as const satisfies Record<string, Reason>;

export type NotInGameReason = keyof typeof NOT_IN_GAME;

const REASONS = Object.entries<Reason>(NOT_IN_GAME);

/** The reason of the list these words are, or undefined for words of somebody's own. */
export const findReason = (words: string | undefined): Reason | undefined =>
    REASONS.find(([, { says }]) => says === words)?.[1];
