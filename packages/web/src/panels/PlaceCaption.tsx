/** The place shown, in the map's corner. Its title carries the full name when the plate clips it (MAP-211). */
export function PlaceCaption(props: { title: string }) {
    return (
        <span className="map-place-caption" title={props.title}>
            {props.title}
        </span>
    );
}
