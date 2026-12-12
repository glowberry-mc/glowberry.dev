//! One 16×16 courtyard chunk with a loaded ring for light crossing its edges.
use glowberry_data::BlockState;
use glowberry_light::{Channel, ChunkLight, Height, LightWorld, LitChunk, Relighter};
use std::cell::RefCell;

const HEIGHT: Height = Height::new(0, 1).without_sky();
const SOURCES: [&str; 6] = [
    "air",
    "torch",
    "soul_torch",
    "redstone_torch",
    "brown_mushroom",
    "lantern",
];

struct Chunk {
    light: ChunkLight,
    blocks: Box<[BlockState]>,
}

impl LitChunk for Chunk {
    fn block(&self, x: usize, y: i32, z: usize) -> BlockState {
        self.blocks[y as usize * 256 + z * 16 + x]
    }
    fn is_section_empty(&self, _: usize) -> bool {
        false
    }
    fn may_emit_light(&self, _: usize) -> bool {
        true
    }
    fn light(&self) -> &ChunkLight {
        &self.light
    }
    fn light_mut(&mut self) -> &mut ChunkLight {
        &mut self.light
    }
}

struct World([[Chunk; 3]; 3]);
impl LightWorld for World {
    type Chunk = Chunk;
    fn chunk(&self, x: i32, z: i32) -> Option<&Chunk> {
        self.0.get((z + 1) as usize)?.get((x + 1) as usize)
    }
    fn chunk_mut(&mut self, x: i32, z: i32) -> Option<&mut Chunk> {
        self.0.get_mut((z + 1) as usize)?.get_mut((x + 1) as usize)
    }
}

struct Lab {
    world: World,
    engine: Relighter,
    source: Option<(usize, usize)>,
}

impl Lab {
    fn new() -> Self {
        let stone = "stone".parse().unwrap();
        let mut engine = Relighter::new(HEIGHT);
        let world = World(std::array::from_fn(|z| {
            std::array::from_fn(|x| {
                engine.chunk_loaded(x as i32 - 1, z as i32 - 1);
                let mut blocks = vec![BlockState::AIR; 4096].into_boxed_slice();
                blocks[..256].fill(stone);
                Chunk {
                    blocks,
                    light: ChunkLight::new(HEIGHT),
                }
            })
        }));
        Self {
            world,
            engine,
            source: None,
        }
    }
    fn set(&mut self, x: usize, y: usize, z: usize, state: BlockState) {
        self.world.0[1][1].blocks[y * 256 + z * 16 + x] = state;
        self.engine.block_changed(x as i32, y as i32, z as i32);
    }
}

thread_local! { static LAB: RefCell<Lab> = RefCell::new(Lab::new()); }

// The host supplies the same column heights it draws, before the first drain.
#[unsafe(no_mangle)]
pub extern "C" fn wall(x: usize, z: usize, height: usize) {
    LAB.with_borrow_mut(|lab| {
        let stone = "stone".parse().unwrap();
        for y in 1..=height {
            lab.set(x, y, z, stone);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn place(kind: usize, x: usize, z: usize) {
    LAB.with_borrow_mut(|lab| {
        if let Some((a, b)) = lab.source.take() {
            lab.set(a, 1, b, BlockState::AIR);
        }
        if kind != 0 {
            lab.set(x, 1, z, SOURCES[kind].parse().unwrap());
            lab.source = Some((x, z));
        }
        lab.engine.drain(&mut lab.world);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn level(x: usize, y: i32, z: usize) -> u8 {
    LAB.with_borrow(|lab| lab.world.0[1][1].light.level(Channel::Block, x, y, z))
}
