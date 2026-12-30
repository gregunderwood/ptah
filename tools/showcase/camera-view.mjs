// The part of a page a camera shows: large enough to read, with all of what it is about in it.

export function keepWithin(value, lowest, highest) {
  return Math.min(Math.max(value, lowest), highest);
}

export function coverBoxes(boxes) {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

// clearBelowShare is the share of the view, from the bottom up, that something drawn over the picture may cover.
export function fitView(
  boxes,
  { frame, narrowestWidth, marginPixels, clearBelowShare = 0 },
) {
  const aspect = frame.width / frame.height;
  const subject = coverBoxes(boxes);
  const clearShare = 1 - clearBelowShare;
  const width = Math.min(
    Math.max(
      narrowestWidth,
      subject.width + 2 * marginPixels,
      ((subject.height + 2 * marginPixels) / clearShare) * aspect,
    ),
    frame.width,
  );
  const height = width / aspect;
  return {
    x: keepWithin(
      subject.x + (subject.width - width) / 2,
      0,
      frame.width - width,
    ),
    y: keepWithin(
      subject.y + (subject.height - height * clearShare) / 2,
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
