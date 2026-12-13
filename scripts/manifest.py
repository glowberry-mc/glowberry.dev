"""Generate the demo's range index from the pinned Minecraft 26.4 client."""
import hashlib
import json
import struct
import urllib.request
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

SHA1 = "4c2bf9e253762186ec9d85a4583ace96caa2a82e"
URL = f"https://piston-data.mojang.com/v1/objects/{SHA1}/client.jar"
OUTPUT = Path(__file__).resolve().parents[1] / "tests/public/demo/manifest.json"
KINDS = {"noise", "density_function", "material_rule", "material_condition", "biome", "noise_settings"}


def main():
    with urllib.request.urlopen(URL) as response:
        jar = response.read()
    if hashlib.sha1(jar).hexdigest() != SHA1:
        raise ValueError("Client JAR does not match the pinned SHA-1")

    files = []
    spans = []
    with ZipFile(BytesIO(jar)) as archive:
        for entry in sorted(archive.infolist(), key=lambda item: item.header_offset):
            parts = entry.filename.split("/")
            if (len(parts) < 5 or parts[0] != "data" or parts[2] != "worldgen"
                    or parts[3] not in KINDS or not entry.filename.endswith(".json")):
                continue
            kind, path = parts[3], "/".join(parts[4:])[:-5]
            if kind == "noise_settings" and path not in ("overworld", "nether"):
                continue
            if "end" in parts[4:-1]:
                continue
            offset = entry.header_offset
            name_size, extra_size = struct.unpack_from("<HH", jar, offset + 26)
            end = offset + 30 + name_size + extra_size + entry.compress_size
            if spans and offset <= spans[-1][1] + 4096:
                spans[-1][1] = end
            else:
                spans.append([offset, end])
            files.append([kind, f"{parts[1]}:{path}", offset, entry.compress_size, entry.compress_type])

    manifest = {"url": URL, "sha1": SHA1, "spans": [
        [start, end, hashlib.sha256(jar[start:end]).hexdigest()] for start, end in spans
    ], "files": files}
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(manifest, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(files)} files in {len(spans)} ranges ({sum(b-a for a, b in spans)} bytes)")


if __name__ == "__main__":
    main()
