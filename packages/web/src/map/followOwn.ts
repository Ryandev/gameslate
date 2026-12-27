/** Follow: the camera's, and where the floor shown is a shared one (a picture of the world, with
 * no player on it) first the player's own floor (MAP-509). */
export function followOwn(
    camera: { toggleFollow: () => void },
    following: boolean,
    onShared: boolean,
    showOwn: () => void,
): () => void {
    if (!onShared) return camera.toggleFollow;
    return () => {
        showOwn();
        if (!following) camera.toggleFollow();
    };
}
