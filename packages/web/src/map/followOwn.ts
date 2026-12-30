/** The player's own floor, with Follow on: the picked floor cleared, then Follow if it is off. */
export function showOwnFloor(
    camera: { toggleFollow: () => void },
    following: boolean,
    clearPickedFloor: () => void,
): void {
    clearPickedFloor();
    if (!following) camera.toggleFollow();
}

/** Follow: the camera's, and where the floor shown isn't the player's (one picked, or a picture of
 * the world, MAP-509) first the player's own floor, with Follow on afterwards (MAP-601). */
export function followOwn(
    camera: { toggleFollow: () => void },
    following: boolean,
    onOtherFloor: boolean,
    showOwn: () => void,
): () => void {
    if (!onOtherFloor) return camera.toggleFollow;
    return () => showOwnFloor(camera, following, showOwn);
}
