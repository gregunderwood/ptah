// Reads a host given by number rather than by name. It imports nothing, since both the adapter's check and the step scripts' reader use it.

export const NUMBER_IN_ADDRESS = String.raw`(?:0x[\da-f]+|\d+)`;
const IPV4_ADDRESS = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6_MARK = ':';

// A browser reads 1234 or 127.1 as an address by number, so a name is read the same way.
export function normalizeHostname(box) {
  try {
    return new URL(`http://${box}`).hostname;
  } catch {
    return box;
  }
}

// An address by number could be any box, so a box is only ever named.
export function isGivenByNumber(hostname) {
  const bareHostname = hostname.replace(/^\[|\]$/g, '');
  return IPV4_ADDRESS.test(bareHostname) || bareHostname.includes(IPV6_MARK);
}
