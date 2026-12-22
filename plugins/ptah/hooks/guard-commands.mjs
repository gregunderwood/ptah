#!/usr/bin/env node
// Refuses, before it runs, a shell command that breaks a rule no session may break.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTECTED_BRANCH = 'main';
const LINE_START = String.raw`(?:^|\\n)\s*`;
const ATTRIBUTION_PATTERNS = [
  new RegExp(`${LINE_START}co-authored-by:`, 'im'),
  new RegExp(`${LINE_START}(?:🤖\\s*)?generated with \\[?claude`, 'im'),
];
const SEGMENT_OPERATORS = new Set(['&&', '||', ';', '|', '&', '\n', '(', ')']);
const REDIRECTION = /^\d*(?:>>?|<|&>)&?(?<target>.*)$/;
const SHELLS_TAKING_A_COMMAND = new Set(['bash', 'sh', 'zsh', 'dash']);
const COMMAND_PREFIXES = new Set(['env', 'command', 'exec', 'time', 'nohup']);
const GIT_OPTIONS_WITH_A_VALUE = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
]);
const PUSH_OPTIONS_WITH_A_VALUE = new Set([
  '-o',
  '--push-option',
  '--repo',
  '--receive-pack',
  '--exec',
]);
const PUSH_EVERY_BRANCH_OPTIONS = new Set(['--all', '--mirror']);
const MESSAGE_FILE_OPTIONS = new Set(['-F', '--file', '--body-file']);

const REASONS = {
  attribution:
    'ptah: never add a Co-Authored-By trailer or any other AI attribution to a commit message or PR description. Remove it and run the command again.',
  pushToMain: `ptah: never push to \`${PROTECTED_BRANCH}\`. Push the issue's own branch and open a PR; merging is the user's call.`,
  merge:
    "ptah: never merge a PR. Merging is the user's call: say the PR is ready and stop.",
  npxPtah:
    'ptah: never run ptah through npx, which fetches an unrelated public package named ptah. Run `ptah` from the PATH; if it is missing, ask the user to install it.',
};

export function findRefusal(command, workingFolder) {
  for (const words of splitIntoSimpleCommands(command)) {
    const refusal = findRefusalForWords(words, command, workingFolder);
    if (refusal) return refusal;
  }
  return null;
}

function findRefusalForWords(rawWords, wholeCommand, workingFolder) {
  const words = dropCommandPrefixes(dropRedirections(rawWords));
  const [program, ...args] = words;
  if (!program) return null;
  if (SHELLS_TAKING_A_COMMAND.has(program)) {
    return findRefusalInShellArgument(args, workingFolder);
  }
  if (program === 'git')
    return findGitRefusal(args, wholeCommand, workingFolder);
  if (program === 'gh') return findGhRefusal(args, wholeCommand, workingFolder);
  if (isNpxPtah(program, args)) return REASONS.npxPtah;
  return null;
}

function findRefusalInShellArgument(args, workingFolder) {
  const commandOptionIndex = args.findIndex((arg) => /^-[a-z]*c$/.test(arg));
  if (commandOptionIndex === -1) return null;
  const script = args[commandOptionIndex + 1];
  return script ? findRefusal(script, workingFolder) : null;
}

function findGitRefusal(args, wholeCommand, workingFolder) {
  const { subcommand, subcommandArgs, gitFolder } = readGitInvocation(
    args,
    workingFolder,
  );
  if (subcommand === 'commit') {
    return textCarriesAttribution(subcommandArgs, wholeCommand, gitFolder)
      ? REASONS.attribution
      : null;
  }
  if (subcommand === 'push') {
    return pushReachesProtectedBranch(subcommandArgs, gitFolder)
      ? REASONS.pushToMain
      : null;
  }
  return null;
}

function findGhRefusal(args, wholeCommand, workingFolder) {
  const [area, action] = args;
  if (area === 'pr' && action === 'merge') return REASONS.merge;
  if (area === 'api' && args.some(isMergeEndpoint)) return REASONS.merge;
  const writesPullRequestText =
    (area === 'pr' && (action === 'create' || action === 'edit')) ||
    (area === 'api' && args.some(isPullRequestEndpoint));
  if (
    writesPullRequestText &&
    textCarriesAttribution(args, wholeCommand, workingFolder)
  ) {
    return REASONS.attribution;
  }
  return null;
}

function isNpxPtah(program, args) {
  const packageArgs =
    program === 'npx'
      ? args
      : program === 'npm' && args[0] === 'exec'
        ? args.slice(1)
        : null;
  if (!packageArgs) return false;
  const firstPackage = packageArgs.find((arg) => !arg.startsWith('-'));
  return /^ptah(@|$)/.test(firstPackage ?? '');
}

function readGitInvocation(args, workingFolder) {
  let gitFolder = workingFolder;
  let index = 0;
  while (index < args.length && args[index].startsWith('-')) {
    const option = args[index];
    if (option === '-C') gitFolder = resolveFolder(gitFolder, args[index + 1]);
    index += GIT_OPTIONS_WITH_A_VALUE.has(option) ? 2 : 1;
  }
  return {
    subcommand: args[index],
    subcommandArgs: args.slice(index + 1),
    gitFolder,
  };
}

function textCarriesAttribution(args, wholeCommand, folder) {
  const messageTexts = [wholeCommand, ...readMessageFiles(args, folder)];
  return messageTexts.some((text) =>
    ATTRIBUTION_PATTERNS.some((pattern) => pattern.test(text)),
  );
}

function readMessageFiles(args, folder) {
  const files = [];
  args.forEach((arg, index) => {
    if (MESSAGE_FILE_OPTIONS.has(arg)) files.push(args[index + 1]);
    const inline = arg.match(/^(?:--file|--body-file)=(.+)$/);
    if (inline) files.push(inline[1]);
    const fieldFromFile = arg.match(/^[a-z_]+=@(.+)$/);
    if (fieldFromFile) files.push(fieldFromFile[1]);
  });
  return files
    .filter(Boolean)
    .map((file) => resolveFolder(folder, file))
    .filter((path) => existsSync(path))
    .map((path) => readFileSync(path, 'utf8'));
}

function pushReachesProtectedBranch(pushArgs, gitFolder) {
  if (pushArgs.some((arg) => PUSH_EVERY_BRANCH_OPTIONS.has(arg))) return true;
  const positional = readPositionalArgs(pushArgs, PUSH_OPTIONS_WITH_A_VALUE);
  const refspecs = positional.slice(1);
  if (refspecs.length === 0)
    return currentBranch(gitFolder) === PROTECTED_BRANCH;
  return refspecs.some((refspec) =>
    refspecTargetsProtectedBranch(refspec, gitFolder),
  );
}

function refspecTargetsProtectedBranch(refspec, gitFolder) {
  const withoutForce = refspec.replace(/^\+/, '');
  const target = withoutForce.includes(':')
    ? withoutForce.slice(withoutForce.indexOf(':') + 1)
    : withoutForce;
  const branch = target.replace(/^refs\/heads\//, '');
  if (branch === PROTECTED_BRANCH) return true;
  return branch === 'HEAD' && currentBranch(gitFolder) === PROTECTED_BRANCH;
}

function readPositionalArgs(args, optionsWithAValue) {
  const positional = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--') {
      positional.push(...args.slice(index + 1));
      break;
    }
    if (optionsWithAValue.has(arg)) index += 1;
    else if (!arg.startsWith('-')) positional.push(arg);
  }
  return positional;
}

function isMergeEndpoint(arg) {
  return /(^|\/)pulls\/\d+\/merge$/.test(arg);
}

function isPullRequestEndpoint(arg) {
  return /(^|\/)pulls(\/\d+)?$/.test(arg);
}

function currentBranch(gitFolder) {
  try {
    return execFileSync('git', ['-C', gitFolder, 'branch', '--show-current'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function resolveFolder(base, path) {
  if (!path) return base;
  return isAbsolute(path) ? path : resolve(base, path);
}

function dropRedirections(words) {
  const kept = [];
  for (let index = 0; index < words.length; index += 1) {
    const redirection = words[index].match(REDIRECTION);
    if (!redirection) kept.push(words[index]);
    else if (redirection.groups.target === '') index += 1;
  }
  return kept;
}

function dropCommandPrefixes(words) {
  let index = 0;
  while (
    index < words.length &&
    (COMMAND_PREFIXES.has(words[index]) || isVariableAssignment(words[index]))
  ) {
    index += 1;
  }
  return words.slice(index);
}

function isVariableAssignment(word) {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);
}

export function splitIntoSimpleCommands(command) {
  const commands = [[]];
  for (const token of tokenize(command)) {
    if (token.isOperator) commands.push([]);
    else commands.at(-1).push(token.word);
  }
  return commands.filter((words) => words.length > 0);
}

function tokenize(command) {
  const tokens = [];
  let word = '';
  let hasWord = false;
  let quote = null;
  const finishWord = () => {
    if (hasWord) tokens.push({ word });
    word = '';
    hasWord = false;
  };
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    if (quote) {
      if (character === quote) quote = null;
      else if (character === '\\' && quote === '"')
        word += command[++index] ?? '';
      else word += character;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      hasWord = true;
    } else if (character === '\\') {
      word += command[++index] ?? '';
      hasWord = true;
    } else if (character === ' ' || character === '\t') {
      finishWord();
    } else {
      const operator = readOperator(command, index);
      if (operator) {
        finishWord();
        tokens.push({ isOperator: true });
        index += operator.length - 1;
      } else {
        word += character;
        hasWord = true;
      }
    }
  }
  finishWord();
  return tokens;
}

function readOperator(command, index) {
  if (isPartOfRedirection(command, index)) return null;
  const pair = command.slice(index, index + 2);
  if (SEGMENT_OPERATORS.has(pair)) return pair;
  const single = command[index];
  return SEGMENT_OPERATORS.has(single) ? single : null;
}

function isPartOfRedirection(command, index) {
  if (command[index] !== '&') return false;
  return /[<>]/.test(command[index - 1] ?? '') || command[index + 1] === '>';
}

function readHookInput() {
  // A guard that cannot read its input lets the command run, so a fault here never stops a session.
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

function denyToolCall(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
}

function main() {
  const input = readHookInput();
  const command = input?.tool_input?.command;
  if (input?.tool_name !== 'Bash' || typeof command !== 'string') return;
  const refusal = findRefusal(command, input.cwd ?? process.cwd());
  if (refusal) denyToolCall(refusal);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
