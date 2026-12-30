// Finds an address of one to three numbers, such as 10.50 or 167772210, where a host clearly stands. Elsewhere such a number is a version, a date, a size or a reading.

import { basename } from 'node:path';
import { splitIntoSimpleCommands } from '../../plugins/ptah/hooks/shell-words.mjs';
import { NUMBER_IN_ADDRESS } from '../config/given-by-number.mjs';

const ONE_TO_THREE_NUMBERS = String.raw`${NUMBER_IN_ADDRESS}(?:\.${NUMBER_IN_ADDRESS}){0,2}`;

// notes@1.2.3 is a package at a version, so more than one number after an @ counts only before a colon, as in user@10.50:notes.
const HOST_PLACES_IN_TEXT = [
  new RegExp(String.raw`[\w.-]@(${NUMBER_IN_ADDRESS})(?![\w.])`, 'gi'),
  new RegExp(String.raw`[\w.-]@(${ONE_TO_THREE_NUMBERS})(?=:)`, 'gi'),
  new RegExp(String.raw`/dev/(?:tcp|udp)/(${ONE_TO_THREE_NUMBERS})/`, 'gi'),
  new RegExp(
    String.raw`(?:^|\s)(?:--(?:host(?:name)?|proxy|preproxy|socks[45]a?|socks5-hostname)|-connect)[\s=]+(${ONE_TO_THREE_NUMBERS})(?![\w.])`,
    'gi',
  ),
  new RegExp(
    String.raw`\b(?:tcp|udp|openssl|ssl)[46]?(?:-connect)?:(${ONE_TO_THREE_NUMBERS})(?=:)`,
    'gi',
  ),
  new RegExp(
    String.raw`(?:HostName|ProxyJump)[\s=]+(${ONE_TO_THREE_NUMBERS})(?![\w.])`,
    'gi',
  ),
];
const HOST_AT_START = new RegExp(
  String.raw`^(?:[^@\s/]*@)?(${ONE_TO_THREE_NUMBERS})(?=\.?(?:$|[:/?#]))`,
  'i',
);

const CLIENTS_TAKING_A_HOST_FIRST = [
  'autossh',
  'curl',
  'dig',
  'ftp',
  'mosh',
  'mtr',
  'nc',
  'ncat',
  'netcat',
  'nmap',
  'ping',
  'ping6',
  'rsync',
  'scp',
  'sftp',
  'ssh',
  'ssh-copy-id',
  'ssh-keyscan',
  'sshfs',
  'telnet',
  'tracepath',
  'traceroute',
  'wget',
];
const HOST_OPTION_LETTERS = {
  autossh: 'J',
  curl: 'x',
  mosquitto_pub: 'h',
  mosquitto_sub: 'h',
  mysql: 'h',
  mysqldump: 'h',
  nc: 'x',
  netcat: 'x',
  pg_dump: 'h',
  pg_isready: 'h',
  psql: 'h',
  'redis-cli': 'h',
  scp: 'J',
  sftp: 'J',
  ssh: 'J',
};
// Any other option before a number may take no value, so the number is read as a host.
const OPTIONS_TAKING_A_DECIMAL = {
  curl: [
    '-d',
    '-m',
    '--connect-timeout',
    '--data',
    '--data-binary',
    '--data-raw',
    '--data-urlencode',
    '--json',
    '--max-time',
    '--retry-delay',
    '--retry-max-time',
    '--tls-max',
  ],
  mtr: ['-i', '--interval'],
  nc: ['-i', '-w'],
  ncat: ['-i', '-w'],
  netcat: ['-i', '-w'],
  ping: ['-i', '-W', '-w'],
  ping6: ['-i', '-W', '-w'],
  traceroute: ['-w', '-z'],
  wget: ['-T', '-w', '--timeout', '--wait'],
};
const REDIRECTION = /^(?:&|\d*)[<>]/;
const REDIRECTION_AWAITING_ITS_FILE = /^(?:&|\d*)[<>]+[&|]?$/;
const SHELL_BLANK = /[ \t\n]/;

// Each text is one word of a command, or a line a session types.
export function findShortAddresses(texts) {
  const commands = [texts, ...texts.flatMap(listCommandsInScript)];
  return commands.flatMap((words) => [
    ...findHostsInText(words.join(' ')),
    ...findHostsGivenToClients(dropRedirections(words)),
  ]);
}

// A word with a blank in it may be a script, as in sh -c 'ssh bench-box'.
function listCommandsInScript(text) {
  if (!SHELL_BLANK.test(text)) return [];
  return splitIntoSimpleCommands(text).flatMap(({ words, substitutions }) => [
    words,
    ...[...words, ...substitutions].flatMap(listCommandsInScript),
  ]);
}

function dropRedirections(words) {
  return words
    .filter(
      (word, index) =>
        !REDIRECTION.test(word) &&
        !REDIRECTION_AWAITING_ITS_FILE.test(words[index - 1] ?? ''),
    )
    .map((word) => word.replace(/[<>].*$/s, ''));
}

function findHostsInText(text) {
  return HOST_PLACES_IN_TEXT.flatMap((place) =>
    [...text.matchAll(place)].map(([, host]) => host),
  );
}

function findHostsGivenToClients(words) {
  return words.flatMap((word, index) => {
    const client = basename(word);
    const clientArguments = words.slice(index + 1);
    return [
      ...listHostOptionValues(client, clientArguments),
      ...listPossibleFirstOperands(client, clientArguments),
    ].flatMap(readShortAddresses);
  });
}

// Read wherever the letter stands, glued to its value or not, so no other option can hide it.
function listHostOptionValues(client, clientArguments) {
  const hostLetter = readOwn(HOST_OPTION_LETTERS, client);
  if (!hostLetter) return [];
  return clientArguments.flatMap((word, index) => {
    if (!isShortOption(word) || !word.includes(hostLetter)) return [];
    const gluedValue = word.slice(word.indexOf(hostLetter) + 1);
    return [gluedValue || (clientArguments[index + 1] ?? '')];
  });
}

// A word after an option may be its value or the first operand, so both are read; one after neither ends the search.
function listPossibleFirstOperands(client, clientArguments) {
  if (!CLIENTS_TAKING_A_HOST_FIRST.includes(client)) return [];
  const decimalOptions = readOwn(OPTIONS_TAKING_A_DECIMAL, client) ?? [];
  const possibleOperands = [];
  let previousWord = '';
  for (const word of clientArguments) {
    const isValueOrOperand = !isOption(word);
    if (isValueOrOperand && !decimalOptions.includes(previousWord)) {
      possibleOperands.push(word);
      if (!isOption(previousWord)) break;
    }
    previousWord = word;
  }
  return possibleOperands;
}

function readOwn(table, name) {
  return Object.hasOwn(table, name) ? table[name] : undefined;
}

// dig writes its own as +short.
function isOption(word) {
  return /^[-+]/.test(word);
}

function isShortOption(word) {
  return word.startsWith('-') && !word.startsWith('--');
}

function readShortAddresses(value) {
  return value
    .split(',')
    .map((host) => host.match(HOST_AT_START)?.[1])
    .filter(Boolean);
}
