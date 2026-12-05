/* Weapon and gadget names for the inventory panel, keyed by the decoder's item ids. */

export interface ItemEntry {
    name: string;
    category: string;
}

export const ITEMS_CATALOG: Readonly<Record<string, ItemEntry>> = {
    unarmed: { name: 'Unarmed', category: 'Melee' },
    silenced_pistol: { name: 'Silenced Pistol', category: 'Handgun' },
    silenced_pistol_dual: { name: 'Silenced Pistol ×2', category: 'Handgun' },
    silenced_luger: { name: 'Silenced Luger', category: 'Handgun' },
    silenced_luger_dual: { name: 'Silenced Luger ×2', category: 'Handgun' },
    luger_pistol: { name: 'Luger Pistol', category: 'Handgun' },
    luger_pistol_dual: { name: 'Luger Pistol ×2', category: 'Handgun' },
    garrett_revolver: { name: 'Garrett Revolver', category: 'Handgun' },
    garrett_revolver_dual: { name: 'Garrett Revolver ×2', category: 'Handgun' },
    tactical_12_gauge: { name: 'Tactical 12-Gauge', category: 'Shotgun' },
    minigun: { name: 'Minigun', category: 'Heavy' },
    sniper_rifle: { name: 'Sniper Rifle', category: 'Rifle' },
    vintage_rifle: { name: 'Vintage Rifle', category: 'Rifle' },
    flamethrower: { name: 'Flamethrower', category: 'Special' },
    fire_extinguisher: { name: 'Fire Extinguisher', category: 'Gadget' },
    soviet_s47: { name: 'Soviet S47', category: 'Assault' },
    soviet_s47_dual: { name: 'Soviet S47 ×2', category: 'Assault' },
    electrotool: { name: 'ElectroTool', category: 'Gadget' },
    scifi_handgun: { name: 'Sci-Fi Handgun', category: 'Energy' },
    rocket_launcher: { name: 'Rocket Launcher', category: 'Explosive' },
    homing_launcher: { name: 'Homing Launcher', category: 'Explosive' },
    lasergun: { name: 'Lasergun', category: 'Energy' },
    plasma_autorifle: { name: 'Plasma Autorifle', category: 'Energy' },
    grenade_launcher: { name: 'Grenade Launcher', category: 'Explosive' },
    proximity_mine: { name: 'Proximity Mine', category: 'Explosive' },
    remote_mine: { name: 'Remote Mine', category: 'Explosive' },
    timed_mine: { name: 'Timed Mine', category: 'Explosive' },
    tnt: { name: 'TNT Stick', category: 'Explosive' },
    tommy_gun: { name: 'Tommy Gun', category: 'SMG' },
    tommy_gun_dual: { name: 'Tommy Gun ×2', category: 'SMG' },
    sbp90_machinegun: { name: 'SBP90 Machinegun', category: 'SMG' },
    sbp90_machinegun_dual: { name: 'SBP90 Machinegun ×2', category: 'SMG' },
    shotgun: { name: 'Double-Barrel Shotgun', category: 'Shotgun' },
    shotgun_dual: { name: 'Double-Barrel Shotgun ×2', category: 'Shotgun' },
    brick: { name: 'Brick', category: 'Thrown' },
    digital_camera: { name: 'Digital Camera', category: 'Gadget' },
    temporal_uplink: { name: 'Temporal Uplink', category: 'Gadget' },
    crossbow: { name: 'Crossbow', category: 'Special' },
    gun_powder: { name: 'Gunpowder Keg', category: 'Gadget' },
};
