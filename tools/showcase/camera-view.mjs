// The part of a page a camera shows: large enough to read, with all of what it is about in it.

export function keepWithin(value, lowest, highest) {
  return Math.min(Math.max(value, lowest), highest);
}

// clearBelowShare is the share of the view, from the bottom up, that something drawn over the picture may cover.
export function fitView(
  boxes,
  { frame, narrowestWidth, marginPixels, clearBelowShare = 0 },
) {
  const aspect = frame.width / frame.height;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const clearShare = 1 - clearBelowShare;
  const width = Math.min(
    Math.max(
      narrowestWidth,
      right - left + 2 * marginPixels,
      ((bottom - top + 2 * marginPixels) / clearShare) * aspect,
    ),
    frame.width,
  );
  const height = width / aspect;
  return {
    x: keepWithin((left + right - width) / 2, 0, frame.width - width),
    y: keepWithin(
      (top + bottom - height * clearShare) / 2,
      0,
      frame.height - height,
    ),
    width,
    height,
  };
}

// Where a box of the page lands in the picture once the camera shows only the view.
export function placeInView(box, view, frame) {
  const scale = frame.width / view.width;
  return {
    x: (box.x - view.x) * scale,
    y: (box.y - view.y) * scale,
    width: box.width * scale,
    height: box.height * scale,
  };
}
