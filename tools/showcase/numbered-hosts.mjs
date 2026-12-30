// Finds each host a command or a typed session gives by number, in any form a resolver reads as an address. Loopback is this machine, so it is never found.

import { isIPv6 } from 'node:net';
import {
  isGivenByNumber,
  normalizeHostname,
} from '../config/given-by-number.mjs';

const NUMBER = String.raw`(?:0x[\da-f]+|\d+)`;
const ONE_TO_THREE_NUMBERS = String.raw`${NUMBER}(?:\.${NUMBER}){0,2}`;
const URL_HOST_CHARACTERS = String.raw`[^\s/?#'"\\:@\[\];,&|<>(){}\x60]+`;
const URL_HOST = new RegExp(
  String.raw`[a-z][\w+.-]*://(?:[^\s/?#'"]*@)?(${URL_HOST_CHARACTERS})`,
  'gi',
);
const DOTTED_QUAD = new RegExp(
  String.raw`(?<![\d.])(${NUMBER}(?:\.${NUMBER}){3})(?!\.?\d)`,
  'gi',
);
// It may be glued to a one-letter option, as in -hfe80::1.
const IPV6_CANDIDATE =
  /(?:(?<!\w)|(?<=(?<!\S)-[a-z]))(?=[\da-f.]*:[\da-f.]*:)[\da-f:.]+(?:%[\w.-]+)?(?![\w-])/gi;

// One to three numbers are an address too, such as 10.50, but also a version, a date or a size, so they count only where a host goes.
const SHORT_ADDRESS_PLACES = [
  new RegExp(
    String.raw`(?:^|\s)(?:-h|--host(?:name)?)[\s=]*(${ONE_TO_THREE_NUMBERS})(?![\w.])`,
    'gi',
  ),
  new RegExp(String.raw`[\w.-]@(${NUMBER})(?![\w.])`, 'gi'),
  new RegExp(String.raw`/dev/(?:tcp|udp)/(${ONE_TO_THREE_NUMBERS})/`, 'gi'),
];
const NETWORK_CLIENTS = [
  'autossh',
  'curl',
  'dig',
  'ftp',
  'lftp',
  'mosh',
  'mosquitto_pub',
  'mosquitto_sub',
  'mtr',
  'mysql',
  'nc',
  'ncat',
  'netcat',
  'nmap',
  'nslookup',
  'ping',
  'ping6',
  'psql',
  'redis-cli',
  'rsync',
  'scp',
  'sftp',
  'socat',
  'ssh',
  'ssh-copy-id',
  'ssh-keyscan',
  'telnet',
  'tracepath',
  'traceroute',
  'wget',
];
const NAMES_NETWORK_CLIENT = new RegExp(
  String.raw`(?:^|[\s'"/(\x60])(?:${NETWORK_CLIENTS.join('|')})(?=$|[\s'"])`,
  'i',
);
const OPTIONS_TAKING_SECONDS = [
  'connect-timeout',
  'interval',
  'max-time',
  'retry-delay',
  'retry-max-time',
  'timeout',
  'wait',
];
const NOT_SECONDS = `(?<!--(?:${OPTIONS_TAKING_SECONDS.join('|')})[\\s=]+)`;
const SHORT_ADDRESS_GIVEN_TO_CLIENT = new RegExp(
  String.raw`(?:(?<=^|[\s'"=@,])${NOT_SECONDS}(${ONE_TO_THREE_NUMBERS})(?=\.?(?:$|[\s'":/,)\x60]))|(?<=:)(${ONE_TO_THREE_NUMBERS})(?=:))`,
  'gi',
);
const BETWEEN_COMMANDS = /&&|&(?=\s|$)|\|+|;|\n|\$\(/;
const UNROUTABLE_ADDRESS = /^0\./;
const LOOPBACK_ADDRESS = /^(?:127\.|\[::1\]$|\[::ffff:7f[\da-f]{2}:)/;

export function findHostsGivenByNumber(text) {
  const ipv6Addresses = findIpv6Addresses(text);
  const remainingText = ipv6Addresses.reduce(
    (remaining, address) => remaining.replaceAll(address, ' '),
    text,
  );
  const hosts = [
    ...ipv6Addresses,
    ...findCaptured(remainingText, DOTTED_QUAD),
    ...findCaptured(remainingText, URL_HOST),
    ...findShortAddresses(remainingText),
  ];
  return [...new Set(hosts)].filter(
    (host) => isHostGivenByNumber(host) && !isLoopbackAddress(host),
  );
}

export function isHostGivenByNumber(host) {
  return isGivenByNumber(readHostname(host));
}

export function isLoopbackAddress(host) {
  return LOOPBACK_ADDRESS.test(readHostname(host));
}

function readHostname(host) {
  const [address] = host.replace(/^\[|\]$/g, '').split('%');
  return normalizeHostname(isIPv6(address) ? `[${address}]` : host);
}

function findIpv6Addresses(text) {
  return [...text.matchAll(IPV6_CANDIDATE)]
    .map(([candidate]) => listWithoutNeighbours(candidate).find(isIPv6))
    .filter(Boolean);
}

// The full stop ending a sentence, and the port before an address in curl --resolve, are written against it.
function listWithoutNeighbours(candidate) {
  const withoutEnd = candidate.replace(/[.:]$/, '');
  return [
    candidate,
    withoutEnd,
    candidate.replace(/^\d+:/, ''),
    withoutEnd.replace(/^\d+:/, ''),
  ];
}

function findShortAddresses(text) {
  const givenToClients = text
    .split(BETWEEN_COMMANDS)
    .filter((command) => NAMES_NETWORK_CLIENT.test(command))
    .flatMap((command) => findCaptured(command, SHORT_ADDRESS_GIVEN_TO_CLIENT));
  return [
    ...SHORT_ADDRESS_PLACES.flatMap((place) => findCaptured(text, place)),
    ...givenToClients,
  ].filter((host) => !UNROUTABLE_ADDRESS.test(readHostname(host)));
}

function findCaptured(text, pattern) {
  return [...text.matchAll(pattern)].map((match) =>
    match.slice(1).find((captured) => captured !== undefined),
  );
}
