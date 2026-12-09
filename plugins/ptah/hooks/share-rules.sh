#!/usr/bin/env bash
# Prints the shared rules, which Claude Code adds to the session's context at its start.

set -euo pipefail

cat "$(dirname "${BASH_SOURCE[0]}")/../rules.md"
