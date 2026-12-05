/* Spoiler-tiered Story hints: tier 1 nudges, tier 2 points, tier 3 spells it out. */

import { hintNode } from '../hint-node.js';
import type { HintNode } from '../hint-node.js';

export const HINTS: readonly HintNode[] = [
    hintNode(
        'siberia- cabinets-and-dish',
        ['siberia'],
        [
            'Check every office room for green metal filing cabinets to torch, and look for the satellite dish controls in the upper compound.',
            'Shoot or detonate the fuel barrels beside the green filing cabinets (1 in the security bunker, 2 in the research offices, 1 near the comms room), and use the console below the roof dish to deactivate it.',
            'Shoot the red fuel drums next to all 4 green filing cabinet clusters so every cabinet catches fire, then ride the comms building stairs/lift up to the satellite control room and activate the dish terminal.',
        ],
        { objectivesIncomplete: ['obj_0'], reveals: ['siberia_dish', 'siberia_cabinets'] },
    ),
    hintNode(
        'siberia-cabinets-remaining',
        ['siberia'],
        [
            'You still have unburned evidence—listen for rooms with intact red fuel drums next to green metal cabinets.',
            'Four rooms hold green filing cabinets: the first guard checkpoint, the twin admin offices past the courtyard, and the medical/research wing before the dig elevator.',
            "Backtrack through the admin offices and checkpoint rooms; shoot the red explosive barrel beside any intact green filing cabinet until the 'Evidence burned' notice triggers.",
        ],
        {
            objectivesIncomplete: ['obj_6'],
            objectivesComplete: ['obj_0'],
            reveals: ['siberia_cabinets'],
        },
    ),
    hintNode(
        'siberia-dig-site-biohazard',
        ['siberia'],
        [
            'Descend the freight elevator deep beneath the base to inspect the excavation cavern.',
            'In the lower digging cavern, watch the cutscene at the overlook, then target the glowing bio-hazard specimen tank in the pit.',
            'Take the dig-site lift down, clear the zombies, and fire explosive rounds or shoot the volatile canisters around the central bio-hazard container until it shatters, exposing the Time Crystal.',
        ],
        { objectivesIncomplete: ['obj_2'], reveals: ['siberia_biohazard'] },
    ),
    hintNode(
        'siberia-normal-power-and-gunship',
        ['siberia'],
        [
            'Before riding up to the dam crest, bring the turbine hall back online—and pack heavy ordnance for airspace defense.',
            'Flip the main breaker in the turbine generator room to power the dam elevator, then grab the Rocket/Homing Launcher on the dam roof to engage the patrol gunship.',
            'In the turbine hall past the bio-lab lift, activate the glowing power switch (`Restore power`), ride the dam elevator to the snowy crest, open the weapon crates for Homing/Rocket Launchers, and strafe between pillars while landing ~8–10 rockets on the gunship.',
        ],
        {
            minDifficulty: 'normal',
            objectivesIncomplete: ['obj_5'],
            reveals: ['siberia_power', 'siberia_gunship'],
        },
    ),
    hintNode(
        'siberia-portal-escape',
        ['siberia'],
        [
            'With the Time Crystal secured, head for the glowing blue time portal—on Normal/Hard it opens atop the dam crest.',
            'Follow your Temporal Uplink radar toward the pulsing portal ring and clear any remaining infected soldiers along the route.',
            'On Easy the portal awaits near the lower tunnel exit; on Normal and Hard, ride the powered lift to the top of Oblask Dam, defeat the gunship and any surviving mutants, and sprint through the time portal.',
        ],
        {
            objectivesIncomplete: ['obj_9'],
            objectivesComplete: ['obj_8'],
            reveals: ['siberia_portal'],
        },
    ),
    hintNode(
        'chicago-barrels-and-marco',
        ['chicago'],
        [
            "Big Tony's bootleg barrels are stashed in warehouses and alleys—shoot them to drain the whisky while keeping your informant alive.",
            'Meet Marco near the newsstand, stop the lookout from reaching the street payphone, and escort Marco safely back to his apartment for the Sunrise Nightclub pass.',
            'Shoot all wooden whisky barrels (alley garage, dock warehouse, speakeasy cellar), gun down the mobster sprinting for the phone booth (`obj_4`), and clear snipers from upper windows while walking ahead of Marco so he hands over the Nightclub pass card.',
        ],
        { objectivesIncomplete: ['obj_3'], reveals: ['chicago_marco', 'chicago_barrels'] },
    ),
    hintNode(
        'chicago-big-tony-and-brother',
        ['chicago'],
        [
            "Use the pass card at the Sunrise Nightclub entrance; watch the back alley so Tony's brother doesn't slip away in his car.",
            "Destroy or block the getaway limousine outside the club to stop Jimmy's escape, then take Dual Tommy Guns upstairs into the ballroom to confront Big Tony.",
            "Shoot up the black saloon car in the alley behind the Sunrise Nightclub (`Prevent Tony's brother from escaping`), enter the club, clear the henchmen from cover, and unload Tommy Gun headshots into Big Tony to claim the Time Crystal and reach the rooftop/courtyard portal.",
        ],
        {
            objectivesIncomplete: ['obj_7'],
            objectivesComplete: ['obj_3'],
            reveals: ['chicago_big_tony'],
        },
    ),
    hintNode(
        'notre-dame-maidens-and-daemon',
        ['notre_dame'],
        [
            'Explore the crypts and side chapels to free captive maidens—avoid hitting hostages in the crossfire.',
            'Eliminate the cultists guarding each maiden cell, defeat the winged Portal Daemon when it materializes in the nave, and cover the hunchback from the upper galleries.',
            "Use precision rifle/pistol shots on robed cultists near the maidens, strafe behind stone pillars to dodge the Portal Daemon's fireballs while aiming at its chest/head, then snipe undead archers from the cathedral balcony so the hunchback escapes.",
        ],
        { objectivesIncomplete: ['obj_2'], reveals: ['notre_dame_daemon'] },
    ),
    hintNode(
        'notre-dame-jacque-and-roof',
        ['notre_dame'],
        [
            'Ascend the spiral belfry stairs toward the cathedral roof to confront Jacque de la Morte and recover the Time Crystal.',
            'Track Jacque through the upper bell-tower chambers, collect the Time Crystal he leaves behind, and climb onto the rain-slicked roof.',
            'Corner Jacque de la Morte in the upper belfry with shotgun/grenade bursts, pick up the dropped Time Crystal (`obj_4`), and step through the rooftop time portal.',
        ],
        {
            objectivesIncomplete: ['obj_5'],
            objectivesComplete: ['obj_2'],
            reveals: ['notre_dame_jacque'],
        },
    ),
    hintNode(
        'planet-x-crashed-ufo',
        ['planet_x'],
        [
            'Work through the canyon trenches using rocky cover—homing turrets and Mox troopers hit hard in the open.',
            'Follow the canyon path to the smoking UFO wreck, repel the alien counter-raid around the hull, and grab Sci-Fi Handguns or Autorifles.',
            'Destroy canyon plasma turrets from long range, reach the crashed saucer (`obj_0`), hold the ridge while fighting off the raid wave (`obj_6`), and watch the beach pass (`obj_5`).',
        ],
        { objectivesIncomplete: ['obj_0'], reveals: ['planet_x_crash'] },
    ),
    hintNode(
        'planet-x-normal-ufo-base',
        ['planet_x'],
        [
            'On Normal and Hard, infiltrate the underground alien hangar and man the anti-air turret before any saucers escape!',
            'Enter the cavern tunnel past the crash site to reach the subterranean UFO base; sprint immediately to the central gun turret to shoot down escaping saucers.',
            'Inside the main hangar bay (`obj_2`), hop onto the plasma turret and sweep the upper skylight to destroy every launching UFO before it clears the shaft (`obj_1`), then collect the Time Crystal and exit via the portal.',
        ],
        { minDifficulty: 'normal', objectivesIncomplete: ['obj_1'], reveals: ['planet_x_hangar'] },
    ),
    hintNode(
        'planet-x-crystal-escape',
        ['planet_x'],
        [
            'Secure the Time Crystal near the alien craft and fight your way to the active time portal.',
            "Keep moving so bounced Sci-Fi Handgun shots don't clip you in narrow tunnels on the way to the portal.",
            'Pick up the Time Crystal (`obj_3`) and sprint to the glowing blue portal (`obj_4`), using Plasma Autorifle alt-fire grenades on clustered troopers.',
        ],
        { objectivesIncomplete: ['obj_4'], reveals: ['planet_x_portal'] },
    ),
    hintNode(
        'neotokyo-stealth-tail',
        ['neotokyo'],
        [
            'Stay out of sight of both street Overhead Cams and the hacker herself—if she spots you, she bolts!',
            'Keep a half-block behind the hacker through the neon alleys, crouch under camera cones (do NOT shoot cameras while she is nearby), and follow her into the subway stairs.',
            'Watch the Overhead Cam sweep arcs in the alleys and subway station, wait for the hacker to badge through the subterranean security door (`obj_0`), and avoid hitting any civilians (`obj_8` on Normal/Hard).',
        ],
        { objectivesIncomplete: ['obj_0'], reveals: ['neotokyo_tail'] },
    ),
    hintNode(
        'neotokyo-normal-evidence-upload',
        ['neotokyo'],
        [
            'Once inside the underground lab, use the Digital Camera to photograph TimeSplitter research before heading back up to the police precinct.',
            "Retrieve the hacker's password, snap photos of the research displays (`Gather evidence`), shut down the TimeSplitter machine, and upload the files at the precinct server.",
            'Equip the `Digital Camera`, zoom in on each glowing lab specimen/blueprint terminal until photographed (`obj_2`), flip the TimeSplitter machine controls (`obj_4`), grab the Time Crystal, and fight back to the street-level police server room to upload (`obj_3`).',
        ],
        {
            minDifficulty: 'normal',
            objectivesIncomplete: ['obj_3'],
            reveals: ['neotokyo_evidence'],
        },
    ),
    hintNode(
        'neotokyo-easy-gang-leader',
        ['neotokyo'],
        [
            'On Easy difficulty, after deactivating the TimeSplitter machine, intercept the gang leader before she flees the lab complex!',
            'Grab high-DPS dual SMGs in the research wing and push rapidly toward the exit hangar as soon as the alarm sounds.',
            "Deactivate the TimeSplitter machine (`obj_4`), collect the Time Crystal (`obj_7`), and gun down Sadako's gang leader (`obj_5`) before she reaches the escape route, then enter the time portal.",
        ],
        { difficulties: ['easy'], objectivesIncomplete: ['obj_5'], reveals: ['neotokyo_leader'] },
    ),
    hintNode(
        'wild-west-jail-posters-barn',
        ['wild_west'],
        [
            "Tear down wanted posters scattered on wooden walls, find a way to blow open Ramona's cell, and douse the burning barn!",
            'Grab the Gunpowder Keg (`gun_powder`) to blast a hole into the jailhouse wall (`obj_0`), shoot/torch all wanted posters (`obj_1`), and look for water/extinguishing gear near the barn.',
            "Set the Gunpowder Keg against the cracked side wall of the Sheriff's jail and shoot its trail from a safe distance to free Ramona; shoot down every Wanted poster on town facades; in the blazing barn loft, shoot the overhead water barrel / pipe above the flames (`obj_2`) to save the girl.",
        ],
        { objectivesIncomplete: ['obj_2'], reveals: ['wild_west_jail', 'wild_west_barn'] },
    ),
    hintNode(
        'wild-west-colonel-and-mine',
        ['wild_west'],
        [
            'Push past the saloon into the gold mine shaft to corner the Colonel and claim the Time Crystal.',
            'Stock up on Dual Garrett Revolvers and Vintage Rifle ammo, clear dynamite-throwing outlaws on the mine ledges, and confront the Colonel in the cavern.',
            "Use cover at the mine entrance to pick off riflemen, strafe the Colonel's gunfire in the lower cavern (`obj_3`), grab the Time Crystal (`obj_5`), and step into the mine's time portal (`obj_6`).",
        ],
        {
            objectivesIncomplete: ['obj_3'],
            objectivesComplete: ['obj_0'],
            reveals: ['wild_west_colonel'],
        },
    ),
    hintNode(
        'atom-smasher-bombs-and-scientists',
        ['atom_smasher'],
        [
            "Time is ticking! Defuse Khallos's planted time bombs in order while keeping panicking labcoat scientists alive—and grab a Fire Extinguisher if flames block your path.",
            "Don't use explosives near scientists (`obj_4`); interact with each beeping bomb console (`obj_1`) and work toward the central reactor control room (`obj_0`).",
            'Sprint from room to room clearing henchmen with headshots, douse corridor fires with the `Fire Extinguisher`, hold Activate on each planted bomb before its timer expires, and pull the main reactor activation switch (`obj_0`).',
        ],
        { objectivesIncomplete: ['obj_1'], reveals: ['atom_smasher_bombs'] },
    ),
    hintNode(
        'atom-smasher-khallos',
        ['atom_smasher'],
        [
            'With the bombs defused and the reactor online, push into the monorail / missile bay to stop Khallos.',
            "Use pillars for cover against Khallos's heavy weapon fire and watch for flanking guards on the catwalks.",
            'Defeat Khallos (`obj_5`) using SBP90 Machineguns or grenades from cover, collect the Time Crystal (`obj_2`), and escape through the portal (`obj_3`).',
        ],
        {
            objectivesIncomplete: ['obj_5'],
            objectivesComplete: ['obj_1'],
            reveals: ['atom_smasher_khallos'],
        },
    ),
    hintNode(
        'aztec-ruins-temple-puzzles',
        ['aztec_ruins'],
        [
            'Watch out for blowgun tribesmen and stone animal totems—aligning matching symbols opens sealed temple doors.',
            "Rotate the stone pillars in the jungle courtyard so adjacent faces match, and use your Crossbow's flaming arrows to ignite torches where needed.",
            'Solve the rotating totem face puzzle to unseal the Lost Temple (`obj_0`), mind trap tiles along the descending corridor, and conserve explosive/fire ammo for the inner sanctum.',
        ],
        { objectivesIncomplete: ['obj_0'], reveals: ['aztec_temple'] },
    ),
    hintNode(
        'aztec-ruins-stone-golems',
        ['aztec_ruins'],
        [
            'Standard bullets bounce harmlessly off Stone Golems—use fire or explosives!',
            'Use Crossbow alt-fire flaming bolts, Grenade Launcher rounds, or lure golems over floor flame traps in the sanctum.',
            'Equip the Crossbow (alt-fire) or Grenade Launcher found around the sanctum perimeter, set each Stone Golem ablaze (`obj_3`), grab the Time Crystal (`obj_1`), and exit via the temple portal (`obj_2`).',
        ],
        {
            objectivesIncomplete: ['obj_3'],
            objectivesComplete: ['obj_0'],
            reveals: ['aztec_golems'],
        },
    ),
    hintNode(
        'robot-factory-find-electrotool',
        ['robot_factory'],
        [
            'Ballistic weapons barely scratch heavy Chassis bots—prioritize finding the ElectroTool in the processing wing!',
            'Gain access to inner processing (`obj_0`) and search the side equipment bay for the `ElectroTool` (`obj_1`), which both stuns/destroys robots and overloads power nodes.',
            'Follow the upper conveyor corridors into inner processing, pick up the `ElectroTool`, and use short arcs to conserve battery against sentry bots.',
        ],
        {
            objectivesIncomplete: ['obj_1'],
            excludeInventory: ['electrotool'],
            reveals: ['robot_factory_electrotool'],
        },
    ),
    hintNode(
        'robot-factory-overload-nodes-and-machinist',
        ['robot_factory'],
        [
            'With the ElectroTool in hand, zap every shielded energy node until it overloads, then descend to the factory core!',
            'Hold the ElectroTool beam on each glowing wall energy node (`obj_2`) until it explodes; against the Machinist (`obj_6`), save Homing/Plasma ammo and dodge its rocket barrages.',
            'Overload all energy nodes with the `ElectroTool` (`obj_2`) to unlock the core (`obj_3`), circle-strafe the outer ring in the Machinist arena firing Homing Launcher / Plasma Autorifle grenades (`obj_6`), grab the Time Crystal (`obj_4`), and escape (`obj_5`).',
        ],
        {
            objectivesIncomplete: ['obj_6'],
            inventory: ['electrotool'],
            reveals: ['robot_factory_machinist'],
        },
    ),
    hintNode(
        'space-station-crystals-and-self-destruct',
        ['space_station'],
        [
            "Fight upward to the command bridge to gather the Time Crystals and trigger the station's self-destruct sequence!",
            'Collect the Time Crystals (`obj_3`), hit the bridge self-destruct switches (`obj_0`), and immediately race down toward the hangar before the countdown hits zero.',
            'Grab the crystals on the upper command deck (`obj_3`), activate all self-destruct levers (`obj_0`), then ride the lifts down toward the defense turrets while blasting Reaper/Scourge Splitters out of your way.',
        ],
        { objectivesIncomplete: ['obj_0'], reveals: ['space_station_destruct'] },
    ),
    hintNode(
        'space-station-ships-and-escape',
        ['space_station'],
        [
            'On the descent to the hangar, man the laser defense turret to shoot down incoming TimeSplitter boarding ships!',
            'Destroy the required wave of incoming ships from the mid-deck turret bay (`obj_1`), then sprint to the lower hangar bay before the station blows (`obj_2`).',
            'Mount the gun turret overlooking space, lead the incoming TimeSplitter ships until the objective completes (`obj_1`), then drop to the lower hangar bay, clear the final Splitter ambush, and reach the escape bay (`obj_2`).',
        ],
        {
            objectivesIncomplete: ['obj_2'],
            objectivesComplete: ['obj_0'],
            reveals: ['space_station_escape'],
        },
    ),
];
