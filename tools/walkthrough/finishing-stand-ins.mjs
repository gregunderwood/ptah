// Stand-ins for the browser and ffmpeg, so a spec can finish a recording and read back exactly what was asked of each.

import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FFMPEG_LOG = 'ffmpeg-calls.txt';
const FFMPEG_STAND_IN = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$(dirname "$0")/${FFMPEG_LOG}"
echo "made by ffmpeg" > "\${@: -1}"
`;

export function useFfmpegStandIn(dir) {
  const ffmpeg = join(dir, 'ffmpeg');
  writeFileSync(ffmpeg, FFMPEG_STAND_IN);
  chmodSync(ffmpeg, 0o755);
  process.env['FFMPEG'] = ffmpeg;
  return {
    readCalls: () =>
      readFileSync(join(dir, FFMPEG_LOG), 'utf8').trimEnd().split('\n'),
  };
}

export const BROWSER_STAND_IN = {
  newPage: async () => {
    let shownHtml = '';
    return {
      setContent: async (html) => {
        shownHtml = html;
      },
      locator: () => ({
        screenshot: async ({ path }) => writeFileSync(path, shownHtml),
      }),
      close: async () => {},
    };
  },
};
