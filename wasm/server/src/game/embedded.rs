//! Drives a single resident overworld from the browser's simulation clock.

use crate::embedded::SaveResult;
use crate::entity::saved::StoredEntity;
use glowberry_anvil::{EntityChunk, PlayerData};
use glowberry_data::WORLD_VERSION;
use serde::Serialize;
use std::collections::BTreeMap;

mod feedback;

use super::{Arc, ChunkPos, ClientInformation, ConnId, Game, Joining, Shared, World, commands};
use crate::net::{offline_uuid, play_channel};

const DEMO_CONN: ConnId = 1;

impl Game {
    pub(crate) fn embedded(shared: Arc<Shared>, world: World, player: Option<PlayerData>) -> Self {
        let name = "Demo";
        let uuid = offline_uuid(name);
        let player = player.unwrap_or_else(|| {
            let centre = world
                .loaded(ChunkPos { x: 0, z: 0 })
                .expect("embedded world preloads the central chunk");
            let mut player = PlayerData::new(uuid.as_u128(), WORLD_VERSION);
            player.set_pos([8.5, f64::from(centre.height(2, 8, 8)), 8.5]);
            player.set_game_mode(shared.config.game_mode as i32);
            player
        });
        let (out, packets) = play_channel();
        let mut game = Self::new(shared, world);
        game.embedded_packets = Some(packets);
        game.autosave = false;
        game.join(
            Joining {
                conn: DEMO_CONN,
                ip: std::net::Ipv4Addr::LOCALHOST.into(),
                uuid,
                name: name.into(),
                properties: Vec::new(),
                client: ClientInformation {
                    view_distance: game.shared.config.view_distance,
                    ..ClientInformation::default()
                },
                out,
            },
            Ok(Some(player)),
        );
        game.ticks = game.world.game_time() as u64;
        game.install_entities();
        game
    }

    pub(crate) fn embedded_save(&mut self) -> SaveResult<Vec<u8>> {
        // Expansion can queue a chunk's generated mobs between two game ticks.
        self.install_entities();
        self.save_players();
        let player = crate::embedded::PLAYER
            .take()
            .ok_or("Missing demo player")?;
        let mut chunks = BTreeMap::new();
        let mut add = |pos: ChunkPos, entity: StoredEntity| -> SaveResult<()> {
            let chunk = chunks.entry((pos.x, pos.z)).or_insert_with(|| EntityChunk {
                data_version: WORLD_VERSION,
                position: [pos.x, pos.z],
                entities: Vec::new(),
                extra: Default::default(),
            });
            chunk.entities.push(entity.into_nbt()?);
            Ok(())
        };
        for index in 0..self.entities.len() {
            let slot = self.entities.at(index);
            let (_, _, [x, _, z]) = self.entities.identity(slot);
            if let Some(entity) = self.entities.snapshot(slot) {
                add(ChunkPos::containing(x, z), entity)?;
            }
        }
        for (&pos, state) in &self.entity_chunks {
            for (_, raw) in &state.raw {
                add(pos, StoredEntity::Raw(raw.clone()))?;
            }
        }
        let saved = self.world.embedded_save(&player, chunks.into_values());
        crate::embedded::PLAYER.set(Some(player));
        saved
    }

    pub(crate) fn surface(&self, x: i32, z: i32) -> Vec<u16> {
        self.world.embedded_surface(x, z)
    }

    pub(crate) fn embedded_tick(&mut self) {
        if !self.demo_connected() {
            return;
        }
        self.tick();
        let packets = self.embedded_packets.as_mut().expect("embedded game");
        while packets.try_recv().is_ok() {}
    }

    fn demo_connected(&self) -> bool {
        self.all_players().any(|p| p.conn == DEMO_CONN)
    }

    pub(crate) fn embedded_command(&mut self, command: &str) -> String {
        let Some(source) = self.locate(DEMO_CONN) else {
            return "Demo has disconnected".into();
        };
        let command = command.trim();
        commands::execute(self, source, command.strip_prefix('/').unwrap_or(command));

        let packets = self.embedded_packets.as_mut().expect("embedded game");
        let mut lines = Vec::new();
        while let Ok(body) = packets.try_recv() {
            if let Some(line) = feedback::packet_line(&body) {
                lines.push(line);
            }
        }
        lines.join("\n")
    }

    pub(crate) fn embedded_stats(&self) -> String {
        #[derive(Serialize)]
        struct Stats {
            connected: bool,
            ticks: u64,
            time: i64,
            entities: usize,
            darken: u8,
            rain: f32,
            thunder: f32,
            revision: u64,
            mobs: Vec<super::inspect::MobStats>,
        }
        serde_json::to_string(&Stats {
            connected: self.demo_connected(),
            ticks: self.ticks,
            time: self.world.day_time(),
            entities: self.entities.len(),
            darken: self.world.sky_darken(),
            rain: self.world.rain_level(),
            thunder: self.world.thunder_level(),
            revision: self.world.block_revision(),
            mobs: self.inspected_mobs().collect(),
        })
        .expect("simulation stats are serialisable")
    }
}

impl super::Game {
    pub(crate) fn expand(&mut self, x: i32, z: i32) {
        self.world.generate_embedded(x, z);
        self.install_entities();
    }
}

#[cfg(browser_threads)]
impl Game {
    pub(crate) fn finish_generation(&mut self) {
        self.world.terrain_workers(0, 0);
    }
}
