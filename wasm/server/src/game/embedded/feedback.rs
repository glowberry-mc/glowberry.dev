//! Plain text from the same chat packets a connected Minecraft client receives.

use std::{collections::BTreeMap, sync::OnceLock};

use glowberry_data::{SyncedRegistry, packets::play::clientbound};
use glowberry_nbt::{Limits, Tag, read_network_slice};
use glowberry_protocol::{Clientbound, Reader, packets::play};

use super::Game;

type Language = BTreeMap<String, String>;
static LANGUAGE: OnceLock<Language> = OnceLock::new();

impl Game {
    /// Uses the language from the server jar supplied by the browser.
    pub(crate) fn embedded_language(bytes: &[u8]) -> Result<(), serde_json::Error> {
        if LANGUAGE.get().is_none() {
            let language: Language = serde_json::from_slice(bytes)?;
            let _ = LANGUAGE.set(language);
        }
        Ok(())
    }
}

pub(super) fn packet_line(body: &[u8]) -> Option<String> {
    let mut packet = Reader::new(body);
    match packet.varint().ok()? {
        play::SystemChat::ID => Some(text(&component(&mut packet)?)),
        play::Disconnect::ID => Some(format!("Disconnected: {}", text(&component(&mut packet)?))),
        play::PlayerChat::ID => {
            // Glowberry sends unsigned player chat with an empty history and filter.
            packet.varint().ok()?; // Receiver's message index.
            packet.uuid().ok()?;
            packet.varint().ok()?; // Sender's message index.
            if packet.bool().ok()? {
                return None;
            }
            let raw = packet.string(32_767).ok()?;
            packet.i64().ok()?; // Timestamp.
            packet.i64().ok()?; // Salt.
            if packet.varint().ok()? != 0 {
                return None;
            }
            let content = if packet.bool().ok()? {
                text(&component(&mut packet)?)
            } else {
                raw.to_owned()
            };
            if packet.varint().ok()? != 0 {
                return None;
            }
            chat_line(&mut packet, content)
        }
        clientbound::DISGUISED_CHAT => {
            let content = text(&component(&mut packet)?);
            chat_line(&mut packet, content)
        }
        _ => None,
    }
}

fn component<'a>(packet: &mut Reader<'a>) -> Option<Tag> {
    let mut bytes = packet.bytes(packet.remaining()).ok()?;
    let tag = read_network_slice(&mut bytes, Limits::network()).ok()?;
    *packet = Reader::new(bytes);
    Some(tag)
}

fn chat_line(packet: &mut Reader<'_>, content: String) -> Option<String> {
    let id = packet.varint().ok()?.checked_sub(1)?;
    let registry = SyncedRegistry::get("minecraft:chat_type")?;
    let index = usize::try_from(id).ok()?;
    registry.entries.get(index)?;
    let mut bytes = registry.entry_nbt(index);
    let entry = read_network_slice(&mut bytes, Limits::network()).ok()?;
    let chat = entry.as_compound()?.compound("chat")?;
    let sender = text(&component(packet)?);
    let target = if packet.bool().ok()? {
        text(&component(packet)?)
    } else {
        String::new()
    };
    let args: Vec<_> = chat
        .list("parameters")?
        .iter()
        .map(|param| match param.as_str() {
            Some("sender") => sender.as_str(),
            Some("target") => target.as_str(),
            _ => content.as_str(),
        })
        .collect();
    Some(translate(chat.str("translation_key")?, None, &args))
}

fn text(tag: &Tag) -> String {
    let fields = match tag {
        Tag::Compound(fields) => fields,
        Tag::List(children) => return children.iter().map(text).collect(),
        Tag::String(s) => return s.to_string(),
        Tag::Byte(n) => return n.to_string(),
        Tag::Short(n) => return n.to_string(),
        Tag::Int(n) => return n.to_string(),
        Tag::Long(n) => return n.to_string(),
        Tag::Float(n) => return n.to_string(),
        Tag::Double(n) => return n.to_string(),
        _ => return String::new(),
    };
    let mut line = if let Some(key) = fields.str("translate") {
        let args: Vec<_> = fields
            .list("with")
            .unwrap_or_default()
            .iter()
            .map(text)
            .collect();
        translate(key, fields.str("fallback"), &args)
    } else {
        fields.str("text").unwrap_or_default().to_owned()
    };
    for extra in fields.list("extra").unwrap_or_default() {
        line.push_str(&text(extra));
    }
    line
}

fn translate(key: &str, fallback: Option<&str>, args: &[impl AsRef<str>]) -> String {
    let mut template = LANGUAGE
        .get()
        .and_then(|lang| lang.get(key))
        .map(String::as_str)
        .or(fallback)
        .unwrap_or(key);
    let mut output = String::new();
    let mut next = 0;
    while let Some((before, after)) = template.split_once('%') {
        output.push_str(before);
        template = after;
        if let Some(rest) = after.strip_prefix('%') {
            output.push('%');
            template = rest;
            continue;
        }
        let (index, rest) = if let Some(rest) = after.strip_prefix('s') {
            let index = next;
            next += 1;
            (Some(index), rest)
        } else if let Some((n, rest)) = after.split_once("$s")
            && let Some(index) = n.parse::<usize>().ok().and_then(|n| n.checked_sub(1))
        {
            (Some(index), rest)
        } else {
            (None, after)
        };
        if let Some(arg) = index.and_then(|i| args.get(i)) {
            output.push_str(arg.as_ref());
            template = rest;
        } else {
            output.push('%');
        }
    }
    output.push_str(template);
    output
}
