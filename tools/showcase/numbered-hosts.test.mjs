import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  findHostsGivenByNumber,
  isHostGivenByNumber,
  isLoopbackAddress,
} from './numbered-hosts.mjs';

const HOSTS_FOUND = [
  ['ssh 10.0.0.50 true', '10.0.0.50'],
  ['ssh deploy@10.0.0.50', '10.0.0.50'],
  ['curl http://10.0.0.50:8080/notes', '10.0.0.50'],
  ['curl http://127.0.0.1@10.0.0.50/', '10.0.0.50'],
  ['some-client -h10.0.0.50', '10.0.0.50'],
  ['ssh -L 8080:10.0.0.50:80 bench-box', '10.0.0.50'],
  ['env NOTES_HOST=10.0.0.50 deploy.sh', '10.0.0.50'],
  ['cat </dev/tcp/10.0.0.50/80', '10.0.0.50'],
  ['ssh 0.0.0.0', '0.0.0.0'],
  ['ping 010.0.0.062', '010.0.0.062'],
  ['ping 0xa.0.0.0x32', '0xa.0.0.0x32'],
  ['ping 192.168.001.008', '192.168.001.008'],
  ['ssh fe80::1', 'fe80::1'],
  ['ssh deploy@fe80::1%eth0', 'fe80::1%eth0'],
  ['curl -g http://[fe80::1%25eth0]:8080/', 'fe80::1%25eth0'],
  ['curl -g [2001:DB8::5]:8080', '2001:DB8::5'],
  ['some-client -hfe80::1', 'fe80::1'],
  ['ping ::ffff:10.0.0.50', '::ffff:10.0.0.50'],
  ['ping ::ffff:a00:32', '::ffff:a00:32'],
  ['ping 64:ff9b::127.0.0.1', '64:ff9b::127.0.0.1'],
  ['ping ::', '::'],
  ['ssh 167772210', '167772210'],
  ['ssh 0x0a000032', '0x0a000032'],
  ['ssh 01200000062', '01200000062'],
  ['ssh 10.50', '10.50'],
  ['ssh -v 10.0.50', '10.0.50'],
  ['rsync notes.txt 10.50:notes.txt', '10.50'],
  ['ssh -L 8080:10.50:80 bench-box', '10.50'],
  ["sh -c 'sleep 1.5; ssh 10.50 true'", '10.50'],
  ['some-client --host=10.50', '10.50'],
  ['some-client -h 167772210', '167772210'],
  ['git clone git@167772210:notes', '167772210'],
  ['cat </dev/tcp/10.50/80', '10.50'],
  ['open http://10.50/', '10.50'],
  ['open http://someone:made-up@167772210/', '167772210'],
  ['open http://10%2e0%2e0%2e50/', '10%2e0%2e0%2e50'],
];

const LOOPBACK_ADDRESSES = [
  '127.0.0.1',
  '127.8.9.10',
  '127.1',
  '2130706433',
  '0x7f000001',
  '0177.0.0.1',
  '::1',
  '[::1]',
  '::1%lo',
  '0:0:0:0:0:0:0:1',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
];

const TEXTS_NAMING_NO_HOST = [
  'npm install notes@1.2.3',
  'npm install notes@22',
  'node --version 22.5.1',
  'ls logs/20261228',
  'head -c 33554432 notes.txt',
  'date -d @1766900000',
  "sh -c 'sleep 1.5; curl localhost:8610'",
  'curl --max-time 2.5 localhost:8610',
  'curl localhost:8610/packages/1.2.3',
  'curl http://$NOTES_HOST/',
  'ssh -p 2222 bench-box',
  'nc localhost 8080',
  'docker run -p 8080:80 notes',
  'cargo test notes::add::twice',
  'echo ::error::12:34:56',
  'echo aa:bb:cc:dd:ee:ff',
  'snmpget 1.3.6.1.2.1',
];

describe('finding a host given by number', () => {
  for (const [text, host] of HOSTS_FOUND) {
    it(`finds ${host} in: ${text}`, () => {
      assert.deepEqual(findHostsGivenByNumber(text), [host]);
      assert.equal(isHostGivenByNumber(host), true);
    });
  }

  for (const address of LOOPBACK_ADDRESSES) {
    it(`passes over ${address}, which is this machine`, () => {
      assert.equal(isLoopbackAddress(address), true);
      assert.deepEqual(findHostsGivenByNumber(`ssh ${address} true`), []);
    });
  }

  it('passes over a loopback address in a URL and beside a port', () => {
    assert.deepEqual(
      findHostsGivenByNumber(
        'curl http://127.0.0.1:3000 http://[::1]:3000 http://127.1/ --resolve notes.example:443:::1',
      ),
      [],
    );
  });

  it('finds an address beside a loopback one', () => {
    assert.deepEqual(
      findHostsGivenByNumber('ssh -L 127.0.0.1:8080:10.0.0.50:80 bench-box'),
      ['10.0.0.50'],
    );
  });

  for (const text of TEXTS_NAMING_NO_HOST) {
    it(`finds none in: ${text}`, () => {
      assert.deepEqual(findHostsGivenByNumber(text), []);
    });
  }
});
