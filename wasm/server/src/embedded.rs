//! Single-owner host interface. One WASM instance owns one resident game.
use super::{Config, Shared, game::Game, world::World};
use glowberry_bake::zip::Archive;
use std::{cell::RefCell, collections::HashMap, io::Cursor, sync::Arc};

thread_local! {
    pub(crate) static PLAYER: RefCell<Option<Box<glowberry_anvil::PlayerData>>> = const { RefCell::new(None) };
    static CONFIG: RefCell<Option<Config>> = const { RefCell::new(None) };
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static BAKED: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static SURFACE: RefCell<Vec<u16>> = const { RefCell::new(Vec::new()) };
    static REGION: RefCell<Option<Region>> = const { RefCell::new(None) };
    static GAME: RefCell<Option<Game>> = const { RefCell::new(None) };
}

struct Region {
    shared: Arc<Shared>,
    world: World,
    player: Option<glowberry_anvil::PlayerData>,
}

pub(crate) type SaveResult<T> = Result<T, Box<dyn std::error::Error>>;

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|v| {
        v.resize(len, 0);
        v.as_mut_ptr()
    })
}

fn reply(text: String) -> *const u8 {
    output(text.into_bytes())
}

fn output(bytes: Vec<u8>) -> *const u8 {
    let ptr = bytes.as_ptr();
    OUTPUT.set(bytes);
    ptr
}
#[unsafe(no_mangle)]
pub extern "C" fn length() -> usize {
    OUTPUT.with_borrow(Vec::len)
}

const IMAGES: &[glowberry_bake::Spec] = &[
    glowberry_data::IMAGE,
    glowberry_terrain::IMAGE,
    glowberry_features::IMAGE,
    glowberry_structures::IMAGE,
];

fn bake(bytes: Vec<u8>) -> SaveResult<Vec<u8>> {
    let mut jar = Archive::open(Cursor::new(bytes))?;
    let language = jar
        .read("assets/minecraft/lang/en_us.json", 4 << 20)?
        .ok_or("Missing server language")?;
    let mut cache = (language.len() as u32).to_le_bytes().to_vec();
    cache.extend_from_slice(&language);
    let names: Vec<_> = jar
        .names()
        .filter(|p| {
            p.starts_with("data/minecraft/") && (p.ends_with(".json") || p.ends_with(".nbt"))
        })
        .map(str::to_owned)
        .collect();
    let mut files = HashMap::from([(String::from("assets/minecraft/lang/en_us.json"), language)]);
    for name in names {
        let value = jar.read(&name, 16 << 20)?.ok_or("missing resource")?;
        files.insert(name, value);
    }
    drop(jar);
    glowberry_bake::bake_memory(IMAGES, files, &mut cache)?;
    Ok(cache)
}

fn content(bytes: Vec<u8>, cached: bool) -> SaveResult<()> {
    let cache = if cached { bytes } else { bake(bytes)? };
    let (size, rest) = cache
        .split_first_chunk::<4>()
        .ok_or("Missing language size")?;
    let (language, images) = rest
        .split_at_checked(u32::from_le_bytes(*size) as usize)
        .ok_or("Truncated language data")?;
    glowberry_bake::open_memory(IMAGES, images)?;
    Game::embedded_language(language)?;
    if !cached {
        BAKED.set(cache);
    }
    Ok(())
}

#[unsafe(no_mangle)]
pub extern "C" fn take_baked() -> *const u8 {
    output(BAKED.take())
}

#[unsafe(no_mangle)]
pub extern "C" fn configure() -> *const u8 {
    let text = String::from_utf8_lossy(&INPUT.take()).into_owned();
    let config = match Config::embedded(&text) {
        Ok(config) => config,
        Err(error) => return reply(serde_json::json!({"error":error}).to_string()),
    };
    let settings = serde_json::json!({
        "name": config.world,
        "seed": config.seed.map(|n| n.to_string()),
        "flat": matches!(config.level_type, crate::config::LevelType::Flat),
        "radius": config.view_distance
    });
    CONFIG.set(Some(config));
    reply(settings.to_string())
}

#[unsafe(no_mangle)]
pub extern "C" fn initialise(seed: i64, cached: bool) -> *const u8 {
    let Some(mut config) = CONFIG.take() else {
        return reply("Missing server.properties".into());
    };
    config.seed = Some(seed);
    if let Err(e) = content(INPUT.take(), cached) {
        return reply(e.to_string());
    }
    let world = World::embedded(&config, seed);
    let shared = Arc::new(Shared {
        config,
        online: 1.into(),
        session_id: uuid::Uuid::new_v4(),
        admin: super::admin::AdminLists::embedded().into(),
        shutdown: tokio::sync::Notify::new(),
    });
    REGION.set(Some(Region {
        shared,
        world,
        player: None,
    }));
    reply(String::new())
}

#[unsafe(no_mangle)]
pub extern "C" fn is_flat() -> bool {
    REGION.with_borrow(|region| region.as_ref().unwrap().world.is_flat())
}

#[unsafe(no_mangle)]
pub extern "C" fn generate(x: i32, z: i32) -> *const u16 {
    REGION.with_borrow_mut(|region| {
        let world = &mut region.as_mut().unwrap().world;
        world.generate_embedded(x, z);
        let data = world.embedded_surface(x, z);
        let ptr = data.as_ptr();
        SURFACE.set(data);
        ptr
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn block_name(id: u16) -> *const u8 {
    reply(glowberry_data::BlockState(id).block().name().to_string())
}

#[unsafe(no_mangle)]
pub extern "C" fn start_game() {
    let Region {
        shared,
        world,
        player,
    } = REGION.take().unwrap();
    GAME.set(Some(Game::embedded(shared, world, player)));
}

/// A zero pointer and empty output indicate that a snapshot could not be made.
#[unsafe(no_mangle)]
pub extern "C" fn save_world() -> *const u8 {
    let bytes = GAME.with_borrow_mut(|game| game.as_mut()?.embedded_save().ok());
    match bytes {
        Some(bytes) => output(bytes),
        None => {
            OUTPUT.set(Vec::new());
            std::ptr::null()
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn restore_world() -> *const u8 {
    let bytes = INPUT.take();
    let result = REGION.with_borrow_mut(|region| -> SaveResult<()> {
        let region = region
            .as_mut()
            .ok_or("Initialise the server before restoring a world")?;
        if region
            .world
            .loaded(crate::world::chunk::ChunkPos { x: 0, z: 0 })
            .is_some()
        {
            return Err("Restore before generating chunks".into());
        }
        let seed = region.world.seed();
        match region.world.embedded_restore(&bytes) {
            Ok(player) => region.player = Some(player),
            Err(error) => {
                // A truncated stream may have contained several complete chunks.
                region.world = World::embedded(&region.shared.config, seed);
                return Err(error);
            }
        }
        Ok(())
    });
    reply(
        result
            .err()
            .map_or_else(String::new, |error| error.to_string()),
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn step() {
    GAME.with_borrow_mut(|g| g.as_mut().unwrap().embedded_tick());
}

#[unsafe(no_mangle)]
pub extern "C" fn stats() -> *const u8 {
    reply(GAME.with_borrow(|g| g.as_ref().unwrap().embedded_stats()))
}

#[unsafe(no_mangle)]
pub extern "C" fn command() -> *const u8 {
    let cmd = String::from_utf8(INPUT.take()).unwrap();
    reply(GAME.with_borrow_mut(|g| g.as_mut().unwrap().embedded_command(&cmd)))
}

#[unsafe(no_mangle)]
pub extern "C" fn surface(x: i32, z: i32) -> *const u16 {
    let data = GAME.with_borrow(|game| game.as_ref().unwrap().surface(x, z));
    let ptr = data.as_ptr();
    SURFACE.set(data);
    ptr
}
#[unsafe(no_mangle)]
pub extern "C" fn expand(x: i32, z: i32) -> *const u16 {
    GAME.with_borrow_mut(|g| g.as_mut().unwrap().expand(x, z));
    surface(x, z)
}

#[unsafe(no_mangle)]
pub extern "C" fn cave_tile(x: i32, z: i32, face: u32, y: i32) -> *const u16 {
    let tile = GAME.with_borrow(|g| g.as_ref()?.cave_tile(x, z, face, y));
    let Some(tile) = tile else {
        return std::ptr::null();
    };
    SURFACE.with_borrow_mut(|out| {
        out.clear();
        out.extend(tile);
        out.as_ptr()
    })
}

/// Return consecutive horizontal tiles, including both endpoints.
#[unsafe(no_mangle)]
pub extern "C" fn voxels(x: i32, z: i32, base: i32, top: i32) -> *const u16 {
    SURFACE.with_borrow_mut(|out| {
        out.clear();
        for y in base..=top {
            let tile = GAME
                .with_borrow(|g| g.as_ref()?.cave_tile(x, z, 0, y))
                .or_else(|| REGION.with_borrow(|r| r.as_ref()?.world.cave_tile(x, z, 0, y)));
            let Some(tile) = tile else {
                return std::ptr::null();
            };
            out.extend_from_slice(&tile);
        }
        out.as_ptr()
    })
}

// The map only needs chunks touched since its last read, including edits under leaves.
thread_local! {
    static DIRTY: RefCell<std::collections::HashSet<(i32,i32)>> = RefCell::default();
}

pub(crate) fn changed(x: i32, z: i32) {
    DIRTY.with_borrow_mut(|dirty| dirty.insert((x, z)));
}

#[unsafe(no_mangle)]
pub extern "C" fn take_change(x: i32, z: i32) -> bool {
    DIRTY.with_borrow_mut(|dirty| dirty.remove(&(x, z)))
}

#[cfg(browser_threads)]
#[unsafe(no_mangle)]
pub extern "C" fn terrain_workers(count: u32) -> u32 {
    if count == 0 {
        GAME.with_borrow_mut(|game| game.as_mut().unwrap().finish_generation());
        return 0;
    }
    REGION.with_borrow_mut(|r| {
        let region = r.as_mut().unwrap();
        region
            .world
            .terrain_workers(count, region.shared.config.view_distance)
    })
}
