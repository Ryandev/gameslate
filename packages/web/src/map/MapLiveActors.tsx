import type { MapLandmark, PlacedActor } from '@mabelguide/sdk';
import type { MapView3D } from './map-projection.js';
import { drawOrder } from './enemyHealth.js';
import { LiveActorPin } from './MapPins.js';

/** Live actors streamed from the game's memory. */
export function LiveActors(props: {
    npcs: readonly PlacedActor[];
    enemies: readonly PlacedActor[];
    /** the live actors carrying the Next mark for the pins they stand in for (MAP-399, MAP-597) */
    nextActorIds?: ReadonlySet<string>;
    view: MapView3D;
    token: (id: string, kind: string, label: string, notes?: string) => string | null;
    onOpen: (lm: MapLandmark) => void;
    openId?: string;
}) {
    const { view, token, onOpen } = props;
    return (
        <>
            {props.npcs.map(np => (
                <LiveActorPin
                    key={np.id}
                    actor={np}
                    kind="npc"
                    view={view}
                    tokenUrl={token(np.id, 'npc', np.label, np.notes)}
                    onOpen={onOpen}
                    isOpen={np.id === props.openId}
                    next={props.nextActorIds?.has(np.id) ? 'named' : undefined}
                />
            ))}
            {drawOrder(props.enemies).map(en => (
                <LiveActorPin
                    key={en.id}
                    actor={en}
                    kind="enemy"
                    view={view}
                    tokenUrl={token(en.id, 'enemy', en.label, en.notes)}
                    onOpen={onOpen}
                    isOpen={en.id === props.openId}
                    next={props.nextActorIds?.has(en.id) ? 'named' : undefined}
                />
            ))}
        </>
    );
}
