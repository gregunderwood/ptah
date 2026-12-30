import {
  chmodSync,
  existsSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

const DEFAULT_FILE_MODE = 0o644;
const FILE_PERMISSION_BITS = 0o777;

// Written whole beside the file, then renamed over it, so a reader never sees half of it; a symlink keeps its place.
export function replaceFile(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const targetPath = existsSync(path) ? realpathSync(path) : path;
  const partialPath = `${targetPath}.ptah-partial`;
  const mode = readFileMode(targetPath);
  rmSync(partialPath, { force: true });
  writeFileSync(partialPath, text, { mode });
  chmodSync(partialPath, mode);
  renameSync(partialPath, targetPath);
}

function readFileMode(path) {
  return existsSync(path)
    ? statSync(path).mode & FILE_PERMISSION_BITS
    : DEFAULT_FILE_MODE;
}
