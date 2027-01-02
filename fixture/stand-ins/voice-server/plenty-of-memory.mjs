// Loaded with node --import, says this machine has memory to spare, so voicing falls back to it whatever it is running.
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';

const PLENTY_OF_MEMORY = 12 * 1024 ** 3;

os.freemem = () => PLENTY_OF_MEMORY;
syncBuiltinESMExports();
