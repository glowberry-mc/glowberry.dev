#!/usr/bin/env bash
exec bash "$(dirname "$0")/../build-lab.sh" redstone web-circuits "${GLOWBERRY_REDSTONE_REV:-12b99184e0835e358c2b34caa9c021c9186764ab}"
