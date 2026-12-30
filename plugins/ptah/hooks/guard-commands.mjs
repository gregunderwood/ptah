#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitIntoSimpleCommands } from './shell-words.mjs';

const PROTECTED_BRANCH = 'main';
const GIT_WAIT_MILLISECONDS = 2000;
const CONFIRM_OPTION = '--confirm';
const NO_OBJECTION = '{}';

const LINE_START = String.raw`(?:^|\\n)\s*`;
const ATTRIBUTION_PATTERNS = [
  new RegExp(`${LINE_START}(?:--trailer=?)?co-authored-by\\s*[:=]`, 'im'),
  new RegExp(`${LINE_START}(?:🤖\\s*)?generated with \\[?claude`, 'im'),
];

const LONG_OPTION_JOINED_TO_ITS_VALUE = /^--[a-z-]+=/;
const SHORT_OPTIONS_JOINED_TO_A_VALUE = /^-[A-Za-z]+/;
const VARIABLE_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const REDIRECTION = /^\d*(?:>>?|<|&>)&?(?<target>.*)$/;
const SHELL_COMMAND_OPTION = /^-[a-z]*c$/;
const INLINE_MESSAGE_FILE = /^(?:--file|--body-file)=(?<path>.+)$/;
const FIELD_FROM_FILE = /^[a-z_]+=@(?<path>.+)$/;
const MERGE_ENDPOINT = /(^|\/)pulls\/\d+\/merge$/;
const PULL_REQUEST_ENDPOINT = /(^|\/)pulls(\/\d+)?$/;
const GRAPHQL_MERGE = /mergePullRequest/;
const PTAH_PACKAGE = /^ptah(@|$)/;
const FORCE_MARK = /^\+/;
const BRANCH_REF_PREFIX = /^refs\/heads\//;

const SHELLS_TAKING_A_COMMAND = new Set(['bash', 'sh', 'zsh', 'dash']);
const COMMAND_PREFIXES = new Set([
  'env',
  'command',
  'exec',
  'time',
  'nohup',
  'nice',
  'sudo',
  'xargs',
]);
const PREFIXES_TAKING_AN_ARGUMENT = new Set(['timeout']);
const PREFIX_OPTIONS_WITH_A_VALUE = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-U', '--user', '--group']),
  timeout: new Set(['-s', '-k', '--signal', '--kill-after']),
  nice: new Set(['-n', '--adjustment']),
  xargs: new Set(['-n', '-I', '-L', '-P', '-s', '-d', '-E']),
  env: new Set(['-u', '-C', '-S', '--unset', '--chdir']),
};
const FOLDER_CHANGERS = new Set(['cd', 'pushd']);
const HEAD_NAMES = new Set(['HEAD', '@']);
const SUBSHELL_OPEN = '(';
const SUBSHELL_CLOSE = ')';
const PACKAGE_RUNNERS = [
  ['npx'],
  ['bunx'],
  ['npm', 'exec'],
  ['npm', 'x'],
  ['pnpm', 'dlx'],
  ['yarn', 'dlx'],
];
const GIT_OPTIONS_WITH_A_VALUE = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
]);
const GH_OPTIONS_WITH_A_VALUE = new Set(['-R', '--repo', '--hostname']);
const PUSH_OPTIONS_WITH_A_VALUE = new Set([
  '-o',
  '--push-option',
  '--repo',
  '--receive-pack',
  '--exec',
]);
const PUSH_EVERY_BRANCH_OPTIONS = new Set(['--all', '--mirror']);
const MESSAGE_FILE_OPTIONS = new Set(['-F', '--file', '--body-file']);
const PULL_REQUEST_TEXT_ACTIONS = new Set(['create', 'edit']);
const HOME_FOLDER_MARK = '~';
const PREVIOUS_FOLDER_MARK = '-';

const REASONS = {
  attribution:
    'ptah: never add a Co-Authored-By trailer or any other AI attribution to a commit message or PR description. Remove it and run the command again.',
  pushToMain: `ptah: never push to \`${PROTECTED_BRANCH}\`. Push the issue's own branch and open a PR; merging is the user's call.`,
  merge:
    "ptah: never merge a PR. Merging is the user's call: say the PR is ready and stop.",
  npxPtah:
    'ptah: never run ptah through npx or another package runner, which fetches an unrelated public package named ptah. Run `ptah` from the PATH; if it is missing, ask the user to install it.',
};

const CHECKS_BY_PROGRAM = {
  git: findGitRefusal,
  gh: findGhRefusal,
  ...Object.fromEntries(
    [...SHELLS_TAKING_A_COMMAND].map((shell) => [
      shell,
      findRefusalInShellArgument,
    ]),
  ),
};

export function findRefusal(command, workingFolder) {
  let folder = workingFolder;
  const foldersOutsideSubshells = [];
  for (const {
    words: rawWords,
    operatorsBefore,
    substitutions,
  } of splitIntoSimpleCommands(command)) {
    for (const operator of operatorsBefore) {
      if (operator === SUBSHELL_OPEN) foldersOutsideSubshells.push(folder);
      if (operator === SUBSHELL_CLOSE) {
        folder = foldersOutsideSubshells.pop() ?? folder;
      }
    }
    const words = dropCommandPrefixes(dropRedirections(rawWords));
    if (FOLDER_CHANGERS.has(words[0])) {
      folder = changeFolder(folder, words[1]);
      continue;
    }
    const refusal =
      findRefusalInSubstitutions(substitutions, folder) ??
      findRefusalForWords(words, command, folder);
    if (refusal) return refusal;
  }
  return null;
}

function findRefusalInSubstitutions(substitutions, folder) {
  for (const substitution of substitutions) {
    const refusal = findRefusal(substitution, folder);
    if (refusal) return refusal;
  }
  return null;
}

function findRefusalForWords(words, wholeCommand, folder) {
  const [program, ...args] = words;
  if (!program) return null;
  if (runsPtahThroughAPackageRunner(words)) return REASONS.npxPtah;
  const check = CHECKS_BY_PROGRAM[program];
  return check ? check(args, wholeCommand, folder) : null;
}

function findRefusalInShellArgument(args, wholeCommand, folder) {
  const commandOptionIndex = args.findIndex((arg) =>
    SHELL_COMMAND_OPTION.test(arg),
  );
  if (commandOptionIndex === -1) return null;
  const script = args[commandOptionIndex + 1];
  return script ? findRefusal(script, folder) : null;
}

function findGitRefusal(args, wholeCommand, folder) {
  const { subcommand, subcommandArgs, gitFolder } = readGitInvocation(
    args,
    folder,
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

function findGhRefusal(args, wholeCommand, folder) {
  const [area, action] = readPositionalArgs(args, GH_OPTIONS_WITH_A_VALUE);
  if (mergesAPullRequest(area, action, args, wholeCommand)) {
    return REASONS.merge;
  }
  if (
    writesPullRequestText(area, action, args) &&
    textCarriesAttribution(args, wholeCommand, folder)
  ) {
    return REASONS.attribution;
  }
  return null;
}

function mergesAPullRequest(area, action, args, wholeCommand) {
  if (area === 'pr') return action === 'merge';
  if (area !== 'api') return false;
  if (args.some((arg) => MERGE_ENDPOINT.test(arg))) return true;
  return action === 'graphql' && GRAPHQL_MERGE.test(wholeCommand);
}

function writesPullRequestText(area, action, args) {
  if (area === 'pr') return PULL_REQUEST_TEXT_ACTIONS.has(action);
  return area === 'api' && args.some((arg) => PULL_REQUEST_ENDPOINT.test(arg));
}

function runsPtahThroughAPackageRunner(words) {
  const runner = PACKAGE_RUNNERS.find((runnerWords) =>
    runnerWords.every((word, index) => words[index] === word),
  );
  if (!runner) return false;
  const firstPackage = words
    .slice(runner.length)
    .find((arg) => !arg.startsWith('-'));
  return PTAH_PACKAGE.test(firstPackage ?? '');
}

function readGitInvocation(args, folder) {
  let gitFolder = folder;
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
  const texts = [
    wholeCommand,
    ...args,
    ...args.flatMap(readValuesJoinedToOptions),
    ...readMessageFiles(args, folder),
  ];
  return texts.some((text) =>
    ATTRIBUTION_PATTERNS.some((pattern) => pattern.test(text)),
  );
}

function readValuesJoinedToOptions(arg) {
  const longOption = arg.match(LONG_OPTION_JOINED_TO_ITS_VALUE);
  if (longOption) return [arg.slice(longOption[0].length)];
  const shortOptions = arg.match(SHORT_OPTIONS_JOINED_TO_A_VALUE);
  if (!shortOptions) return [];
  const optionLetters = [...shortOptions[0].slice(1)];
  return optionLetters.map((letter, letterIndex) => arg.slice(letterIndex + 2));
}

function readMessageFiles(args, folder) {
  return findMessageFilePaths(args)
    .map((path) => resolveFolder(folder, path))
    .filter(isRegularFile)
    .map((path) => readFileSync(path, 'utf8'));
}

function findMessageFilePaths(args) {
  const paths = [];
  args.forEach((arg, index) => {
    if (MESSAGE_FILE_OPTIONS.has(arg)) paths.push(args[index + 1]);
    const inlinePath =
      arg.match(INLINE_MESSAGE_FILE) ?? arg.match(FIELD_FROM_FILE);
    if (inlinePath) paths.push(inlinePath.groups.path);
  });
  return paths.filter(Boolean);
}

function isRegularFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function pushReachesProtectedBranch(pushArgs, gitFolder) {
  if (pushArgs.some((arg) => PUSH_EVERY_BRANCH_OPTIONS.has(arg))) return true;
  const positional = readPositionalArgs(pushArgs, PUSH_OPTIONS_WITH_A_VALUE);
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) {
    return currentBranch(gitFolder) === PROTECTED_BRANCH;
  }
  return refspecs.some((refspec) =>
    refspecTargetsProtectedBranch(refspec, gitFolder),
  );
}

function refspecTargetsProtectedBranch(refspec, gitFolder) {
  const withoutForce = refspec.replace(FORCE_MARK, '');
  const target = withoutForce.includes(':')
    ? withoutForce.slice(withoutForce.indexOf(':') + 1)
    : withoutForce;
  const branch = target.replace(BRANCH_REF_PREFIX, '');
  if (branch === PROTECTED_BRANCH) return true;
  return (
    HEAD_NAMES.has(branch) && currentBranch(gitFolder) === PROTECTED_BRANCH
  );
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

function currentBranch(gitFolder) {
  try {
    return execFileSync('git', ['-C', gitFolder, 'branch', '--show-current'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_WAIT_MILLISECONDS,
    }).trim();
  } catch {
    return null;
  }
}

function changeFolder(folder, target) {
  if (target === undefined || target === HOME_FOLDER_MARK) return homedir();
  if (target === PREVIOUS_FOLDER_MARK) return folder;
  if (target.startsWith(`${HOME_FOLDER_MARK}/`)) {
    return join(homedir(), target.slice(2));
  }
  return resolveFolder(folder, target);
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
  while (index < words.length) {
    const word = words[index];
    if (PREFIXES_TAKING_AN_ARGUMENT.has(word)) {
      index = skipPrefixOptions(words, index + 1, word) + 1;
    } else if (COMMAND_PREFIXES.has(word)) {
      index = skipPrefixOptions(words, index + 1, word);
    } else if (VARIABLE_ASSIGNMENT.test(word)) {
      index += 1;
    } else {
      break;
    }
  }
  return words.slice(index);
}

function skipPrefixOptions(words, index, prefix) {
  const optionsWithAValue = PREFIX_OPTIONS_WITH_A_VALUE[prefix] ?? new Set();
  let next = index;
  while (next < words.length && words[next].startsWith('-')) {
    next += optionsWithAValue.has(words[next]) ? 2 : 1;
  }
  return next;
}

function readHookInput() {
  return JSON.parse(readFileSync(0, 'utf8'));
}

function judgeHookInput(input) {
  const command = input?.tool_input?.command;
  if (input?.tool_name !== 'Bash' || typeof command !== 'string') return null;
  return findRefusal(command, input.cwd ?? process.cwd());
}

// Tells a caller that the command was judged and allowed, which silence cannot.
function confirmNoObjection() {
  process.stdout.write(NO_OBJECTION);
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
  // Any fault lets the command run, so the guard can never stop a session.
  try {
    const refusal = judgeHookInput(readHookInput());
    if (refusal) denyToolCall(refusal);
    else if (process.argv.includes(CONFIRM_OPTION)) confirmNoObjection();
  } catch {
    return;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
