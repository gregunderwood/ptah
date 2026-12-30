#!/usr/bin/env bash
# PTAH_IMAGE=<image> fixture/stand-ins/screenshots-in-a-container.sh
# Takes the notes app's screenshots before and after a change, through the launcher, with the stand-ins for GitHub and AWS ahead on the container's PATH.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/bare-machine.sh"

readonly PATH_IN_CONTAINER="/usr/local/bin:/usr/bin:/bin"

main() {
  install_launcher
  make_notes_project ~/projects/notes
  cd ~/projects/notes
  change_a_page
  local stand_ins="$PWD/stand-ins"
  type_command "ptah run env PATH=$stand_ins:$PATH_IN_CONTAINER ptah screenshots 1 notes settings"
  echo "The screenshots taken."
  type_command "ls dist/stand-ins/media/*"
  echo "All the screenshots listed."
}

# The base is where origin/main was, so the before side is the app as it was before this commit.
change_a_page() {
  git remote add origin "$PWD"
  git fetch --quiet origin main
  git switch --quiet --create 1-rename-the-notes
  sed -i 's/Notes/Garden notes/' app/pages.mjs
  git "${COMMIT_IDENTITY[@]}" commit --quiet --all --message "feat: name the notes after the garden"
}

become_bare_machine "$@"
main
