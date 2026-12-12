// Count requested Rust allocation sizes, independent of WASM page capacity.
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::atomic::{AtomicIsize, Ordering::Relaxed};

struct Meter;
#[global_allocator]
static ALLOCATOR: Meter = Meter;
static LIVE: AtomicIsize = AtomicIsize::new(0);
static PEAK: AtomicIsize = AtomicIsize::new(0);

// A chunk can be allocated on one worker and freed on another. Track signed
// changes locally, publishing only at job boundaries and telemetry reads.
thread_local! {
    static LOCAL: Cell<(isize, isize)> = const { Cell::new((0, 0)) };
}

fn change(bytes: isize) {
    LOCAL.with(|local| {
        let (delta, peak) = local.get();
        let next = delta + bytes;
        local.set((next, peak.max(next)));
    });
}

pub(crate) fn publish() -> usize {
    let (delta, peak) = LOCAL.take();
    let before = LIVE.fetch_add(delta, Relaxed);
    PEAK.fetch_max(before + peak, Relaxed);
    (before + delta).max(0) as usize
}

// SAFETY: all pointers and layouts pass unchanged to the same system allocator.
// Counters allocate nothing and only track successful operations.
unsafe impl GlobalAlloc for Meter {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let ptr = unsafe { System.alloc(layout) };
        if !ptr.is_null() {
            change(layout.size() as isize);
        }
        ptr
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) };
        change(-(layout.size() as isize));
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let next = unsafe { System.realloc(ptr, layout, size) };
        if !next.is_null() {
            change(size as isize - layout.size() as isize);
        }
        next
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn heap_used() -> usize {
    publish()
}

#[unsafe(no_mangle)]
pub extern "C" fn heap_peak() -> usize {
    PEAK.load(Relaxed) as usize
}
