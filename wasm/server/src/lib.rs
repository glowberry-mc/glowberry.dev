#![allow(dead_code)]
//! Glowberry: a Minecraft Java Edition server.

mod admin;
mod block;
mod block_entity;
mod config;
mod container;
mod crafting;
mod effects;
mod enchantments;
mod entity;
mod experience;
mod game;
mod inventory;
mod loot;
mod memory;
mod net;
mod packs;
mod player_data;
mod recipe_book;
mod rng;
mod vitals;
mod world;

use std::sync::{RwLock, atomic::AtomicUsize};

use config::Config;
#[cfg(feature = "plugins")]
static PLUGIN_COMPILER_STOCK: std::sync::OnceLock<&str> = std::sync::OnceLock::new();
use tokio::sync::Notify;
use uuid::Uuid;

/// State the network tasks and the game thread both read.
pub(crate) struct Shared {
    pub config: Config,
    /// Players in the play phase, for the server list.
    pub online: AtomicUsize,
    /// Identifies this server run to clients.
    pub session_id: Uuid,
    /// Operators, whitelist and ban lists shared with the login path.
    pub admin: RwLock<admin::AdminLists>,
    /// Notified by `/stop` to bring down the network listener and save.
    pub shutdown: Notify,
}

fn rss_bytes() -> Option<u64> {
    None
}

#[allow(unsafe_code)]
mod embedded;

#[allow(unsafe_code)]
mod heap;
