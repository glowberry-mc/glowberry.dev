mod queue;
use md5::{Digest, Md5};
pub(crate) use queue::{InboundPermit, Outbound, OutboundReceiver, play_channel};
use uuid::Uuid;
pub struct PendingConnection;
#[derive(Debug)]
pub enum ConnError {
    OutboundFull,
}
pub fn offline_uuid(name: &str) -> Uuid {
    let hash = Md5::digest(format!("OfflinePlayer:{name}"));
    uuid::Builder::from_md5_bytes(hash.into()).into_uuid()
}
