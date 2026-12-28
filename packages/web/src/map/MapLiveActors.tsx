import type { MapLandmark, PlacedActor } from '@gameslate/sdk';
import type { MapView3D } from './map-projection.js';
import { drawOrder } from './enemyHealth.js';
import { LiveActorPin } from './MapPins.js';

/** Live actors streamed from the game's memory. */
export function LiveActors(props: {
    npcs: readonly PlacedActor[];
    enemies: readonly PlacedActor[];
    /** the live actor carrying the Next mark for the goal pin it stands in for (MAP-399) */
    nextActorId?: string;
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
                    next={np.id === props.nextActorId ? 'named' : undefined}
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
                    next={en.id === props.nextActorId ? 'named' : undefined}
                />
            ))}
        </>
    );
}
