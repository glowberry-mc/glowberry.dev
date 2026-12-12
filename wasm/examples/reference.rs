//! Generate the reference using Glowberry's native content image and chunk accessors.
use glowberry_terrain::Generator;

fn main() {
    let blob_path = std::env::args_os()
        .nth(1)
        .expect("supply a JSON output path");
    std::fs::write(blob_path, glowberry_terrain::reference_worldgen_json()).unwrap();
    for (seed, cx, cz) in [(42, 0, 0), (42, -7, 5), (-4294967254, -7, 5)] {
        let chunk = Generator::new(seed).generate(cx, cz);
        let mut hash = 0xcbf29ce484222325u64;
        for y in chunk.min_y()..=chunk.max_y() {
            for z in 0..16 {
                for x in 0..16 {
                    hash = (hash ^ u64::from(chunk.block(x, y, z))).wrapping_mul(0x100000001b3);
                }
            }
        }
        println!("{seed} {cx} {cz} {hash:016x}");
    }
}
