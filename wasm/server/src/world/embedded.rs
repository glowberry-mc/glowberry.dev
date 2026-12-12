//! In-memory overworld. Only chunks explicitly requested by the host become
//! playable. Their neighbours share terrain and feature writes during generation.

use super::{
    Chunk, ChunkPos, Chunks, Config, Difficulty, Dimension, GameRules, HashMap, HashSet, Io,
    LevelData, LevelState, MobRegistry, Overworld, PathBuf, Spawn, VERSION_NAME, WORLD_VERSION,
    WeatherData, World, WorldClocks, block, io, pipeline::around, portals::Portals, sky,
};
use std::sync::Arc;
#[cfg(browser_threads)]
use std::{collections::VecDeque, sync::mpsc};

#[derive(Default)]
pub(super) struct Generation {
    #[cfg(browser_threads)]
    pool: Option<Pool>,
    partials: HashMap<ChunkPos, Box<Chunk>>,
    decorated: HashSet<ChunkPos>,
    spawners: std::cell::RefCell<HashSet<[i32; 3]>>,
    scratch: glowberry_terrain::Scratch,
}

impl Generation {
    fn finish(&mut self, generator: &Overworld, loaded: &Chunks, at: ChunkPos) -> Box<Chunk> {
        #[cfg(browser_threads)]
        if let Some(pool) = &mut self.pool {
            // Only terrain and structure starts are independent. Keep speculative
            // results out of the world (and saves) until their neighbourhood is due.
            if pool.upcoming.front() == Some(&at) {
                pool.upcoming.pop_front();
            }
            for centre in std::iter::once(at).chain(pool.upcoming.iter().take(5).copied()) {
                for pos in around(centre, 2) {
                    if !loaded.contains_key(&pos) && !self.partials.contains_key(&pos) {
                        pool.pending.entry(pos).or_insert_with(|| {
                            let (send, receive) = std::sync::mpsc::channel();
                            pool.jobs.send((pos, send)).unwrap();
                            receive
                        });
                    }
                }
            }
            for pos in around(at, 2) {
                if let Some(result) = pool.pending.remove(&pos) {
                    self.partials.insert(pos, result.recv().unwrap());
                }
            }
        }
        // Every centre in the 3x3 can write features into the requested
        // chunk. Finish each of them once, retaining writes for later requests.
        for centre in around(at, 1) {
            if loaded.contains_key(&centre) || !self.decorated.insert(centre) {
                continue;
            }
            let mut neighbours = around(centre, 1);
            let mut region = std::array::from_fn(|_| {
                let pos = neighbours.next().unwrap();
                if loaded.contains_key(&pos) {
                    return None;
                }
                Some(self.partials.remove(&pos).unwrap_or_else(|| {
                    let mut chunk = generator.terrain(&mut self.scratch, pos);
                    generator.begin_structures(pos, &mut chunk);
                    Box::new(chunk)
                }))
            });
            let decoration = generator.decorate(centre, &mut region, &|spots, claim| {
                let mut spawners = self.spawners.borrow_mut();
                if spots.iter().any(|p| spawners.contains(p)) {
                    return true;
                }
                spawners.extend(claim);
                false
            });
            self.spawners.get_mut().extend(decoration.cave_spawners);
            for (pos, chunk) in around(centre, 1).zip(region) {
                if let Some(chunk) = chunk {
                    self.partials.insert(pos, chunk);
                }
            }
        }
        self.decorated.remove(&at);
        self.partials
            .remove(&at)
            .expect("requested terrain was generated")
    }
}

impl World {
    pub(crate) fn embedded(config: &Config, seed: i64) -> Self {
        let mut world = Self::empty(
            Dimension::Overworld,
            PathBuf::new(),
            Io::embedded(),
            Arc::new(MobRegistry::vanilla()),
            Arc::new(crate::block::Rules::vanilla()),
            Portals::default(),
        );
        let spawn = Spawn {
            pos: [0, 64, 0],
            yaw: 0.0,
            pitch: 0.0,
        };
        let mut level = LevelData::new("Glowberry", VERSION_NAME, WORLD_VERSION, spawn);
        level.set_difficulty(config.difficulty);
        let clocks = WorldClocks::new(WORLD_VERSION);
        world.state = Some(Box::new(LevelState {
            level,
            packs: Default::default(),
            seed,
            spawn,
            flat: matches!(config.level_type, super::LevelType::Flat),
            generate_structures: config.generate_structures,
            worldgen_threads: 0,
            game_rules: GameRules::new(WORLD_VERSION),
            sky_darken: sky::darken(clocks.overworld_ticks(), 0.0, 0.0),
            clocks,
            weather: WeatherData::new(WORLD_VERSION),
            rain_level: 0.0,
            thunder_level: 0.0,
            players_read: Vec::new(),
            files: world.io.requests(),
            _lock: None,
        }));
        world.select_generator();
        world
    }

    fn select_generator(&mut self) {
        self.overworld = (!self.is_flat()).then(|| {
            let generator = Arc::new(Overworld::new(
                self.seed(),
                self.state().generate_structures,
            ));
            generator.set_peaceful(self.difficulty() == Difficulty::Peaceful);
            generator
        });
        self.staged = self
            .overworld
            .clone()
            .map(|g| g as Arc<dyn super::generation::Staged>);
    }

    pub(crate) fn generate_embedded(&mut self, x: i32, z: i32) {
        let at = ChunkPos { x, z };
        let border = -1_874_980..=1_874_979;
        if !border.contains(&x) || !border.contains(&z) || self.chunks.contains_key(&at) {
            return;
        }
        let chunk = if let Some(generator) = &self.overworld {
            let generation = self.io.generation().expect("embedded generation");
            generation.finish(generator, &self.chunks, at)
        } else {
            Box::new(super::FlatGenerator::classic().generate())
        };
        self.io.deliver(io::Loaded::Chunk {
            pos: at,
            chunk,
            entities: Ok(None),
            promote: true,
        });
        self.install_arrivals();
        if x == 0 && z == 0 {
            let height = self.chunks[&at].height(0, 0, 0);
            let state = self.state_mut();
            state.spawn.pos[1] = height;
            state.level.set_spawn(state.spawn);
        }
    }

    /// Alternating top block y (signed i16 bits) and state id in z-major
    /// order. Empty columns and unloaded chunks use min_y - 1 and air.
    pub(crate) fn embedded_surface(&self, x: i32, z: i32) -> Vec<u16> {
        let chunk = self.chunks.get(&ChunkPos { x, z });
        let mut surface = Vec::with_capacity(512);
        for z in 0..16 {
            for x in 0..16 {
                let y = chunk.map_or(self.min_y(), |chunk| chunk.height(0, x, z)) - 1;
                let state = chunk
                    .filter(|chunk| y >= chunk.min_y())
                    .map_or(block::AIR, |chunk| chunk.block(x, y, z));
                surface.extend([y as u16, state.0]);
            }
        }
        surface
    }
}

use super::{entity_storage::EntityRead, pipeline::Stage, storage};
use crate::{embedded::SaveResult, entity::saved::StoredEntity};
use flate2::{Compression, bufread::GzDecoder, write::GzEncoder};
use glowberry_anvil::{ChunkData, EntityChunk, PlayerData};
use glowberry_nbt::{Compound, Limits, Tag};
use std::io::{Read, Write};

// The header and each following Anvil compound are framed individually so the
// save never holds a second uncompressed copy of the entire world.
const MAGIC: &[u8] = b"GBWORLD\x01";
const RECORD_LIMIT: usize = 16 << 20;

fn write_record(out: &mut impl Write, nbt: Compound) -> SaveResult<()> {
    let bytes = glowberry_nbt::to_disk_bytes("", &Tag::compound(nbt))?;
    if bytes.len() > RECORD_LIMIT {
        return Err("World record is too large".into());
    }
    out.write_all(&(bytes.len() as u32).to_le_bytes())?;
    out.write_all(&bytes)?;
    Ok(())
}

fn read_record(input: &mut impl Read) -> SaveResult<Compound> {
    let mut size = [0; 4];
    input.read_exact(&mut size)?;
    let size = u32::from_le_bytes(size) as usize;
    if size > RECORD_LIMIT {
        return Err("World record is too large".into());
    }
    let mut bytes = vec![0; size];
    input.read_exact(&mut bytes)?;
    let mut slice = bytes.as_slice();
    let record = glowberry_nbt::read_disk_compound_slice(&mut slice, Limits::new(32 << 20, 128))?;
    if !slice.is_empty() {
        return Err("Trailing bytes in world record".into());
    }
    Ok(record)
}

impl World {
    pub(crate) fn embedded_save(
        &mut self,
        player: &PlayerData,
        entities: impl ExactSizeIterator<Item = EntityChunk>,
    ) -> SaveResult<Vec<u8>> {
        let state = self.state();
        let weather = &state.weather;
        let mut header = Compound::new()
            .with("DataVersion", WORLD_VERSION)
            .with("seed", state.seed)
            .with("flat", state.flat)
            .with("time", self.time)
            .with("revision", self.block_revision as i64)
            .with("level", state.level.data.clone())
            .with("clocks", state.clocks.data.clone())
            .with("rules", state.game_rules.data.clone())
            .with("player", player.data.clone())
            .with("clearTime", weather.clear_weather_time)
            .with("rainTime", weather.rain_time)
            .with("thunderTime", weather.thunder_time)
            .with("raining", weather.raining)
            .with("thundering", weather.thundering)
            .with("rainLevel", state.rain_level)
            .with("thunderLevel", state.thunder_level)
            .with("skyDarken", state.sky_darken as i8)
            .with("entityChunks", i32::try_from(entities.len())?)
            .with("fullChunks", i32::try_from(self.chunks.len())?);
        let generation = self.io.generation().expect("embedded generation");
        header.insert("partialChunks", i32::try_from(generation.partials.len())?);
        header.insert(
            "spawners",
            generation
                .spawners
                .borrow()
                .iter()
                .flatten()
                .copied()
                .collect::<Vec<_>>(),
        );

        let mut out = GzEncoder::new(MAGIC.to_vec(), Compression::fast());
        write_record(&mut out, header)?;
        for chunk in entities {
            write_record(&mut out, chunk.into_nbt())?;
        }
        for pos in self.chunks.keys() {
            write_record(
                &mut out,
                storage::save(pos, &self.chunks[&pos], self.time).into_nbt(),
            )?;
        }
        for (&pos, chunk) in &generation.partials {
            let stage = if generation.decorated.contains(&pos) {
                Stage::Decorated
            } else {
                Stage::Terrain
            };
            write_record(
                &mut out,
                storage::save_generating(pos, chunk, stage, self.time).into_nbt(),
            )?;
        }
        Ok(out.finish()?)
    }

    pub(crate) fn embedded_restore(&mut self, bytes: &[u8]) -> SaveResult<PlayerData> {
        let payload = bytes
            .strip_prefix(MAGIC)
            .ok_or("Unsupported Glowberry save format")?;
        let mut input = GzDecoder::new(payload);
        let mut header = read_record(&mut input)?;
        if header.int("DataVersion") != Some(WORLD_VERSION)
            || header.long("seed") != Some(self.seed())
        {
            return Err("World version or seed does not match".into());
        }
        // Snapshots predating generator selection always used normal terrain.
        let flat = header.bool("flat").unwrap_or(false);
        if flat != self.is_flat() {
            self.state_mut().flat = flat;
            self.select_generator();
        }
        let count = |name| -> SaveResult<usize> {
            Ok(header
                .int(name)
                .filter(|n| (0..=4096).contains(n))
                .ok_or("Invalid world record count")? as usize)
        };
        let entities = count("entityChunks")?;
        let full = count("fullChunks")?;
        let partial = count("partialChunks")?;
        self.time = header
            .long("time")
            .filter(|n| (0..i64::MAX).contains(n))
            .ok_or("Invalid game time")?;
        let revision = header.long("revision").ok_or("Missing block revision")? as u64;
        let spawners = header
            .int_array("spawners")
            .ok_or("Missing spawner positions")?;
        let (spawners, rest) = spawners.as_chunks::<3>();
        if !rest.is_empty() {
            return Err("Invalid spawner coordinates".into());
        }
        self.io
            .generation()
            .unwrap()
            .spawners
            .get_mut()
            .extend(spawners.iter().copied());
        let state = self.state_mut();
        state.weather.clear_weather_time = header
            .int("clearTime")
            .ok_or("Missing clear weather timer")?;
        state.weather.rain_time = header.int("rainTime").ok_or("Missing rain timer")?;
        state.weather.thunder_time = header.int("thunderTime").ok_or("Missing thunder timer")?;
        state.weather.raining = header.bool("raining").ok_or("Missing rain state")?;
        state.weather.thundering = header.bool("thundering").ok_or("Missing thunder state")?;
        let intensity = |key| {
            header
                .float(key)
                .filter(|n| (0.0..=1.0).contains(n))
                .ok_or("Invalid weather intensity")
        };
        state.rain_level = intensity("rainLevel")?;
        state.thunder_level = intensity("thunderLevel")?;
        state.sky_darken = header
            .byte("skyDarken")
            .filter(|n| (0..=15).contains(n))
            .ok_or("Invalid sky light")? as u8;
        let mut take = |key| {
            header
                .remove(key)
                .and_then(Tag::into_compound)
                .ok_or("Missing world data")
        };
        state.level.data = take("level")?;
        state.spawn = state.level.spawn().ok_or("Missing world spawn")?;
        state.clocks.data = take("clocks")?;
        state.game_rules.data = take("rules")?;
        let player = PlayerData {
            data: take("player")?,
        };

        for _ in 0..entities {
            let chunk = EntityChunk::from_nbt(read_record(&mut input)?)?;
            if chunk.data_version != WORLD_VERSION {
                return Err("Unsupported entity version".into());
            }
            let [x, z] = chunk.position;
            let mut counts = glowberry_data::spawns::Counts::default();
            let entries = chunk
                .entities
                .into_iter()
                .map(|nbt| StoredEntity::read_counting(nbt, &self.mobs, &mut counts))
                .collect::<glowberry_anvil::Result<_>>()?;
            self.entities_read.push((
                ChunkPos { x, z },
                Ok(Box::new(EntityRead {
                    entries,
                    raw_counts: counts.iter().any(|&n| n != 0).then(|| Box::new(counts)),
                    extra: (!chunk.extra.is_empty()).then(|| Arc::new(chunk.extra)),
                })),
            ));
        }
        for index in 0..full + partial {
            let data = ChunkData::from_nbt(read_record(&mut input)?)?;
            let pos = ChunkPos {
                x: data.x,
                z: data.z,
            };
            let border = -1_874_982..=1_874_981;
            if !border.contains(&pos.x)
                || !border.contains(&pos.z)
                || self.chunks.contains_key(&pos)
            {
                return Err("Invalid or duplicate chunk coordinates".into());
            }
            let mut chunk = Box::new(storage::load(data, self.height)?);
            if index < full {
                if !matches!(storage::status(&chunk), storage::Status::Full) {
                    return Err("Expected a full chunk".into());
                }
                self.io.deliver(io::Loaded::Chunk {
                    pos,
                    chunk,
                    entities: Ok(None),
                    promote: false,
                });
                self.install_arrivals();
            } else {
                let storage::Status::Generating(stage) = storage::status(&chunk) else {
                    return Err("Expected a partly generated chunk".into());
                };
                storage::take_up(&mut chunk);
                let generation = self.io.generation().unwrap();
                if stage == Stage::Decorated {
                    generation.decorated.insert(pos);
                }
                if generation.partials.insert(pos, chunk).is_some() {
                    return Err("Duplicate partial chunk".into());
                }
            }
        }
        if input.read(&mut [0])? != 0 || !input.into_inner().is_empty() {
            return Err("Unexpected data after final chunk".into());
        }
        if !self.chunks.contains_key(&ChunkPos { x: 0, z: 0 }) {
            return Err("World save is missing the central chunk".into());
        }
        self.block_revision = revision;
        Ok(player)
    }
}

// Retain the normal logout write for the final snapshot after a disconnect.
pub(super) fn save_file(request: io::Request) {
    if let io::Request::SavePlayer { data, .. } = request {
        crate::embedded::PLAYER.set(Some(data));
    }
}

#[cfg(browser_threads)]
struct Pool {
    jobs: mpsc::Sender<(ChunkPos, mpsc::Sender<Box<Chunk>>)>,
    pending: HashMap<ChunkPos, mpsc::Receiver<Box<Chunk>>>,
    upcoming: VecDeque<ChunkPos>,
}

#[cfg(browser_threads)]
impl World {
    pub(crate) fn terrain_workers(&mut self, count: u32, radius: u8) -> u32 {
        use std::sync::Mutex;
        let generation = self.io.generation().unwrap();
        generation.pool = None;
        let Some(generator) = &self.overworld else {
            return 0;
        };
        if count == 0 {
            return 0;
        }
        let (jobs, queue) = mpsc::channel::<(ChunkPos, mpsc::Sender<Box<Chunk>>)>();
        let queue = Arc::new(Mutex::new(queue));
        let mut started = 0;
        for _ in 0..count.min(4) {
            let queue = queue.clone();
            let generator = generator.clone();
            let spawn = std::thread::Builder::new()
                .stack_size(2 << 20)
                .spawn(move || {
                    let mut scratch = glowberry_terrain::Scratch::default();
                    loop {
                        let job = queue.lock().unwrap().recv();
                        let Ok((pos, output)) = job else { break };
                        let mut chunk = Box::new(generator.terrain(&mut scratch, pos));
                        generator.begin_structures(pos, &mut chunk);
                        crate::heap::publish();
                        if output.send(chunk).is_err() {
                            break;
                        }
                    }
                    drop((scratch, queue, generator));
                    crate::heap::publish();
                });
            if spawn.is_err() {
                break;
            }
            started += 1;
        }
        if started >= 2 {
            // Match fromCentre in region.ts. This is a scheduling hint only.
            let upcoming = (0..=i32::from(radius))
                .flat_map(|r| {
                    around(ChunkPos { x: 0, z: 0 }, r)
                        .filter(move |pos| pos.x.abs().max(pos.z.abs()) == r)
                })
                .filter(|pos| !self.chunks.contains_key(pos))
                .collect();
            generation.pool = Some(Pool {
                jobs,
                pending: HashMap::new(),
                upcoming,
            });
            started
        } else {
            0
        }
    }
}
