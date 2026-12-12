use super::{ChunkPos, World};

impl World {
    /// Samples one 16 by 16 tile from a resident chunk. A horizontal tile is
    /// ordered by z then x. Wall rows ascend from y, with x or z increasing
    /// along each row. The face codes are shared with src/demo/caves.ts.
    pub(crate) fn cave_tile(&self, x: i32, z: i32, face: u32, y: i32) -> Option<[u16; 256]> {
        let chunk = self.loaded(ChunkPos { x, z })?;
        let height = if face == 0 { 1 } else { 16 };
        if !(chunk.min_y()..=chunk.max_y() - height).contains(&y) {
            return None;
        }
        let tile = match face {
            0 => std::array::from_fn(|i| chunk.block(i % 16, y, i / 16).0),
            1 | 2 => {
                let z = if face == 1 { 0 } else { 15 };
                std::array::from_fn(|i| chunk.block(i % 16, y + (i / 16) as i32, z).0)
            }
            3 | 4 => {
                let x = if face == 3 { 0 } else { 15 };
                std::array::from_fn(|i| chunk.block(x, y + (i / 16) as i32, i % 16).0)
            }
            _ => return None,
        };
        Some(tile)
    }
}
