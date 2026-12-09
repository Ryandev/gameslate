/** The place shown, in the map's corner: marked "Last played" when the game isn't live. */
export function PlaceCaption(props: { title: string; lastPlayed: boolean }) {
    return (
        <span className="map-place-caption">
            {props.lastPlayed ? `Last played · ${props.title}` : props.title}
        </span>
    );
}
