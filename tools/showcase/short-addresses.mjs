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
    String.raw`(?:HostName|ProxyJump)[\s=]+(${ONE_TO_THREE_NUMBERS})(?![\w.])`,
    'gi',
  ),
];
const HOST_AT_START = new RegExp(
  String.raw`^(?:[^@\s/]*@)?(${ONE_TO_THREE_NUMBERS})(?=\.?(?:$|[:/?#]))`,
  'i',
);

const SSH = { hostLetters: 'J', valueLetters: 'BbcDEeFIiLlmOoPpQRSWw' };
const COPY_OVER_SSH = { hostLetters: 'J', valueLetters: 'BbcDFiloPRSX' };
const PING = { valueLetters: 'cFIilMmNpQSsTtWw' };
const NETCAT = { hostLetters: 'x', valueLetters: 'IiMmOPpqsTVwX' };
const MOSQUITTO = { hostLetters: 'h', valueLetters: 'AfikLMmPpqtuVW' };
const MYSQL = { hostLetters: 'h', valueLetters: 'DePpSu' };
const POSTGRES = { hostLetters: 'h', valueLetters: 'cdFfoPpTUv' };

const CLIENTS_TAKING_A_HOST_FIRST = {
  autossh: { ...SSH, valueLetters: `${SSH.valueLetters}M` },
  curl: { hostLetters: 'x', valueLetters: 'AbCcDdEeFHhKmoPQrTtUuwXYyz' },
  ftp: {},
  mosh: { valueLetters: 'p' },
  mtr: { valueLetters: 'BcfGIiLmPQs' },
  nc: NETCAT,
  ncat: NETCAT,
  netcat: NETCAT,
  nmap: { valueLetters: 'Degip' },
  ping: PING,
  ping6: PING,
  scp: COPY_OVER_SSH,
  sftp: COPY_OVER_SSH,
  ssh: SSH,
  'ssh-copy-id': { valueLetters: 'Fiop' },
  'ssh-keyscan': { valueLetters: 'fOpTt' },
  sshfs: { valueLetters: 'Fop' },
  telnet: { valueLetters: 'beklnX' },
  tracepath: { valueLetters: 'lmp' },
  traceroute: { valueLetters: 'fgimNpqstwz' },
  wget: { valueLetters: 'aBDeIiloOPQRTtUw' },
};
const CLIENTS_TAKING_A_HOST_OPTION = {
  mosquitto_pub: MOSQUITTO,
  mosquitto_sub: MOSQUITTO,
  mysql: MYSQL,
  mysqldump: MYSQL,
  pg_dump: POSTGRES,
  pg_isready: POSTGRES,
  psql: POSTGRES,
  'redis-cli': { hostLetters: 'h', valueLetters: 'adinpru' },
};
const LONG_OPTIONS_WITHOUT_A_VALUE = new Set([
  '--',
  '--compressed',
  '--fail',
  '--globoff',
  '--head',
  '--http1.1',
  '--http2',
  '--include',
  '--insecure',
  '--ipv4',
  '--ipv6',
  '--location',
  '--no-buffer',
  '--no-check-certificate',
  '--no-progress-meter',
  '--quiet',
  '--show-error',
  '--silent',
  '--spider',
  '--verbose',
]);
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
    const name = basename(word);
    const client = readClient(name);
    if (!client) return [];
    const { optionHosts, operands } = readArguments(
      words.slice(index + 1),
      client,
    );
    const firstOperand = client.takesHostFirst ? operands.slice(0, 1) : [];
    return [...optionHosts, ...firstOperand].flatMap(readShortAddresses);
  });
}

function readClient(name) {
  if (Object.hasOwn(CLIENTS_TAKING_A_HOST_FIRST, name)) {
    return { ...CLIENTS_TAKING_A_HOST_FIRST[name], takesHostFirst: true };
  }
  return Object.hasOwn(CLIENTS_TAKING_A_HOST_OPTION, name)
    ? CLIENTS_TAKING_A_HOST_OPTION[name]
    : null;
}

function readArguments(words, client) {
  const optionHosts = [];
  const operands = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (!word.startsWith('-')) {
      operands.push(word);
      continue;
    }
    const option = readOption(word, client);
    const value = option.takesNextWord ? words[++index] : option.gluedValue;
    if (option.namesHost && value) optionHosts.push(value);
  }
  return { optionHosts, operands };
}

function readOption(word, { hostLetters = '', valueLetters = '' }) {
  if (word.startsWith('--')) {
    return {
      takesNextWord:
        !word.includes('=') && !LONG_OPTIONS_WITHOUT_A_VALUE.has(word),
    };
  }
  const letters = [...word.slice(1)];
  const valueStart = letters.findIndex((letter) =>
    `${hostLetters}${valueLetters}`.includes(letter),
  );
  if (valueStart === -1) return { takesNextWord: false };
  const gluedValue = letters.slice(valueStart + 1).join('');
  return {
    namesHost: hostLetters.includes(letters[valueStart]),
    takesNextWord: gluedValue === '',
    gluedValue,
  };
}

function readShortAddresses(value) {
  return value
    .split(',')
    .map((host) => host.match(HOST_AT_START)?.[1])
    .filter(Boolean);
}
