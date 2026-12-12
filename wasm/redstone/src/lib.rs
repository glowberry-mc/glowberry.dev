//! The three test circuits, using the coordinates of Glowberry's
//! redstone probe. Only layout and controls live here. Sim owns the clock,
//! neighbour notifications, scheduled ticks and moving blocks.
use glowberry_block_updates::{Pos, Sim};
use std::cell::RefCell;

thread_local! {
    static BOARD: RefCell<Option<Sim>> = const { RefCell::new(None) };
}

fn pos(x: i32, y: i32, z: i32) -> Pos {
    Pos { x, y: y + 64, z }
}

fn board<T>(f: impl FnOnce(&mut Sim) -> T) -> T {
    BOARD.with_borrow_mut(|slot| f(slot.as_mut().expect("reset before use")))
}

#[unsafe(no_mangle)]
pub extern "C" fn reset(kind: u32) {
    let mut sim = Sim::new(pos(0, -1, 0), pos(15, 3, 15));
    sim.fill(pos(0, -1, 0), pos(15, -1, 15), "stone").unwrap();
    match kind {
        0 => {
            sim.set(pos(2, 0, 2), "lever[face=floor,facing=north]")
                .unwrap();
            for z in 2..=9 {
                sim.place(pos(3, 0, z), "redstone_wire").unwrap();
            }
            for i in 1..=4 {
                sim.set(
                    pos(4, 0, i * 2),
                    &format!("repeater[facing=west,delay={i}]"),
                )
                .unwrap();
                sim.set(pos(5, 0, i * 2), "redstone_lamp").unwrap();
            }
        }
        1 => {
            sim.set(pos(4, 0, 4), "piston[facing=east]").unwrap();
            sim.set(pos(5, 0, 4), "stone").unwrap();
        }
        2 => {
            sim.fill(pos(3, 0, 4), pos(8, 0, 4), "observer[facing=west]")
                .unwrap();
            sim.set(pos(9, 0, 4), "redstone_lamp").unwrap();
        }
        _ => unreachable!(),
    }
    BOARD.set(Some(sim));
}

#[unsafe(no_mangle)]
pub extern "C" fn interact(control: i32) {
    board(|sim| {
        match control {
            0 => sim.use_block(pos(2, 0, 2)),
            1..=4 => sim.use_block(pos(4, 0, control * 2)),
            5 => sim.set(pos(3, 1, 4), "redstone_block"),
            6 => sim.set(pos(4, 0, 5), "stone"),
            7 => sim.set(pos(3, 1, 4), "air"),
            8 => sim.set(pos(4, 0, 5), "air"),
            9 => sim.set(pos(2, 0, 4), "stone"),
            10 => sim.set(pos(2, 0, 4), "air"),
            _ => unreachable!(),
        }
        .unwrap()
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn step() {
    board(|sim| {
        sim.step();
        sim.drain_changes();
        sim.drain_events();
    });
}

// Return a bit per active component, ordered from the input end.
#[unsafe(no_mangle)]
pub extern "C" fn powered(kind: i32) -> u32 {
    board(|sim| {
        let mut bits = 0;
        for i in 0..6 {
            let p = match kind {
                0 if i < 4 => pos(4, 0, 2 + i * 2),
                0 => break,
                2 => pos(3 + i, 0, 4),
                _ => unreachable!(),
            };
            if sim.get(p).contains("powered=true") {
                bits |= 1 << i;
            }
        }
        bits
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn lamps(kind: i32) -> u32 {
    board(|sim| match kind {
        0 => (0..4).fold(0, |mask, i| {
            let lit = sim.get(pos(5, 0, 2 + i * 2)).contains("lit=true");
            mask | ((lit as u32) << i)
        }),
        2 => sim.get(pos(9, 0, 4)).contains("lit=true") as u32,
        _ => unreachable!(),
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn lever() -> bool {
    board(|sim| sim.get(pos(2, 0, 2)).contains("powered=true"))
}

#[unsafe(no_mangle)]
pub extern "C" fn delay(lane: i32) -> u32 {
    board(|sim| {
        let state = sim.get(pos(4, 0, 2 + lane * 2));
        state
            .split_once("delay=")
            .unwrap()
            .1
            .chars()
            .next()
            .unwrap()
            .to_digit(10)
            .unwrap()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn extended() -> bool {
    board(|sim| sim.get(pos(4, 0, 4)).contains("extended=true"))
}

#[unsafe(no_mangle)]
pub extern "C" fn moved() -> bool {
    board(|sim| !matches!(sim.get(pos(6, 0, 4)).as_str(), "air" | "minecraft:air"))
}
