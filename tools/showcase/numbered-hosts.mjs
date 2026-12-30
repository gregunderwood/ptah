// Finds a host a command or a typed session gives by number, to catch an accident rather than somebody hiding an address. Loopback is this machine, so it is never found.

import { isIPv6 } from 'node:net';
import {
  NUMBER_IN_ADDRESS,
  isGivenByNumber,
  normalizeHostname,
} from '../config/given-by-number.mjs';
import { findShortAddresses } from './short-addresses.mjs';

const URL_HOST_CHARACTERS = String.raw`[^\s/?#'"\\:@\[\];,&|<>(){}\x60]+`;
const URL_HOST = new RegExp(
  String.raw`[a-z][\w+.-]*://(?:[^\s/?#'"]*@)?(${URL_HOST_CHARACTERS})`,
  'gi',
);
const DOTTED_QUAD = new RegExp(
  String.raw`(?<![\d.])(${NUMBER_IN_ADDRESS}(?:\.${NUMBER_IN_ADDRESS}){3})(?!\.?\d)`,
  'gi',
);
// It may be glued to a one-letter option, as in -hfe80::1.
const IPV6_CANDIDATE =
  /(?:(?<!\w)|(?<=(?<!\S)-[a-z]))(?=[\da-f.]*:[\da-f.]*:)[\da-f:.]+(?:%[\w.-]+)?(?![\w-])/gi;
// Code names a path so, as in db::add.
const NAMED_PATH = /^[a-f]+(?:::[a-f]+)+$/i;
const URL_BEFORE_BRACKETED_HOST = /:\/\/(?:[^\s/]*@)?\[$/;

// A small number, such as a port, reads as 0.0.x.y.
const UNROUTABLE_ADDRESS = /^0\./;
// A server listens on every address of its own machine by these, and reaches no other.
const EVERY_LOCAL_ADDRESS = ['0.0.0.0', '[::]'];
const LOOPBACK_ADDRESS = /^(?:127\.|\[::1\]$|\[::ffff:7f[\da-f]{2}:)/;

// Each text is one word of a command, or a line a session types.
export function findHostsGivenByNumber(texts) {
  const wholeText = texts.join('\n');
  const ipv6Addresses = findIpv6Addresses(wholeText);
  const remainingText = ipv6Addresses.reduce(
    (remaining, address) => remaining.replaceAll(address, ' '),
    wholeText,
  );
  const hosts = [
    ...ipv6Addresses,
    ...findCaptured(remainingText, DOTTED_QUAD),
    ...findCaptured(remainingText, URL_HOST),
    ...findShortAddresses(texts).filter(isRoutable),
  ];
  return [...new Set(hosts)].filter(
    (host) => isHostGivenByNumber(host) && !isThisMachine(host),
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
    .filter(
      ({ 0: candidate, index }) =>
        !NAMED_PATH.test(candidate) || opensUrlHost(text.slice(0, index)),
    )
    .map(([candidate]) => listWithoutNeighbours(candidate).find(isIPv6))
    .filter(Boolean);
}

function opensUrlHost(textBefore) {
  return URL_BEFORE_BRACKETED_HOST.test(textBefore);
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

function isRoutable(host) {
  return !UNROUTABLE_ADDRESS.test(readHostname(host));
}

function isThisMachine(host) {
  return (
    isLoopbackAddress(host) || EVERY_LOCAL_ADDRESS.includes(readHostname(host))
  );
}

function findCaptured(text, pattern) {
  return [...text.matchAll(pattern)].map(([, captured]) => captured);
}
