//! The demo calls these exports on one worker, with one outstanding input buffer.
#![cfg(target_arch = "wasm32")]

use glowberry_data::BlockState;
use glowberry_terrain::{Generator, WORLDGEN};
use std::cell::{Cell, RefCell};

// Carry Glowberry's MIT notice with the compiled module.
#[used]
#[unsafe(link_section = "glowberry.license")]
static LICENSE: [u8; include_bytes!("../stage/LICENSE").len()] =
    *include_bytes!("../stage/LICENSE");

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static GENERATOR: RefCell<Option<Generator>> = const { RefCell::new(None) };
    static BLOCKS: RefCell<Vec<u16>> = const { RefCell::new(Vec::new()) };
    static NAME_LEN: Cell<usize> = const { Cell::new(0) };
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        input.resize(len, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn init(ptr: *mut u8, len: usize, seed_lo: u32, seed_hi: u32) {
    let bytes = INPUT.take();
    assert_eq!((ptr.cast_const(), len), (bytes.as_ptr(), bytes.len()));
    WORLDGEN.get_or_init(|| String::from_utf8(bytes).expect("worldgen JSON must be UTF-8"));
    let seed = (u64::from(seed_hi) << 32 | u64::from(seed_lo)) as i64;
    GENERATOR.set(Some(Generator::new(seed)));
}

#[unsafe(no_mangle)]
pub extern "C" fn generate(cx: i32, cz: i32) -> *const u16 {
    let chunk = GENERATOR.with_borrow(|g| g.as_ref().expect("call init first").generate(cx, cz));
    assert_eq!(chunk.sections.len(), 24);
    BLOCKS.with_borrow_mut(|blocks| {
        blocks.clear();
        blocks.reserve(24 * 4096);
        for section in chunk.sections {
            blocks.extend_from_slice(&section.blocks);
        }
        blocks.as_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn block_name(state: u16) -> *const u8 {
    let name = BlockState(state).block().name();
    NAME_LEN.set(name.len());
    name.as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn name_len() -> usize {
    NAME_LEN.get()
}
