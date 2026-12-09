import { execFileSync } from 'node:child_process';
import { basename, resolve } from 'node:path';

const PROJECT_ROOT_VARIABLE = 'PTAH_PROJECT_ROOT';
const GITHUB_REMOTE = /github\.com[:/][^/]+\/([^/]+?)(?:\.git)?\/?$/;

// The tools are installed once per machine, so the project is the checkout they are run from, not the folder they sit in.
export function findProjectRoot(startDir = process.cwd()) {
  const namedRoot = process.env[PROJECT_ROOT_VARIABLE];
  if (namedRoot) return resolve(namedRoot);
  return runGit(startDir, ['rev-parse', '--show-toplevel']);
}

export function findRepositoryName(projectRoot) {
  const remoteUrl = readOriginUrl(projectRoot);
  return GITHUB_REMOTE.exec(remoteUrl ?? '')?.[1] ?? basename(projectRoot);
}

function readOriginUrl(projectRoot) {
  try {
    return runGit(projectRoot, ['remote', 'get-url', 'origin']);
  } catch {
    return null;
  }
}

function runGit(folder, gitArguments) {
  return execFileSync('git', ['-C', folder, ...gitArguments], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
