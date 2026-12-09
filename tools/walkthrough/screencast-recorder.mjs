import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  findOutputFrameIndex,
  isSize,
  listFileForEachOutputFrame,
  readJpegSize,
} from '../showcase/frame-timeline.mjs';
import {
  FRAME_SIZE,
  FRAMES_PER_SECOND,
  H264_OPTIONS,
  readFfmpegPath,
} from '../showcase/video-encoding.mjs';
import { describeWrongFrameSize } from './recording-settings.mjs';

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const JPEG_QUALITY = 92;
const FIRST_FRAME_WITHIN_MILLISECONDS = 5000;
const FRAME_CHECK_MILLISECONDS = 50;
// JPEG frames are full range; players expect video range, or the colours wash out.
const JPEG_TO_VIDEO_RANGE = 'scale=in_range=full:out_range=tv,format=yuv420p';

// Frames go to disk as they arrive and are encoded after, so a slow encoder never holds the screencast back.
export class ScreencastRecorder {
  startedAt = 0;
  keptFrames = [];
  droppedFrameCount = 0;
  lastDroppedSize = null;

  page;
  framesFolder;

  constructor(page, framesFolder) {
    this.page = page;
    this.framesFolder = framesFolder;
  }

  async start() {
    rmSync(this.framesFolder, { recursive: true, force: true });
    mkdirSync(this.framesFolder, { recursive: true });
    this.startedAt = performance.now();
    await this.page.screencast.start({
      size: FRAME_SIZE,
      quality: JPEG_QUALITY,
      onFrame: (frame) => this.keepFrame(frame.data),
    });
  }

  // Fails within moments when every frame is the wrong size, rather than after the whole walkthrough.
  async requireFramesOfRecordingSize() {
    const giveUpAt = performance.now() + FIRST_FRAME_WITHIN_MILLISECONDS;
    while (this.keptFrames.length === 0 && performance.now() < giveUpAt) {
      await pause(FRAME_CHECK_MILLISECONDS);
    }
    const isOnlyWrongSize =
      this.keptFrames.length === 0 && this.lastDroppedSize !== null;
    if (isOnlyWrongSize) {
      throw new Error(describeWrongFrameSize(this.lastDroppedSize));
    }
  }

  elapsedMilliseconds() {
    return performance.now() - this.startedAt;
  }

  droppedFrames() {
    return this.droppedFrameCount;
  }

  async stop() {
    const stoppedAt = performance.now();
    await this.page.screencast.stop();
    const lastFrame = this.keptFrames[this.keptFrames.length - 1];
    if (!lastFrame) {
      throw new Error(
        this.lastDroppedSize
          ? describeWrongFrameSize(this.lastDroppedSize)
          : 'the screencast sent no frame',
      );
    }
    this.keptFrames.push({
      file: lastFrame.file,
      outputFrameIndex: findOutputFrameIndex(
        stoppedAt,
        this.startedAt,
        FRAMES_PER_SECOND,
      ),
    });
  }

  async encode(videoPath) {
    const ffmpeg = spawn(
      readFfmpegPath(),
      [
        '-v',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(FRAMES_PER_SECOND),
        '-c:v',
        'mjpeg',
        '-i',
        '-',
        '-vf',
        JPEG_TO_VIDEO_RANGE,
        ...H264_OPTIONS,
        videoPath,
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    for (const file of listFileForEachOutputFrame(this.keptFrames)) {
      const isBufferFull = !ffmpeg.stdin.write(readFileSync(file));
      if (isBufferFull) await once(ffmpeg.stdin, 'drain');
    }
    ffmpeg.stdin.end();
    const [exitCode] = await once(ffmpeg, 'close');
    if (exitCode !== 0) throw new Error(`ffmpeg could not encode ${videoPath}`);
    rmSync(this.framesFolder, { recursive: true, force: true });
  }

  // The first frames come at the window's size, before the viewport applies, and an odd height stops libx264.
  keepFrame(jpeg) {
    const frameSize = readJpegSize(jpeg);
    if (!isSize(frameSize, FRAME_SIZE)) {
      this.droppedFrameCount++;
      this.lastDroppedSize = frameSize;
      return;
    }
    const outputFrameIndex = findOutputFrameIndex(
      performance.now(),
      this.startedAt,
      FRAMES_PER_SECOND,
    );
    const file = join(this.framesFolder, `${outputFrameIndex}.jpg`);
    writeFileSync(file, jpeg);
    this.keptFrames.push({ file, outputFrameIndex });
  }
}
