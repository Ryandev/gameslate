/** The player's own floor, with Follow on: the picked floor cleared, then Follow if it is off. */
export function showOwnFloor(
    camera: { toggleFollow: () => void },
    following: boolean,
    clearPickedFloor: () => void,
): void {
    clearPickedFloor();
    if (!following) camera.toggleFollow();
}

/** Follow: the camera's, and where the floor shown is a shared one (a picture of the world, with
 * no player on it) first the player's own floor (MAP-509). */
export function followOwn(
    camera: { toggleFollow: () => void },
    following: boolean,
    onShared: boolean,
    showOwn: () => void,
): () => void {
    if (!onShared) return camera.toggleFollow;
    return () => showOwnFloor(camera, following, showOwn);
}
