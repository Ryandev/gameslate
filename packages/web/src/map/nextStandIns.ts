import {
    effectiveLandmarkKind,
    goalPinMarked,
    type MapLandmark,
    type NextGoal,
    type PlacedActor,
} from '@mabelguide/sdk';
import { nextLiveActor } from './nextMark.js';
import { pinRoom } from './pinVisibility.js';

/** Who has the mark for the goal pins a live person or enemy stands in for (MAP-597). */
export interface GoalStandIns {
    /** the pin left out, and the live one that has its mark */
    carried: readonly { pin: MapLandmark; actor: PlacedActor }[];
    /** left out for the others of its room, though nobody of its name is among them: drawn after all */
    kept: ReadonlySet<MapLandmark>;
}

type Pair = GoalStandIns['carried'][number];

const awayFrom = ({ pin, actor }: Pair): number => {
    const [x, y, z] = pin.world;
    return (actor.x - x) ** 2 + (actor.y - y) ** 2 + (actor.z - z) ** 2;
};

/** Each pin to one actor and each actor to one pin, the nearest pair first. */
function nearestPairs(pairs: readonly Pair[]): Pair[] {
    const pins = new Set<MapLandmark>();
    const actors = new Set<PlacedActor>();
    return [...pairs]
        .sort((a, b) => awayFrom(a) - awayFrom(b))
        .filter(({ pin, actor }) => {
            if (pins.has(pin) || actors.has(actor)) return false;
            pins.add(pin);
            actors.add(actor);
            return true;
        });
}

/**
 * The pins that stand for Next's goal and are left out for the live ones of their room. Only
 * someone of the pin's name in the pin's own room takes its mark: a goal may have a pin in each
 * of several rooms (four people to free), and one already dealt with may still be about.
 */
export function goalStandIns(ask: {
    landmarks: readonly MapLandmark[];
    nextGoal: NextGoal | null | undefined;
    leftOutForLive: (pin: MapLandmark) => boolean;
    npcs: readonly PlacedActor[];
    enemies: readonly PlacedActor[];
    /** the live one that has the mark of the step's own pin already (MAP-399) */
    taken: PlacedActor | undefined;
}): GoalStandIns {
    const kept = new Set<MapLandmark>();
    const pairs = ask.landmarks
        .filter(pin => goalPinMarked(pin, ask.nextGoal) && ask.leftOutForLive(pin))
        .flatMap(pin => {
            const live = effectiveLandmarkKind(pin) === 'npc' ? ask.npcs : ask.enemies;
            const inRoom = live.filter(a => a.roomId === pinRoom(pin));
            if (nextLiveActor(pin, inRoom) === undefined) kept.add(pin);
            return inRoom
                .filter(actor => actor !== ask.taken && nextLiveActor(pin, [actor]) !== undefined)
                .map(actor => ({ pin, actor }));
        });
    return { carried: nearestPairs(pairs), kept };
}
