#!/usr/bin/env bash
exec bash "$(dirname "$0")/../build-lab.sh" redstone web-circuits "${GLOWBERRY_REDSTONE_REV:-81d26314f5380f3265c832ef5b332d6bcce4b824}"
