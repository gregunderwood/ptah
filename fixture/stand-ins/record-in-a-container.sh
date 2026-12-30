#!/usr/bin/env bash
# PTAH_IMAGE=<image> fixture/stand-ins/record-in-a-container.sh
# Records a terminal session and builds a demo video through the launcher, in a git worktree of the notes project.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/bare-machine.sh"

main() {
  install_launcher
  make_notes_project ~/projects/notes
  cd ~/projects/notes
  type_command "git worktree add --quiet ~/worktrees/issue-12"
  type_command "cd ~/worktrees/issue-12"
  type_command "cat .git"
  echo "The worktree ready, with its git folder in the main checkout."

  type_command "ptah terminal --local notes-listed -- node app/list-notes.mjs"
  echo "The terminal session recorded."

  write_demo_file demos/notes-from-a-terminal.demo.json
  type_command "ptah demo --local notes-from-a-terminal"
  echo "The demo video written."

  type_command "ls -l dist/showcase/demos/notes-from-a-terminal"
  type_command "find dist ! -user $(id -u) | wc -l"
  [[ -z "$(find dist ! -user "$(id -u)")" ]]
  echo "No file belongs to anyone else: every file is ours."
}

write_demo_file() {
  local demo_file=$1
  cat >"$demo_file" <<'JSON'
{
  "title": "The notes app",
  "chapters": [
    {
      "card": "List the notes from a terminal",
      "clips": ["terminal/notes-listed"]
    }
  ]
}
JSON
}

become_bare_machine "$@"
main
