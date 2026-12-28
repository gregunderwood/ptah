// How every showcase video is encoded: the walkthrough recorder and the reel share one frame size, rate and set of H.264 options.

export const FRAME_SIZE = { width: 1920, height: 1080 };
export const FRAMES_PER_SECOND = 30;
// A recording with anything sped up keeps its real-time video beside the final one, to be rendered again from.
export const REALTIME_VIDEO_SUFFIX = '.realtime.mp4';

export const H264_OPTIONS = [
  '-c:v',
  'libx264',
  '-crf',
  '18',
  '-preset',
  'medium',
  '-pix_fmt',
  'yuv420p',
  '-movflags',
  '+faststart',
];

export function readFfmpegPath(environment = process.env) {
  return environment['FFMPEG'] || 'ffmpeg';
}

// tools/lib/ffmpeg.sh picks the ffprobe that matches the ffmpeg in use and passes it here.
export function readFfprobePath(environment = process.env) {
  return environment['FFPROBE'] || 'ffprobe';
}
