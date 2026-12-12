type Feature = [name: string, status: 'Works' | 'Partial' | 'Missing' | 'Experimental', description: string, link?: string]
interface Area {
  title: string
  summary: string
  features: Feature[]
}

export const areas = {
  Worlds: {
    title: 'Bring a copy.',
    summary: 'Check the world version before you start. New chunks keep the features they were generated with.',
    features: [
      ['World saves', 'Works', 'Read and write normal and flat Java Edition 26.4 worlds.'],
      ['Older worlds', 'Missing', 'Older chunks and upgraded chunks awaiting biome regeneration appear empty and stay untouched.'],
      ['World generation', 'Partial', 'Overworld and Nether terrain and structures generate. Decoration and some structure blocks differ from vanilla.', '/parity/#terrain'],
      ['Superflat', 'Partial', 'New flat worlds use the classic preset. Custom layers in generator-settings are missing.'],
    ],
  },
  Villages: {
    title: 'Village life.',
    summary: 'Villagers find work, trade and restock. You won’t see a raid yet.',
    features: [
      ['Job sites', 'Works', 'Villagers claim beds and workstations.'],
      ['Trading', 'Works', 'Villagers restock offers at their job sites.'],
      ['Raids', 'Missing', 'Entering a village won’t trigger a raid.'],
      ['Iron golems', 'Missing', 'Villages don’t spawn their own defenders.'],
      ['Village visitors', 'Missing', 'Zombie villagers and wandering traders are absent.'],
    ],
  },
  Portals: {
    title: 'Through the portal.',
    summary: 'Players can reach the Nether. The End opens onto an empty world if you enable it.',
    features: [
      ['Nether portals', 'Partial', 'Players can travel through portals. Mobs and items stay behind.'],
      ['Nether fluids', 'Partial', 'Lava flows at Overworld speed and water stays in place.'],
      ['The End', 'Experimental', 'Off by default. Players arrive on an obsidian platform in the void. Saved void chunks will stay empty.'],
      ['End generation', 'Missing', 'Islands, structures, the dragon fight and a natural exit portal are missing.'],
    ],
  },
  Farming: {
    title: 'On the farm.',
    summary: 'Grow crops and breed animals. Some farms still need mob and redstone behaviour that’s missing.',
    features: [
      ['Crops', 'Works', 'Plant, grow and harvest crops such as wheat.'],
      ['Animal breeding', 'Works', 'Breed cows, sheep, pigs and chickens.'],
      ['Aquatic mob buckets', 'Partial', 'Buckets place water without releasing the mob.'],
    ],
  },
  Survival: {
    title: 'Survival.',
    summary: 'Mining, crafting and enchanting work. Some mobs still only exist in the save.',
    features: [
      ['Mining and crafting', 'Works', 'Mine blocks, craft items and enchant equipment.'],
      ['Structure mobs', 'Partial', 'Witches, cats and drowned stay in the save without joining the simulation.'],
      ['Passengers', 'Missing', 'Riding striders, strider jockeys and spider jockeys need passenger support.'],
    ],
  },
  Redstone: {
    title: 'Tick by tick.',
    summary: 'Try the repeater and observer circuits with the same redstone code the server uses.',
    features: [
      ['Circuits', 'Works', 'Wire, torches, repeaters, comparators and observers follow vanilla tick order.', '/parity/#redstone'],
      ['Pistons', 'Partial', 'Quasi-connectivity works. Pistons can’t push entities and breaking a shulker box loses its contents.'],
      ['Detector rails', 'Missing', 'Minecarts can’t trigger a detector rail signal.'],
      ['Daylight detectors', 'Partial', 'Timing can drift by a few ticks as rain or thunder fades in or out.'],
      ['Hoppers and droppers', 'Partial', 'Transfers exclude brewing stands, composters, crafters, decorated pots, chiseled bookshelves, jukeboxes, shelves and minecarts.'],
    ],
  },
  'Mods and plugins': {
    title: 'Extending Glowberry.',
    summary: 'Compile Rust mods into the server or reload WebAssembly plugins while players stay online.',
    features: [
      ['Fabric mods', 'Experimental', 'JoinLeaveMessages, Simple Warp TPA Home Back and RightClickHarvest with JamLib ran together, unmodified.', '/status/gaps/#fabric'],
      ['Fabric content mods', 'Missing', 'Farmer’s Delight and Carpet can’t run yet. Resource reloading and arbitrary Java reflection are unsupported.'],
      ['Rust mods', 'Partial', 'Compiled mods can hook into player block breaks.', '/extensions/'],
      ['WebAssembly plugins', 'Partial', 'Hot reload, chat and registered commands work. Wider gameplay hooks are in development.', '/extensions/'],
      ['Data packs', 'Partial', 'Changes need a restart. Packs can’t add blocks, items or entities. World generation changes can prevent startup.'],
    ],
  },
  'Browser demo': {
    title: 'In your browser.',
    summary: 'Run a local Overworld with one player. The map centres on chunk 0, 0, which can differ from spawn.',
    features: [
      ['Browser demo', 'Partial', 'Single player only. Multiplayer, dimension travel and plugin loading are unavailable.', '/demo/'],
    ],
  },
} satisfies Record<string, Area>
