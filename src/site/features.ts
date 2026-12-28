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
      ['Older worlds', 'Partial', 'Upgrade the world with vanilla 26.4’s --forceUpgrade first. Chunks still in an older format appear empty and stay untouched.'],
      ['World generation', 'Partial', 'Overworld and Nether terrain and structures generate. Decoration and some structure blocks differ from vanilla.', '/parity/#terrain'],
      ['Superflat', 'Works', 'Every vanilla preset and custom layers in generator-settings.'],
    ],
  },
  Villages: {
    title: 'Village life.',
    summary: 'Villagers find work, trade and restock. Raids run from the first horn to the hero’s gifts.',
    features: [
      ['Job sites', 'Works', 'Villagers claim beds and workstations.'],
      ['Trading', 'Works', 'Villagers restock offers at their job sites.'],
      ['Raids', 'Works', 'Bad Omen starts a raid with vanilla’s waves and boss bar. Villagers ring the bell and hide, and winning earns cheaper trades and gifts.'],
      ['Iron golems', 'Works', 'Villagers summon defenders. You can build your own too.'],
      ['Village visitors', 'Works', 'Wandering traders visit with their llamas. Zombie villagers spawn and can be cured.'],
    ],
  },
  Portals: {
    title: 'Through the portal.',
    summary: 'Players, mobs and items can reach the Nether. In the End, fight the dragon and raid the outer cities.',
    features: [
      ['Nether portals', 'Works', 'Players, mobs, items and vehicles travel through portals.'],
      ['Nether fluids', 'Works', 'Lava flows faster and further than in the Overworld. Water evaporates.'],
      ['The End', 'Works', 'Fight the dragon, take the exit home and cross gateways to the outer islands. In existing worlds, End chunks saved as void stay empty.', '/status/gaps/#end'],
      ['End generation', 'Works', 'Islands, obsidian spikes, chorus plants, End cities and their ships generate.'],
    ],
  },
  Farming: {
    title: 'On the farm.',
    summary: 'Grow crops, breed animals and carry fish home in a bucket.',
    features: [
      ['Crops', 'Works', 'Plant, grow and harvest crops such as wheat.'],
      ['Animal breeding', 'Works', 'Breed cows, sheep, pigs and chickens.'],
      ['Aquatic mob buckets', 'Works', 'Catch and release fish, axolotls and tadpoles with their name, health and appearance intact.'],
    ],
  },
  Survival: {
    title: 'Survival.',
    summary: 'Mining, crafting, enchanting and riding work.',
    features: [
      ['Mining and crafting', 'Works', 'Mine blocks, craft items and enchant equipment.'],
      ['Structure mobs', 'Works', 'Witches, cats and drowned come alive with the structures they generate in.'],
      ['Passengers', 'Works', 'Ride pigs and striders, and meet strider and spider jockeys.'],
    ],
  },
  Redstone: {
    title: 'Tick by tick.',
    summary: 'Try the repeater and observer circuits with the same redstone code the server uses.',
    features: [
      ['Circuits', 'Works', 'Wire, torches, repeaters, comparators and observers follow vanilla tick order.', '/parity/#redstone'],
      ['Pistons', 'Works', 'Quasi-connectivity works. Pistons push and launch entities, and a broken shulker box keeps its contents.'],
      ['Detector rails', 'Works', 'Minecarts trigger the rail and comparators read container carts through it.'],
      ['Daylight detectors', 'Works', 'Power follows vanilla through the day and as rain or thunder fades.'],
      ['Hoppers and droppers', 'Works', 'Transfers include brewing stands, composters, crafters, decorated pots, chiseled bookshelves, jukeboxes, shelves and container minecarts.'],
    ],
  },
  'Mods and plugins': {
    title: 'Extending Glowberry.',
    summary: 'Compile Rust mods into the server or reload WebAssembly plugins while players stay online.',
    features: [
      ['Fabric mods', 'Experimental', 'JoinLeaveMessages, Simple Warp TPA Home Back and RightClickHarvest with JamLib ran together, unmodified.', '/status/gaps/#fabric'],
      ['Fabric content mods', 'Missing', 'Farmer’s Delight and Carpet can’t run yet. Resource reloading and arbitrary Java reflection are unsupported.'],
      ['Rust mods', 'Partial', 'Compiled mods can hook into player block breaks and send client updates.', '/extensions/'],
      ['WebAssembly plugins', 'Partial', 'Hot reload, chat, registered commands and client updates work. Wider gameplay hooks are in development.', '/extensions/'],
      ['Data packs', 'Partial', 'Edit tags, recipes, advancements, functions, loot tables, predicates and item modifiers, then run /reload. Enchantments, trades, biomes and dimensions load at startup. Packs can’t add blocks, items or entities, and some world generation changes prevent startup.'],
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
