#!/usr/bin/env bash
exec bash "$(dirname "$0")/../build-lab.sh" redstone web-circuits "${GLOWBERRY_REDSTONE_REV:-HEAD}"
