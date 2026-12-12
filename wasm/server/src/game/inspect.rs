use glowberry_data::spawns::{Category, category};

use super::Game;

// Keep the original (kind, x, y, z) prefix. The saved UUID survives a restart.
pub(super) type MobStats = (&'static str, f64, f64, f64, String, f32, f64, bool);

impl Game {
    pub(crate) fn cave_tile(&self, x: i32, z: i32, face: u32, y: i32) -> Option<[u16; 256]> {
        self.world.cave_tile(x, z, face, y)
    }

    pub(super) fn inspected_mobs(&self) -> impl Iterator<Item = MobStats> + '_ {
        self.entities.mob_slots().map(|slot| {
            let mob = self.entities.mob(slot);
            let [x, y, z] = mob.pos;
            (
                mob.type_id.name(),
                x,
                y,
                z,
                mob.uuid.to_string(),
                mob.health,
                mob.attribute("minecraft:max_health", f64::from(mob.ty.max_health)),
                category(mob.type_id) == Some(Category::Monster),
            )
        })
    }
}
