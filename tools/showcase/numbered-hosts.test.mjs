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
  ['ssh 167772210', '167772210'],
  ['ssh 0x0a000032', '0x0a000032'],
  ['ssh 01200000062', '01200000062'],
  ['ssh 10.50', '10.50'],
  ['ssh -v 10.0.50', '10.0.50'],
  ["sh -c 'sleep 1.5; ssh 10.50 true'", '10.50'],
  ['some-client --host=10.50', '10.50'],
  ['git clone git@167772210:notes', '167772210'],
  ['cat </dev/tcp/10.50/80', '10.50'],
  ['open http://10.50/', '10.50'],
  ['open http://someone:made-up@167772210/', '167772210'],
  ['open http://10%2e0%2e0%2e50/', '10%2e0%2e0%2e50'],
  ["sh -c 'ssh 192.2>/dev/null'", '192.2'],
  ["sh -c 'ssh 2>/dev/null 192.2'", '192.2'],
  ["sh -c 'ssh 2> /dev/null 192.2'", '192.2'],
  ["sh -c 'ssh -v \\\n192.2'", '192.2'],
  ["sh -c 'notes=$(ssh 192.2 cat notes.txt)'", '192.2'],
  ["curl -H 'Accept: text/html;q=0.9' 192.2", '192.2'],
  ['curl -x3221225989:3128 http://notes.example/', '3221225989'],
  ['curl -sx 192.2:3128 http://notes.example/', '192.2'],
  ['curl --proxy 192.2:3128 http://notes.example/', '192.2'],
  ['curl --silent -m 2.5 192.0.517:8080/notes', '192.0.517'],
  ['ssh 3221225989 true', '3221225989'],
  ['/usr/bin/ssh -p 2222 ops@192.0.517 true', '192.0.517'],
  ['ssh -J bench-box,ops@192.2 notes-box', '192.2'],
  ['ssh -o ProxyJump=192.2 notes-box', '192.2'],
  ['ssh bench-box ssh 192.2', '192.2'],
  ['scp 192.2:notes.txt .', '192.2'],
  ['ping -c 1 192.2', '192.2'],
  ['mosquitto_pub -h 192.2 -t temp -m 21.5', '192.2'],
  ['psql -h192.2 notes', '192.2'],
  ['git clone ops@192.0.517:notes', '192.0.517'],
  ['sshfs 192.0.517:/x /m', '192.0.517'],
  ['openssl s_client -connect 192.0.517:443', '192.0.517'],
  ["psql -c 'select 10.0.0.50'", '10.0.0.50'],
  ['mysql -u root -p -h 192.2 notes', '192.2'],
  ['mysql -uroot -ph192.2 notes', '192.2'],
  ['pg_dump -v -h 192.2 notes', '192.2'],
  ['pg_dump -c -h 192.2 notes', '192.2'],
  ['scp -B 192.2:notes.txt .', '192.2'],
  ['wget --mirror 192.2/notes', '192.2'],
  ['wget --continue 192.2', '192.2'],
  ['curl --fail-with-body 192.2', '192.2'],
  ['curl -m 2.5 --made-up-flag 192.2', '192.2'],
  ['curl -d 12.50 192.2', '192.2'],
  ['nmap --open 192.2', '192.2'],
  ['nmap -oN out.txt 192.2', '192.2'],
  ['ssh -i notes.pem -v 192.2 true', '192.2'],
  ['rsync 192.2:notes.txt .', '192.2'],
  ['rsync -a ops@192.2:notes.txt .', '192.2'],
  ['dig @192.2 notes.example', '192.2'],
  ['dig +short @192.2 notes.example', '192.2'],
  ['socat - TCP:192.2:80', '192.2'],
  ['curl http://[dead::beef]/', 'dead::beef'],
];

// The reference says these are not seen, since the rule guards against an accident.
const HOSTS_NOT_SEEN = [
  'BOX=3221225989; ssh $BOX',
  'git clone 3221225989:notes',
  'scp notes.txt 192.2:notes.txt',
  'ssh -L 8080:192.2:80 bench-box',
  'dig notes.example @192.2',
  'ssh dead::beef',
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
  'mosquitto_pub -h localhost -t temp -m 21.5',
  'curl -m 2.5 localhost:8610',
  'curl -d amount=12.50 localhost:8610',
  'curl -d 12.50 localhost:8610',
  'curl --json 21.5 localhost:8610',
  "psql -c 'select 1.5'",
  'redis-cli set price 9.99',
  'ping -i 1.5 bench-box',
  'ssh bench-box sleep 1.5',
  'ssh -t bench-box sleep 1.5',
  'ssh -o ConnectTimeout=5 -p 2222 bench-box sleep 1.5',
  'curl -s -m 2.5 -d 12.50 localhost:8610',
  'curl -s localhost:8610 -d 12.50',
  'mysql -h localhost -e "select 1.5"',
  'ls -h logs 20261228',
  'npx vite --host 0.0.0.0',
  'npx vite --host ::',
  'docker run -p 0.0.0.0:80:80 notes',
  'cargo test db::add',
];

function findHostsInLine(line) {
  return findHostsGivenByNumber([line]);
}

describe('finding a host given by number', () => {
  for (const [text, host] of HOSTS_FOUND) {
    it(`finds ${host} in: ${text}`, () => {
      assert.deepEqual(findHostsInLine(text), [host]);
      assert.equal(isHostGivenByNumber(host), true);
    });
  }

  for (const address of LOOPBACK_ADDRESSES) {
    it(`passes over ${address}, which is this machine`, () => {
      assert.equal(isLoopbackAddress(address), true);
      assert.deepEqual(findHostsInLine(`ssh ${address} true`), []);
    });
  }

  it('passes over a loopback address in a URL and beside a port', () => {
    assert.deepEqual(
      findHostsInLine(
        'curl http://127.0.0.1:3000 http://[::1]:3000 http://127.1/ --resolve notes.example:443:::1',
      ),
      [],
    );
  });

  it('finds an address beside a loopback one', () => {
    assert.deepEqual(
      findHostsInLine('ssh -L 127.0.0.1:8080:10.0.0.50:80 bench-box'),
      ['10.0.0.50'],
    );
  });

  for (const text of TEXTS_NAMING_NO_HOST) {
    it(`finds none in: ${text}`, () => {
      assert.deepEqual(findHostsInLine(text), []);
    });
  }

  for (const text of HOSTS_NOT_SEEN) {
    it(`does not see the one in: ${text}`, () => {
      assert.deepEqual(findHostsInLine(text), []);
    });
  }

  it('reads the words of a command as they are, without splitting them', () => {
    const header = ['curl', '-H', 'Accept: text/html;q=0.9'];
    assert.deepEqual(findHostsGivenByNumber([...header, '192.2']), ['192.2']);
    assert.deepEqual(
      findHostsGivenByNumber(['sh', '-c', 'sleep 1.5; ssh 192.2 true']),
      ['192.2'],
    );
    assert.deepEqual(
      findHostsGivenByNumber(['ssh', 'bench-box', 'sleep 1.5']),
      [],
    );
  });
});
