/* The demo's Wind Waker frame (`yarn demo wind-waker`), apart from demo-session.mjs to keep it
 * under the line cap. */

/* The Wind Waker in Dragon Roost Cavern on a save past the Tower of the Gods and Fire Mountain,
 * its inventory as the gamecube plugin's decoder lists it (an upgraded bow lists the bow too), so
 * the guide's ticks, the next step (the Iron Boots) and the dungeon chip show. Hand-made: the
 * pack's item reads aren't tracked yet, so a real save sends no inventory. */
export function wwFrame(tick) {
    return {
        type: 'bridge:state',
        gameId: 'wind-waker',
        stateSchemaVersion: 2,
        capabilities: ['location', 'stats', 'inventory', 'map_2d'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 12 },
            locationId: 'dragon-roost-cavern',
            position: null,
            inventory: [
                'telescope',
                'sail',
                'wind-waker',
                'grappling-hook',
                'spoils-bag',
                'boomerang',
                'deku-leaf',
                'bow',
                'magic-arrows',
                'bombs',
                'delivery-bag',
                'skull-hammer',
                'picto-box',
                'master-sword',
                'heros-shield',
                'pirates-charm',
                'power-bracelets',
                'winds-requiem',
                'ballad-of-gales',
                'command-melody',
                'nayrus-pearl',
                'dins-pearl',
                'farores-pearl',
            ],
            objectives: {},
            flags: {},
            flagSets: { triforce: [0], collect: [0x02] },
            counters: {
                hearts: 5.75,
                heartsMax: 8,
                rupees: 187,
                magic: 12,
                magicMax: 16,
                arrows: 24,
                bombs: 17,
                pearls: 3,
                songs: 3,
                triforceShards: 0,
            },
        },
    };
}
