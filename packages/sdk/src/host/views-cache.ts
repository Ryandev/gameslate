import type { GameState, LocationNames, MissionLabels, PackViews } from '../index.js';

/** Each state's views, so a pack's three view accessors cost one call. */
export class ViewsCache {
    /* a names object is serialized once: the daemon hands the same object until the manifest
     * changes, and the views call runs on every poll */
    private readonly namesJson = new WeakMap<LocationNames, string>();
    private readonly views = new WeakMap<GameState, { key: string; views: PackViews }>();

    /** The state's views, from `read` (given the labels and names as JSON) when they aren't known yet. */
    of(
        state: GameState,
        missionLabels: MissionLabels,
        locationNames: LocationNames,
        read: (labels: string, names: string) => PackViews,
    ): PackViews {
        const labels = JSON.stringify(missionLabels);
        const names = this.namesJson.get(locationNames) ?? JSON.stringify(locationNames);
        this.namesJson.set(locationNames, names);
        const key = `${labels}\n${names}`;
        const cached = this.views.get(state);
        if (cached?.key === key) return cached.views;
        const views = read(labels, names);
        this.views.set(state, { key, views });
        return views;
    }
}
