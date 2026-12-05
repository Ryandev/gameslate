/*
 * Perfect Dark spoiler-safe 3-tier hint graph: one gated node per objective (tiers escalate from
 * a nudge to the full walkthrough). Ported from the retired tools/build-pd-hints.py.
 */
import { node, type HintNode } from '../hint-node.js';

export const HINTS: readonly HintNode[] = [
    /* --- HUB: Carrington Institute --- */
    node('ci-hub-explore', 'ci_training', [
        "Explore the Institute's training rooms to unlock gadget briefings and firing-range medals, or open the terminal / pause menu to start a Solo Mission.",
        'Head downstairs from the main foyer to find the Firing Range, Device Lab, and Holo Training rooms — completing device training teaches each mission gadget.',
        'Walk down the ramps from the main reception hall: the Firing Range is to the left, the Device Lab and Hacker Central are down the central corridor, and the Hangar holds the hovercraft and vehicle bay.',
    ]),

    /* --- 1.1 dataDyne Central: Defection --- */
    node(
        'defection-obj0-internal-hub',
        'defection',
        [
            'Security cameras on the upper executive floors are tied into an internal hub near the top of the tower — check your gadget wheel for an electronic jammer.',
            'Descend from the rooftop into the top office floor and attach an ECM Mine directly onto the glowing wall-mounted Internal Security Hub.',
            'Take the rooftop stairs down to the top security room, equip the ECM Mine, and toss it squarely onto the metallic hub terminal on the wall (missing wastes the mine).',
        ],
        { objInc: ['obj_0'], minDiff: 'special_agent' },
    ),
    node(
        'defection-obj1-necklace',
        'defection',
        [
            "Cassandra's necklace is biometric — lethal force will permanently brick its access code.",
            "Switch to Disarm / Unarmed before entering Cassandra De Vries's top-floor office, knock her out non-lethally, and take the keycode necklace.",
            "Head to Cassandra's executive office near the top floor, disarm or punch her unconscious (never shoot her), and pick up the dropped Keycode Necklace.",
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'defection-obj2-download',
        'defection',
        [
            "An executive attending the boardroom meeting holds access to his locked office computer — don't eliminate him before he opens his door.",
            'Let the surviving boardroom executive retreat to his private office (or obtain keycard clearance), then use the Data Uplink next to his desk terminal.',
            'Locate the executive office with the armored glass/computer terminal on the mid-upper office floor, equip the Data Uplink, and hold fire beside the PC until the file transfer completes.',
        ],
        { objInc: ['obj_2'], minDiff: 'perfect_agent' },
    ),
    node(
        'defection-obj3-ext-comms',
        'defection',
        [
            'Look for a heavy communications terminal further down the office floors that connects the tower to outside networks.',
            'On the lower communications floor, plant your second ECM Mine directly onto the External Comms Hub terminal (or use the Data Uplink / terminal override where applicable).',
            'Descend to the communications room above the lobby, equip your remaining ECM Mine (or Data Uplink on the console), and attach it directly onto the External Comms Hub unit.',
        ],
        { objInc: ['obj_3'], minDiff: 'special_agent' },
    ),
    node(
        'defection-obj4-lab-agent',
        'defection',
        [
            'Your destination is at the very bottom of the skyscraper — work your way down the stairwells and elevators to the ground-floor foyer.',
            'Descend all the way to the ground-floor lobby and take the basement maintenance lift down toward the research laboratories.',
            'Fight down the tower stairwells to the ground lobby, pass through the security doors behind the reception desk, and step into the underground laboratory elevator.',
        ],
        { objInc: ['obj_4'], diffs: ['agent'] },
    ),
    node(
        'defection-obj5-lab-sapa',
        'defection',
        [
            "Once your upper-floor objectives are complete, head down to the ground lobby — Cassandra's necklace unlocks the restricted elevator route.",
            'Reach the ground-floor foyer and use the locked security door behind reception (unlocked via the Keycode Necklace) to reach the subterranean lab lift.',
            "Carry Cassandra's Keycode Necklace down to the ground-floor lobby, unlock the rear security corridor, and ride the private service lift down to the laboratories.",
        ],
        { objInc: ['obj_5'], minDiff: 'special_agent' },
    ),

    /* --- 1.2 dataDyne Research: Investigation --- */
    node(
        'investigation-obj0-isotope',
        'investigation',
        [
            'Radiation makes approaching the test chamber hazardous — deploy a remote-controlled recon gadget to photograph the glowing sample.',
            'Pilot the CamSpy into the glass-walled radiation chamber in the first lab sector and snap a holograph of the suspended glowing isotope.',
            'Equip the CamSpy outside the radiation test room, fly it up to the glowing yellow isotope core in the center of the chamber, and press fire to capture the holograph.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'investigation-obj1-robots',
        'investigation',
        [
            'Those patrolling maintenance bots in the service bay have security clearance past the deadly corridor autoguns.',
            'Use the Data Uplink on the terminal controlling the cleaning bots, then walk right alongside the reprogrammed bot as it disables the hallway defenses.',
            'Find the maintenance bay computer console, hold fire with the Data Uplink until hacked, then stay within a few paces of the moving cleaning bot to pass safely through the laser/sentry hall.',
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'investigation-obj2-experiments',
        'investigation',
        [
            'Destroying lab consoles yourself triggers lockdowns — persuade the lab coat technicians in Sector 2 at gunpoint instead.',
            'Enter each of the three Sector 2 experiment rooms with weapon drawn so the scientist surrenders and powers down their apparatus; do not shoot them first.',
            'Walk into the three glass-walled experiment labs in Sector 2 aiming at each technician without firing until they walk over to their wall terminal and switch the experiment off.',
        ],
        { objInc: ['obj_2'], minDiff: 'special_agent' },
    ),
    node(
        'investigation-obj3-tech',
        'investigation',
        [
            'Check secured side rooms in the deeper lab sectors for prototype weaponry and defensive hardware before descending.',
            'Collect the experimental Shield Tech item and weapon prototypes locked inside the Sector 2/3 research vaults (using the Door Decoder where needed).',
            'Use the Door Decoder on the locked research vault door off the main lab corridor and pick up the Experimental Shield Tech and prototype weapon inside.',
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'investigation-obj4-caroll',
        'investigation',
        [
            'Keep advancing deeper past the heavy blast doors at the far end of the subterranean lab complex.',
            "Use the Door Decoder on the final high-security terminal door past Sector 3 and ride the lift down to Dr. Caroll's chamber.",
            "Equip the Door Decoder at the final encrypted blast door beyond the weapon-testing labs, wait for it to crack the lock, and walk up to Dr. Caroll's pod.",
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 1.3 dataDyne Central: Extraction --- */
    node(
        'extraction-obj0-foyer',
        'extraction',
        [
            'The lights are out across the ground-floor lobby — Night Vision helps spot dataDyne shock troopers guarding the elevator keycard.',
            'Clear the darkened lobby guards (Night Vision helps), pick up the dropped elevator keycard, and call the main foyer lift.',
            'Eliminate the shock troopers in the dark ground-floor lobby, grab the keycard dropped near the front stairs, and enter the unlocked foyer elevator.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'extraction-obj1-office-lift',
        'extraction',
        [
            'When the elevator stalls mid-tower, look for an office terminal on that floor that placed the emergency hold.',
            'Fight through the lower office floor to find the illuminated desk PC and interact with it to release the secondary office elevator.',
            'Exit the stalled lift onto the darkened office floor, locate the lit computer terminal in the side office suite, press Activate (`R`), and board the reactivated lift.',
        ],
        { objInc: ['obj_1'], minDiff: 'perfect_agent' },
    ),
    node(
        'extraction-obj2-hovercopter',
        'extraction',
        [
            'Before reaching the exposed rooftop helipad, watch for heavy ordnance carried by guards near the upper Penthouse.',
            'Grab the Rocket Launcher (or heavy explosives) near the upper penthouse stairs and shoot down the armored dataDyne gunship hovering outside.',
            'Climb toward the rooftop access stairs, collect the Rocket Launcher from the heavy guard/crate, step onto the outer walkway, and land two rockets on the hovering gunship.',
        ],
        { objInc: ['obj_2'], minDiff: 'special_agent' },
    ),
    node(
        'extraction-obj3-bodyguards',
        'extraction',
        [
            "Cassandra's elite personal guards are stationed in the top executive suite right below the helipad.",
            "Clear all blonde-haired elite bodyguards patrolling Cassandra's upper office suite and corridor.",
            "Enter Cassandra's top-floor office suite before heading onto the roof and eliminate every armed bodyguard stationed in the suite and adjoining stairs.",
        ],
        { objInc: ['obj_3'] },
    ),
    node(
        'extraction-obj4-helipad',
        'extraction',
        [
            'Once all indoor objectives and threats are handled, climb the final stairwell to the open air at the very top of the building.',
            'Ascend the top stairwell out onto the rooftop helipad landing zone.',
            'Follow the upward stairs from the executive floor out through the roof access door and step onto the center of the helipad.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 2.1 Carrington Villa: Hostage One --- */
    node(
        'villa-obj0-negotiator',
        'villa',
        [
            'Move fast right from the dock — two guards on the upper cliff terrace are about to execute the negotiator!',
            'Use your Sniper Rifle scope immediately from the starting jetty/boathouse path to take out the two guards standing beside the hostage above.',
            'Equip the Sniper Rifle as soon as you gain control, zoom in on the upper stone balcony ahead, and drop both dataDyne guards before they shoot the kneeling negotiator.',
        ],
        { objInc: ['obj_0'], diffs: ['agent', 'special_agent'] },
    ),
    node(
        'villa-obj1-snipers',
        'villa',
        [
            'Scan the terracotta rooftops, balconies, and cliffside perches around the courtyard with your Sniper Rifle zoom.',
            'Eliminate all dataDyne snipers stationed on the villa roofs and cliff ledges overlooking the main courtyard and walkway.',
            "Sweep the villa's upper roof tiles, archways, and outer cliff ledges using the Sniper Rifle (check both the front courtyard roofs and rear sea-facing ledges) until all rooftop snipers are down.",
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'villa-obj2-wind-gen',
        'villa',
        [
            "Follow the cables/buildings toward the rear cliffside tower housing the estate's wind turbine controls.",
            'Fight through the villa rooms to the circular Wind Generator building on the back cliff and flip the power switch inside.',
            'Go through the villa to the rear cliffside Wind Generator room, clear the guards inside, and activate the control console on the lower ring to restore basement power.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'villa-obj3-hackers',
        'villa',
        [
            "dataDyne technicians are using portable laptop terminals inside the villa's bedrooms/study — stop them before they finish.",
            'Search the upstairs villa rooms for the dataDyne hackers crouched over computer cases and eliminate them without destroying critical CI links.',
            'Head into the upper-floor bedrooms/study of the main villa building and eliminate the dataDyne hacker operatives working at the terminal desks.',
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'villa-obj4-capture-guard',
        'villa',
        [
            'One heavily armed guard deep in the wine cellars needs to be taken alive rather than shot.',
            'In the underground wine cellar bottles room, hold the lone patrolling guard at gunpoint (or disarm him) so he surrenders instead of killing him.',
            'Descend into the wine cellar tunnels beneath the villa, locate the commander guard among the wine racks, and confront/disarm him at close range without lethal gunfire until the objective completes.',
        ],
        { objInc: ['obj_4'], minDiff: 'perfect_agent' },
    ),
    node(
        'villa-obj5-carrington',
        'villa',
        [
            'Once power is restored from the wind generator, explore the deepest locked room in the underground wine cellar.',
            'Head down into the powered basement cellars past the wine racks and unlock the holding room where Daniel Carrington is kept.',
            'With the Wind Generator active, descend the villa stairs into the underground wine cellars, follow the tunnels to the locked holding door at the far end, clear the guards outside, and open the door to free Carrington.',
        ],
        { objInc: ['obj_5'] },
    ),

    /* --- 3.1 Chicago: Stealth (Flag-Gated) --- */
    node(
        'chicago-obj0-drop-point',
        'chicago',
        [
            "Carrington's recon team stashed an equipment case off the main streets — check quiet alleys or the underground storm drains depending on your difficulty.",
            'On Agent, check the underground storm drain ledges; on Special/Perfect Agent, search the recessed eastern side alleys behind the pond/bar area.',
            'Pick up the hidden Equipment Briefcase(s) (in the storm drain cache on Agent, or in the eastern recessed alley around X=1578, Z=-605 on higher difficulties) to obtain the Reprogrammer, Remote Mine, and Tracer Bug.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'chicago-obj1-limo-need-gear',
        'chicago',
        [
            "You don't have the tracking bug for the limousine yet — retrieve your drop-point briefcase first.",
            'Complete Objective 1 (Retrieve drop point equipment) first so you have the Tracer Bug in your gadget wheel.',
            'Collect the drop-point briefcases first to acquire the Tracer Bug before approaching the guarded limousine.',
        ],
        { objInc: ['obj_1', 'obj_0'], minDiff: 'perfect_agent', excInv: ['tracer_bug'] },
    ),
    node(
        'chicago-obj1-limo-place',
        'chicago',
        [
            'Agents watching the black limousine will fail the mission if they see you throw anything onto the car.',
            "Wait in the alley until the Bug Spotter agent faces away, then quietly toss the Tracer Bug onto the limousine's body.",
            'Equip the Tracer Bug, creep behind the parked limousine while the FBI/CIA guards look away, and throw it squarely onto the car hull without being spotted.',
        ],
        {
            objInc: ['obj_1'],
            minDiff: 'perfect_agent',
            reqInv: ['tracer_bug'],
            excFlags: ['tracerbug_placed'],
        },
    ),
    node(
        'chicago-obj2-escape-mine',
        'chicago',
        [
            "Look for a blocked exterior fire-escape doorway along the back of the G5 building — prep it now, don't blow it prematurely.",
            'Climb the exterior alley steps behind the G5 building and stick your Remote Mine squarely onto the sealed metal door without detonating it.',
            'Locate the recessed metal fire-exit door on the G5 exterior wall, equip the Remote Mine, and throw it onto the door surface — leave it undetonated for the next mission!',
        ],
        {
            objInc: ['obj_2'],
            minDiff: 'special_agent',
            reqInv: ['remote_mine'],
            excFlags: ['mine_placed'],
        },
    ),
    node(
        'chicago-obj3-diversion-reprogram',
        'chicago',
        [
            "Gunfire won't clear the G5 blockade — look for a parked automated hover-cab and check your hacking gadgets.",
            'Find the yellow V-Cab hover-taxi parked in the western courtyard, equip the Reprogrammer, and hack its autopilot.',
            'Walk up to the parked yellow V-Cab (around X=-1412, Z=1930), equip the Reprogrammer, and hold fire against the cab until its guidance computer is reprogrammed.',
        ],
        {
            objInc: ['obj_3'],
            reqInv: ['reprogrammer'],
            excFlags: ['taxi_reprogrammed', 'diversion_created'],
        },
    ),
    node(
        'chicago-obj3-diversion-wait',
        'chicago',
        [
            'Your hacked V-Cab is primed — head out toward the main street in front of the G5 building so the crash plays out.',
            'Leave the V-Cab courtyard toward the G5 patrol street; the cab will launch on its own and collide near the blockade.',
            'Walk out to the main road outside the G5 building and wait a moment as the reprogrammed V-Cab speeds down the street and crashes, drawing the guards out.',
        ],
        { objInc: ['obj_3'], reqFlags: ['taxi_reprogrammed'], excFlags: ['diversion_created'] },
    ),
    node(
        'chicago-obj4-enter-g5',
        'chicago',
        [
            'With the street guards distracted by the crash, slip down the G5 garage ramp — avoid hitting civilians and stop anyone running for the lift lock switch!',
            'Head down the southeast G5 parking ramp before a guard triggers the wall switch that seals the elevator.',
            'Run down the G5 garage ramp (southeast X=2151, Z=-1578), neutralize any guard sprinting toward the wall alarm switch without hitting civilians, and step into the elevator.',
        ],
        { objInc: ['obj_4'], reqFlags: ['diversion_created'], excFlags: ['in_elevator'] },
    ),

    /* --- 3.2 G5 Building: Reconnaissance --- */
    node(
        'g5-obj0-damping',
        'g5_building',
        [
            'CamSpy transmissions are being jammed right here in the lower garage/loading bays — look for a humming field generator.',
            'Search the lower G5 garage floors for the Damping Field Generator control unit and switch it off.',
            'Clear the guards in the G5 lower parking/storage level, locate the Damping Field Generator console in the side bay, and press Activate (`R`) to shut it down.',
        ],
        { objInc: ['obj_0'], minDiff: 'perfect_agent' },
    ),
    node(
        'g5-obj1-lasers',
        'g5_building',
        [
            'Red security laser grids block the upper corridors — trace their power back to wall control terminals guarded on the mid-floors.',
            'Locate and deactivate the laser grid control panels on the upper G5 floors to clear the path to the auditorium.',
            'Ascend from the garage into the office corridors, find the guarded security control consoles near the laser barriers, and switch each terminal off.',
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'g5-obj2-meeting',
        'g5_building',
        [
            "Don't walk into the conspirators' meeting room yourself — send your hovering camera drone through the vent/doorway.",
            'Stop outside the upper-floor meeting gallery, deploy the CamSpy, and fly it quietly inside to record the conspirators.',
            "Stand outside the boardroom entrance once the lasers are down, launch the CamSpy, hover into view of Cassandra and Trent's meeting, and press fire to record them.",
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'g5-obj3-safe',
        'g5_building',
        [
            "After the meeting concludes, follow the stairs to the high-security vault housing the giant wall safe — you'll need a safe-cracking gadget.",
            "Place the Safe Cracker / Door Decoder onto the vault control panel and defend the hall until the giant safe swings open, then grab Dr. Caroll's backup disk.",
            "Enter the upper vault room, attach your decoder/cracker gadget to the safe's control pad, hold off incoming guards while it works, and collect the Backup Disk inside.",
        ],
        { objInc: ['obj_3'] },
    ),
    node(
        'g5-obj4-exit',
        'g5_building',
        [
            'Remember the exterior fire escape you prepared back in Chicago? Look for that blocked exit route.',
            'Detonate the mine / clear the stairwell fire-escape exit door and step out onto the exterior fire escape.',
            'Head to the rear emergency exit door (triggering the Remote Mine / charges to blow the jammed door open from a safe distance) and run out onto the fire escape.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 4.1 Area 51: Infiltration --- */
    node(
        'infil-obj0-radar',
        'infiltration',
        [
            'Look for the bunker tower housing the surface Air Intercept Radar dish console before heading underground.',
            'Fight across the desert surface trenches to the radar control bunker and shut down (or destroy) the radar terminal.',
            'Cross the canyon/outpost towers to the surface radar control room, clear the guards inside, and deactivate the Air Intercept Radar console.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'infil-obj1-comms',
        'infiltration',
        [
            'Near the radar outpost sits an external satellite dish — attach your Comms Rider gadget directly onto its transceiver.',
            'Walk out onto the exterior dish platform and place the Comms Rider onto the antenna hub without blowing up the dish.',
            'Equip the Comms Rider on the upper satellite dish walkway and attach it directly onto the communications antenna terminal.',
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'infil-obj2-interceptors',
        'infiltration',
        [
            'Automated hover-interceptors rest in a side launch bay — destroy or sabotage all of them before they can launch.',
            'Enter the robot interceptor bay and destroy all parked interceptor drones using explosives or gunfire from cover.',
            'Gain access to the interceptor storage hangar and destroy every single parked hover-interceptor unit before advancing to the main hangar lift.',
        ],
        { objInc: ['obj_2'], minDiff: 'perfect_agent' },
    ),
    node(
        'infil-obj3-lift',
        'infiltration',
        [
            'Use explosives or a captured hoverbike/keycard to breach the sealed blast doors leading to the main underground hangar lift.',
            'Plant Mining Explosives on the cracked blast door / wall panel (or ride the elevator access ramp) to open the hangar lift shaft.',
            'Use the Mining Explosives on the Weakened Blast Door / access seal, stand clear of the blast, and ride the main freight lift down into the hangar.',
        ],
        { objInc: ['obj_3'] },
    ),
    node(
        'infil-obj4-spy',
        'infiltration',
        [
            'Your disguised Carrington Institute contact is waiting down inside the subterranean hangar bays — keep your trigger finger in check!',
            'Explore the lower hangar side rooms and walk up to Jonathan (the friendly CI operative) without shooting him.',
            'Descend the hangar lift, clear hostile guards in the bay, and enter the side locker/storage room to meet the CI spy face-to-face.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 4.2 Area 51: Rescue --- */
    node(
        'rescue-obj0-records',
        'rescue',
        [
            'Look for the computer mainframe room in the upper lab ring and destroy the data banks holding alien research records.',
            'Shoot or plant a charge on the glowing wall computer banks in the records room until all terminals spark out.',
            'Locate the data processing room off the main laboratory corridor and destroy the marked mainframe computer terminals.',
        ],
        { objInc: ['obj_0'], minDiff: 'perfect_agent' },
    ),
    node(
        'rescue-obj1-evidence',
        'rescue',
        [
            'An X-Ray Scanner helps spot hidden switches and concealed wall compartments in the laboratory offices.',
            'Use the X-Ray Scanner to find hidden door switches in the research offices and retrieve the conspiracy Research Tape.',
            'Equip the X-Ray Scanner in the lab office sector to spot concealed wall switches through partitions, open the secret room, and pick up the Research Data Tape.',
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'rescue-obj2-disguise',
        'rescue',
        [
            'Getting past the biometric checkpoint into the restricted medical wing requires looking like one of their own scientists — unarmed!',
            'Obtain a Lab Technician Disguise (from locker crates or knocking out a lone tech) and put your gun away before approaching the guard at the security glass.',
            'Equip the Lab Technician Disguise (ensuring no weapon is drawn and no guards saw you change), then walk calmly up to the security booth guard so he unlocks the restricted medical wing.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'rescue-obj3-autopsy',
        'rescue',
        [
            'Inside the restricted medical wing, gain clearance into the central cryo/autopsy theater.',
            'Follow the medical corridors (using your disguise or keycard from the head doctor) to unlock the Autopsy Lab doors.',
            'Inside the medical sector, obtain the autopsy access keycard (or let the fooled technician open the inner lock) and enter the central Autopsy Lab.',
        ],
        { objInc: ['obj_3'] },
    ),
    node(
        'rescue-obj4-survivor',
        'rescue',
        [
            'Locate the cryo-containment table deep in the autopsy complex to free the crash survivor.',
            "Eliminate the guards inside the containment chamber and activate the console beside the alien survivor's pod.",
            'Enter the inner cryo-chamber of the Autopsy Lab, clear the armed guards, and walk up to the containment gurney to rescue Elvis.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 4.3 Area 51: Escape --- */
    node(
        'escape-obj0-medpack',
        'escape',
        [
            "Elvis's wounded protector needs specialized alien medical gear stored in a side containment vault before you can revive him.",
            'Search the side cryo/storage labs off the lower corridors to collect the Maian Medpack (Autosurgeon).',
            'Before heading all the way out, detour into the side alien-tech containment room and pick up the glowing Maian Medpack.',
        ],
        { objInc: ['obj_0'], minDiff: 'perfect_agent' },
    ),
    node(
        'escape-obj1-spy',
        'escape',
        [
            'Push out of the locked-down medical halls to link up with Jonathan, who has secured hoverbikes for the breakout.',
            'Fight along the base corridors while protecting Elvis until you meet Jonathan near the garage ramps.',
            'Escort Elvis out of the lab halls to the ramp junction where Jonathan is holding off Area 51 troops.',
        ],
        { objInc: ['obj_1'] },
    ),
    node(
        'escape-obj2-hangar',
        'escape',
        [
            'Follow the long underground service tunnels toward the cavernous saucer hangar bay.',
            'Ride the hoverbike (or sprint) up the blast-door ramps into the secret alien saucer hangar.',
            'Navigate the long tunnel network to the central saucer hangar bay and open the main hangar access doors.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'escape-obj3-revive',
        'escape',
        [
            'Check the medical gurney near the saucer hangar — if you found the Maian Medpack, use it on the unconscious Maian bodyguard.',
            'Equip the Maian Medpack next to the fallen Maian bodyguard in the side bay to revive him.',
            'Walk up to the unconscious Maian on the examination table, select the Maian Medpack from your inventory, and use it on him.',
        ],
        { objInc: ['obj_3'], minDiff: 'special_agent' },
    ),
    node(
        'escape-obj4-escape',
        'escape',
        [
            "The hangar's outer flight doors must be opened from the upper control room before the saucer can launch!",
            "Climb to the upper hangar control booth, activate both door switches to open the exit bay, and return to Elvis's saucer before time runs out.",
            'Head up the ramps overlooking the saucer bay, activate the hangar door consoles to open the outer blast doors, and run back down to the saucer ramp with Elvis.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 5.1 Air Base: Espionage --- */
    node(
        'airbase-obj0-disguise',
        'air_base',
        [
            "You can't walk into the terminal armed in snow gear — look around the snowy perimeter cliffs for an off-duty crew member.",
            'Disarm or knock out the stewardess/official arriving near the outer cabin/lift without killing civilians, put on the Stewardess Uniform, and walk unarmed into the main lobby.',
            'Locate the stewardess on the snowy exterior path, knock her out unarmed to take the Stewardess Uniform, equip it, and enter the Air Base reception lobby.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'airbase-obj1-checkin',
        'air_base',
        [
            'Airport X-ray scanners will trigger alarms if you carry your equipment suitcase straight through security!',
            'Find your equipment case and check it in at the baggage conveyor counter so it bypasses the metal detectors and meets you aboard the plane.',
            'Pick up the Equipment Suitcase (without letting guards see you hold weapons), carry it to the luggage check-in desk in the lobby, and place it onto the baggage conveyor belt.',
        ],
        { objInc: ['obj_1'], minDiff: 'special_agent' },
    ),
    node(
        'airbase-obj2-security',
        'air_base',
        [
            "Disable the base's security monitoring computers upstairs before heading down the boarding tram.",
            'Slip into the upper security control office and use the Mine/Data Uplink/console switch to subvert the monitoring mainframe.',
            'Go upstairs from the main terminal hall into the security control room and sabotage/shut down the wall monitoring terminal.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'airbase-obj3-flightplans',
        'air_base',
        [
            "The President's routing documents are locked inside an upstairs office wall safe.",
            'Locate the safe in the executive office upstairs, crack/open it, and grab the Flight Plans inside.',
            'Enter the locked upstairs office suite, open the wall safe using the Door Decoder / Safe Cracker, and collect the Flight Plans.',
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'airbase-obj4-board',
        'air_base',
        [
            'Descend to the underground transit tram and ride it out to the tarmac hangar where Air Force One is parked.',
            'Take the lower-level shuttle/escalators to the tarmac hangar and walk up the boarding ramp into Air Force One.',
            'Head through the security gate down to the transit tube, ride across to the main aircraft hangar, climb the boarding stairs/lift, and enter Air Force One.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 5.2 Air Force One: Antiterrorism --- */
    node(
        'af1-obj0-equipment',
        'air_force_one',
        [
            "Your checked luggage was loaded into the aircraft's lower cargo hold.",
            'Take the forward or aft service lift down to the lower baggage hold and pick up your stowed Equipment Suitcase.',
            'Descend to the bottom cargo deck of Air Force One, walk over to the luggage racks, and collect your checked Equipment Suitcase.',
        ],
        { objInc: ['obj_0'], minDiff: 'special_agent' },
    ),
    node(
        'af1-obj1-find-president',
        'air_force_one',
        [
            "Search the mid-deck presidential staterooms and conference cabins to warn the President of Trent's plot.",
            'Head to the mid-deck Presidential quarters and show him the conspiracy evidence (Research Tape) if on higher difficulties.',
            'Locate the President in his mid-deck cabin/lounge and speak with him to alert him before dataDyne breaches the plane.',
        ],
        { objInc: ['obj_1'] },
    ),
    node(
        'af1-obj2-pod',
        'air_force_one',
        [
            "Escort the President down toward the lower-deck emergency escape pod — clear hijackers ahead of him so he doesn't take stray fire!",
            'Lead the President down the stairs/lift to the lower aft section where the white escape capsule bay sits.',
            "Sweep the path from the Presidential cabin down to the lower-deck Escape Pod bay, protect the President from Trent's guards, and let him board the pod.",
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'af1-obj3-flightpath',
        'air_force_one',
        [
            'With the cockpit compromised, climb to the upper flight deck and re-engage the autopilot.',
            'Head up the forward spiral stairs to the cockpit and activate the autopilot navigation console.',
            "Go up to the top-deck cockpit at the nose of Air Force One, clear any hijackers inside, and press Activate (`R`) on the pilot's flight control panel.",
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'af1-obj4-ufo',
        'air_force_one',
        [
            'An alien craft has clamped onto the tail umbilical in the lower cargo bay — sever that docking tube!',
            'Plant a Remote/Timed Mine on the glowing umbilical docking clamp at the rear of the cargo hold and detonate it from a safe distance.',
            'Go to the rear of the lower cargo hold where the pulsing alien umbilical attaches, throw a Mine onto the valve/clamp, step back behind the bulkhead, and detonate it.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 5.3 Crash Site: Confrontation --- */
    node(
        'crash-obj0-scanner',
        'crash_site',
        [
            "Search the snowy wreckage pieces scattered near the downed escape pod / fuselage for the President's tracking scanner.",
            'Locate the silver briefcase / Presidential Medical Scanner lying in the snow near the crashed pod.',
            'Follow the snowy canyon path from your start toward the smoking escape pod wreckage and pick up the Presidential Scanner.',
        ],
        { objInc: ['obj_0'], minDiff: 'special_agent' },
    ),
    node(
        'crash-obj1-beacon',
        'crash_site',
        [
            'Find the intact tail/fuselage section of Air Force One and power up its emergency rescue transmitter.',
            'Enter the crashed Air Force One fuselage section and activate the Distress Beacon console inside.',
            'Locate the accessible cabin wreckage of Air Force One in the snowy basin and press Activate (`R`) on the emergency beacon terminal.',
        ],
        { objInc: ['obj_1'] },
    ),
    node(
        'crash-obj2-jammer',
        'crash_site',
        [
            'Enemy forces set up a portable saucer/dish jammer blocking your distress signal — follow the canyon caves to their camp.',
            'Use the R-Tracker / Horizon Scanner to locate the guarded enemy jamming array in the snowy clearing and shut it down.',
            'Fight into the guarded Skedar/Blonde clearing housing the alien jamming dish and deactivate or destroy the jammer console.',
        ],
        { objInc: ['obj_2'], minDiff: 'perfect_agent' },
    ),
    node(
        'crash-obj3-clone',
        'crash_site',
        [
            'Be careful — there are *two* Presidents in the snow caves! Your Medical Scanner reveals which signature is the fake clone.',
            'Equip the Presidential Scanner to distinguish the hostile clone from the real President, then eliminate ONLY the clone.',
            "Use the Presidential Scanner radar readout to track down the fake President clone (guarded by Mr. Blonde's men in the upper cave tunnels) and take him out without harming the real President.",
        ],
        { objInc: ['obj_3'] },
    ),
    node(
        'crash-obj4-rescue-pres',
        'crash_site',
        [
            'Find the real injured President hiding in the snowy ravines and escort him to safety.',
            'Use the Presidential Scanner to locate the real President, then lead him away from patrols to the extraction point.',
            'Locate the real President crouching in the secluded snow canyon, clear pursuing snipers/troops along the path, and escort him to the rescue zone.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 6.1 Pelagic II: Exploration --- */
    node(
        'pelagic-obj0-power',
        'pelagic_ii',
        [
            "Work your way below decks to the ship's engine/generator room — remember to flip switches rather than shooting critical consoles!",
            'Find the main power generator room on the lower engineering deck and shut down the primary power switches.',
            "Descend into Pelagic II's engineering deck, clear the guards around the reactor/generator core, and press Activate (`R`) on the power control panels.",
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'pelagic-obj1-labs',
        'pelagic_ii',
        [
            'Scientists in the onboard laboratories will wipe data if startled — hold them up or secure the research drives cleanly.',
            'Enter the lower research labs carefully so the scientists surrender their research data without triggering an erase.',
            'Head to the laboratory suites on the lower research deck, neutralize armed guards first without hitting scientists, and collect/secure the lab research data.',
        ],
        { objInc: ['obj_1'], minDiff: 'perfect_agent' },
    ),
    node(
        'pelagic-obj2-gps',
        'pelagic_ii',
        [
            "Climb to the vessel's upper command bridge to take the ship off its programmed coordinates.",
            'Clear the Pelagic II bridge crew (avoiding stray shots into fragile consoles) and switch off both the GPS and Autopilot panels.',
            'Ascend to the upper helm/bridge of Pelagic II and press Activate (`R`) on the illuminated GPS and Autopilot consoles at the front helm.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'pelagic-obj3-moonpool',
        'pelagic_ii',
        [
            'Before heading down to the diving bay, unlock the heavy Moon Pool elevator from its security control room.',
            'Locate the Moon Pool lift control terminal on the mid-lower deck and activate it.',
            'Find the security booth overlooking/adjoining the Moon Pool access corridor and flip the Moon Pool Lift activation switch.',
        ],
        { objInc: ['obj_3'], minDiff: 'special_agent' },
    ),
    node(
        'pelagic-obj4-elvis',
        'pelagic_ii',
        [
            'Head all the way down to the cavernous Moon Pool diving bay at the bottom of the ship to meet Elvis.',
            'Ride the unlocked Moon Pool lift down to the submersible bay and link up with Elvis.',
            'With all upper objectives done, take the Moon Pool lift to the bottom diving bay, clear the remaining guards, and step up to Elvis.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 6.2 Deep Sea: Nullify Threat --- */
    node(
        'deepsea-obj0-portals',
        'deep_sea',
        [
            "The sunken Cetan ship's glowing teleporters are offline — protect Elvis while he works on the alien consoles!",
            'Escort Elvis through the flooded lower corridors and guard him from invisible/cloaked Skedar while he reactivates the teleportals.',
            'Follow Elvis to the teleportal control nodes (use IR Scanner / FarSight to spot cloaked Skedar ambushes) and keep him alive until the portals light up.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'deepsea-obj1-megaweapon',
        'deep_sea',
        [
            'Step through the activated teleportal network to reach the central Cetan Megaweapon core chamber.',
            'Locate the massive glowing Megaweapon core and shut down/destroy its control couplings.',
            "Use the reactivated teleporters to reach the cavernous Cetan Megaweapon chamber and disable the weapon's primary control nodes.",
        ],
        { objInc: ['obj_1'] },
    ),
    node(
        'deepsea-obj2-control',
        'deep_sea',
        [
            "Clear and secure the upper alien command deck so dataDyne/Skedar forces can't re-arm the ship.",
            'Eliminate all hostile operatives inside the Cetan control room and activate the override console.',
            "Enter the Cetan ship's upper control bridge, wipe out the shock troopers/Skedar inside, and secure the command terminal.",
        ],
        { objInc: ['obj_2'], minDiff: 'special_agent' },
    ),
    node(
        'deepsea-obj3-caroll',
        'deep_sea',
        [
            'Dr. Caroll has been reprogrammed by dataDyne — insert the backup personality disk you recovered from the G5 safe!',
            'Find Dr. Caroll at the central terminal, equip the Backup Disk, and upload his original personality before he finishes cracking the ship.',
            "Approach Dr. Caroll's hover-unit in the inner chamber, select Dr. Caroll's Backup Disk from your inventory, and use it directly on him.",
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'deepsea-obj4-escape',
        'deep_sea',
        [
            'The sunken vessel is destabilizing — sprint with Elvis toward the emergency escape pods!',
            'Follow the corridors out of the core chamber to the escape bay before the hull collapses.',
            'Once all objectives are green, run through the exit teleportal/corridor with Elvis to the escape airlock.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 7.1 Carrington Institute: Defense --- */
    node(
        'defense-obj0-autoguns',
        'defense',
        [
            "Skedar boarding parties shut down the Institute's ceiling turrets — terminals on the upper ring bring them back online.",
            'Visit the three recessed computer terminals around the upper foyer/corridors to reactivate the automatic defenses.',
            'Run along the upper walkways of the Carrington Institute and press Activate (`R`) on each of the three defense-grid wall terminals so friendly autoguns mow down attackers.',
        ],
        { objInc: ['obj_0'], minDiff: 'special_agent' },
    ),
    node(
        'defense-obj1-hostages',
        'defense',
        [
            'Institute staff are being held at gunpoint inside the training rooms and offices — burst in fast and aim carefully!',
            'Check the Firing Range, Device Lab, and upstairs offices, eliminating the captors before they execute the kneeling hostages.',
            'Methodically breach each office and lower lab room (using Combat Boost if needed for clean headshots) to free every hostage group.',
        ],
        { objInc: ['obj_1'] },
    ),
    node(
        'defense-obj2-weapon',
        'defense',
        [
            'The Firing Range vault holds a powerful prototype weapon — rescue the technician there or open the range lock to claim it.',
            'Head into the Firing Range on the lower level and collect the experimental RCP120 / Devastator prototype from the booth.',
            'Save the Firing Range specialist / enter the Firing Range booth downstairs and pick up the experimental weapon sitting on the counter.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'defense-obj3-info',
        'defense',
        [
            "Sensitive files in Carrington's upstairs office safe must not fall into enemy hands.",
            "Go to Daniel Carrington's private office on the top floor, open the wall safe, and destroy the sensitive files inside.",
            "Ascend to Carrington's office on the top ring, activate the hidden wall safe switch behind the desk, and shoot/destroy the documents inside.",
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'defense-obj4-bomb',
        'defense',
        [
            "A massive Skedar explosive has been planted aboard the ship in the main Hangar — you'll need a hacking tool to defuse it.",
            'Head down to the giant Hangar bay, equip the Data Uplink (or R-Tracker/defuser), and disarm the ticking Skedar bomb inside the dropship.',
            'Fight into the main Hangar at the bottom of the Institute, board the parked Skedar/dropship bay where the bomb sits, and use the Data Uplink on the bomb until disarmed.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 8.1 Attack Ship: Covert Assault --- */
    node(
        'ship-obj0-shields',
        'attack_ship',
        [
            "You start stealthily with Maian weapons — slip down toward the ship's shield generator room to drop its outer barrier.",
            'Locate the glowing Shield Generator chamber and deactivate or destroy the shield power nodes.',
            "Navigate from the detention/hangar corridors to the Attack Ship's Shield Generator room and shut down the shield control consoles.",
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'ship-obj1-hangar',
        'attack_ship',
        [
            "Elvis's craft is waiting outside the bay — look for the elevated control booth overlooking the main docking hangar.",
            'Climb to the hangar observation booth and activate the manual override switch to open the outer hangar bay doors.',
            "Enter the upper control gallery overlooking the Attack Ship's docking hangar and press Activate (`R`) on the door console.",
        ],
        { objInc: ['obj_1'], minDiff: 'perfect_agent' },
    ),
    node(
        'ship-obj2-nav',
        'attack_ship',
        [
            'Once Elvis lands and joins you, escort him safely to the holographic Star Map chamber.',
            'Protect Elvis from Skedar warriors as you lead him to the central Navigation / Star Map room and cover him while he reads the map.',
            'Clear the corridors between the hangar and the spherical Star Map chamber so Elvis can walk up to the navigational holoprojector undisturbed.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'ship-obj3-engines',
        'attack_ship',
        [
            "Head aft toward the ship's massive propulsion cores to bring the vessel to a dead stop.",
            'Enter the twin Engine Rooms and shoot/sabotage the exposed glowing engine relays.',
            'Fight into the aft engineering section and destroy all exposed glowing power relays along the main engine pistons.',
        ],
        { objInc: ['obj_3'], minDiff: 'special_agent' },
    ),
    node(
        'ship-obj4-bridge',
        'attack_ship',
        [
            'Take the central lift up to the command bridge at the top of the ship and eliminate the Skedar bridge commanders.',
            'Ride the lift to the Attack Ship Bridge and defeat every Skedar commander guarding the helm (watch out for Rocket Launchers!).',
            'Ascend the main bridge lift, use cover and Phoenix/Callisto high-rate fire to eliminate all armored Skedar on the command bridge until Elvis takes the helm.',
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- 9.1 Skedar Ruins: Battle Shrine --- */
    node(
        'ruins-obj0-targets',
        'skedar_ruins',
        [
            'Not every stone pillar in the outer courtyard is active — scan the obelisks first before tossing your limited Target Amplifiers!',
            'Equip the R-Tracker to identify which three surface pillars show active shield readings, then throw one Target Amplifier onto each of those three.',
            'Use the R-Tracker radar in the outer canyon to find the three active shield obelisks (indicated by strong dots on the tracker) and attach one Target Amplifier high on each pillar.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'ruins-obj1-bridge',
        'skedar_ruins',
        [
            'Look for a structurally weak cracked wall in the outer shrine (IR Scanner helps), then find the twin switches across the chasm.',
            'Blow open the cracked temple wall with an explosive, cross into the ravine chamber, and activate the bridge switches to extend the retractable crossing.',
            'Use explosives (Phoenix/Devastator/grenade) on the discolored weak wall section to enter the temple, then trigger the switches flanking the chasm to extend the bridge.',
        ],
        { objInc: ['obj_1'] },
    ),
    node(
        'ruins-obj2-sanctum',
        'skedar_ruins',
        [
            'Navigate the dark subterranean temple labyrinth beyond the bridge — watch for floor symbols and Reaper-wielding Skedar.',
            'Follow the underground shrine passages past the sacrificial altar rooms to unlock the giant doors of the Inner Sanctum.',
            'Descend into the lower temple corridors, solve/activate the sanctum seal mechanisms while clearing Skedar ambushes, and open the Inner Sanctum portal.',
        ],
        { objInc: ['obj_2'], minDiff: 'special_agent' },
    ),
    node(
        'ruins-obj3-army',
        'skedar_ruins',
        [
            'Hidden beneath the temple sits a stasis chamber holding dormant Skedar warriors — wipe it out before confronting the King.',
            'Locate the secret incubation/stasis gallery off the lower labyrinth and use the Skedar Bomb / explosives to destroy the sleeping army.',
            'Find the side cavern housing rows of dormant Skedar pods, toss the Skedar Bomb (or heavy explosives) into the chamber, and retreat before detonation.',
        ],
        { objInc: ['obj_3'], minDiff: 'perfect_agent' },
    ),
    node(
        'ruins-obj4-leader',
        'skedar_ruins',
        [
            "Inside the final arena, direct weapon fire bounces off the Skedar King's personal shield — look at what's behind him on the balcony!",
            'When the Skedar King raises his hands to draw power from the giant sacred statue behind him, shoot the breaking segments of the statue instead of shooting him directly.',
            "Dodge the King's rockets in the Inner Sanctum, wait for him to channel energy from the towering Skedar effigy behind the altar, and blast each glowing/vulnerable piece of the statue with heavy weapons (Callisto high-impact / Slayer / Phoenix) until the statue collapses.",
        ],
        { objInc: ['obj_4'] },
    ),

    /* --- Special Assignments --- */
    node(
        'mbr-obj0-lift',
        'mbr',
        [
            'As Mr. Blonde in disguise, slip over to the basement laboratory elevator and rig it with your explosive charge before drawing gunfire.',
            'Walk calmly to the ground-floor rear service lift leading to the labs, equip the Skedar Bomb / Explosive, and plant it inside the lift.',
            'Keep your disguise intact on the ground floor, open the rear security corridor behind reception, and plant the Explosive Device inside the laboratory elevator cab.',
        ],
        { objInc: ['obj_0'], minDiff: 'special_agent' },
    ),
    node(
        'mbr-obj1-captain',
        'mbr',
        [
            'Track down the dataDyne security Captain stationed on the mid-upper office floors and eliminate him.',
            'Ride the tower lifts up to the security office level and take out the dataDyne Captain.',
            'Ascend to the security command floor in the dataDyne tower and eliminate the armored dataDyne Captain.',
        ],
        { objInc: ['obj_1'], minDiff: 'perfect_agent' },
    ),
    node(
        'mbr-obj2-cassandra',
        'mbr',
        [
            'Do NOT shoot Cassandra — confront her in her top-floor office unarmed/at close range and force her up to the rooftop helipad!',
            "Go to Cassandra De Vries's top-floor office, disarm/punch her to take her hostage, and escort her alive up the stairs onto the helipad.",
            "Reach Cassandra's executive suite near the top of the tower, clear her guards without hitting her, subdue her non-lethally so she marches ahead, and lead her out onto the rooftop helipad.",
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'sos-obj0-experiment',
        'maian_sos',
        [
            'Playing as Elvis with regenerating health low at the start — break out of the medical ward and destroy the captured Maian corpse table.',
            'Find a weapon quickly, fight back into the Autopsy/Medical chamber, and use explosives to destroy the examination table holding the deceased Maian.',
            "Escape the holding room in Area 51's medical sector, grab explosives/heavy weapons from guards, and blow up the autopsy gurney carrying the Maian Ambassador's remains.",
        ],
        { objInc: ['obj_0'], minDiff: 'special_agent' },
    ),
    node(
        'sos-obj1-saucer',
        'maian_sos',
        [
            "Head down to the main Area 51 hangar bay and destroy your captured saucer so humans can't reverse-engineer it.",
            'Fight down into the saucer hangar and fire rockets/explosives at the parked Maian saucer until it detonates.',
            'Take the freight ramps/lift down to the Area 51 saucer hangar, acquire a Rocket Launcher or heavy explosives, and destroy the saucer in the center of the bay.',
        ],
        { objInc: ['obj_1'], minDiff: 'perfect_agent' },
    ),
    node(
        'sos-obj2-distress',
        'maian_sos',
        [
            'Reach the surface/upper communications room in Area 51 to transmit a distress call to the Carrington Institute.',
            'Ascend toward the upper communications control room and activate the radio transmitter console.',
            'Fight up to the Area 51 communications bunker/control room, clear the guards inside, and activate the glowing distress signal terminal.',
        ],
        { objInc: ['obj_2'] },
    ),
    node(
        'war-obj-kings',
        'war',
        [
            'Keep moving with your Maian allies and focus heavy fire (Phoenix explosive shells / Callisto high-impact) on each Skedar King clone in turn!',
            'Stay in open lanes so Skedar rockets miss, let your Maian squad draw aggro, and unload secondary high-impact/explosive fire into the active Skedar King.',
            'Work upward through the Skedar chambers using Callisto high-impact mode and Phoenix explosive rounds to burn down Skedar King 1, 2 (Special Agent+), and 3 (Perfect Agent) one by one.',
        ],
        { objInc: ['obj_0'] },
    ),
    node(
        'duel-obj-arena',
        'duel',
        [
            'Use cover pillars and quick strafe-peeks in the Holo Training arena — each opponent gets dramatically faster and deadlier!',
            'Pre-aim head height around corners and fire immediately on sight; Trent Easton on Perfect Agent has lethal DY357 accuracy if you stand still.',
            'Use lean/strafe peeking around the Holo Arena walls to win each 1v1 duel in sequence: dataDyne Guard (Falcon 2), Jonathan Dark, and Trent Easton (DY357 Magnum).',
        ],
        { objInc: ['obj_0'] },
    ),
];
