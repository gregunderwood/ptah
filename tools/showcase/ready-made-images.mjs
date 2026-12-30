import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FORM_FACTORS } from '../lib/full-page-screenshot.mjs';

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
// The length and name of the header chunk, which every PNG opens with, and the whole of the chunk that ends one.
const PNG_HEADER_CHUNK = Buffer.from('0000000d49484452', 'hex');
const PNG_END_CHUNK = Buffer.from('0000000049454e44ae426082', 'hex');
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const BYTES_PER_MEGABYTE = 1024 * 1024;
const IMAGE_MEGABYTES_AT_MOST = 10;
const PHONE_IMAGE_NAME = /-phone-(before|after)\.png$/;
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif)$/i;

export function listImageNames(item) {
  const sides = item.isAfterOnly ? ['after'] : ['before', 'after'];
  return item.pages.flatMap((page) =>
    sides.flatMap((side) =>
      Object.keys(FORM_FACTORS).map(
        (formFactorName) =>
          `${describePageInName(page)}-${formFactorName}-${side}.png`,
      ),
    ),
  );
}

// As ptah screenshots names its own shots: a moved page, <before>=<after>, by where it is now.
function describePageInName(page) {
  return page
    .slice(page.indexOf('=') + 1)
    .replace(/^\//, '')
    .replaceAll('/', '-');
}

export function findImageProblems(item, folder) {
  if (!existsSync(folder)) return ['the folder does not exist'];
  const imageNames = listImageNames(item);
  const strayImages = readdirSync(folder).filter(
    (fileName) =>
      IMAGE_EXTENSION.test(fileName) && !imageNames.includes(fileName),
  );
  return [
    ...imageNames.flatMap((imageName) => findImageProblem(imageName, folder)),
    ...findRepeatedImages(item, folder),
    ...strayImages.map(
      (fileName) => `${fileName} is not one of the item's images`,
    ),
  ];
}

function findImageProblem(imageName, folder) {
  const path = join(folder, imageName);
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return [`${imageName} is missing`];
  if (!file.isFile()) return [`${imageName} is a link, not a file`];
  if (file.size > IMAGE_MEGABYTES_AT_MOST * BYTES_PER_MEGABYTE) {
    return [`${imageName} is larger than ${IMAGE_MEGABYTES_AT_MOST} MB`];
  }
  return readPngSize(path) ? [] : [`${imageName} is not a whole PNG`];
}

// One shot saved under both names would show the desktop page as the phone's.
function findRepeatedImages(item, folder) {
  return listImageNames(item)
    .filter((imageName) => PHONE_IMAGE_NAME.test(imageName))
    .flatMap((phoneName) => {
      const desktopName = phoneName.replace(
        PHONE_IMAGE_NAME,
        '-desktop-$1.png',
      );
      const phoneSize = readPngSize(join(folder, phoneName));
      const isSameSize =
        phoneSize && phoneSize === readPngSize(join(folder, desktopName));
      return isSameSize
        ? [`${phoneName} is the same size as ${desktopName}, ${phoneSize}`]
        : [];
    });
}

function readPngSize(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return null;
  const contents = readFileSync(path);
  if (!isWholePng(contents)) return null;
  const width = contents.readUInt32BE(PNG_WIDTH_OFFSET);
  const height = contents.readUInt32BE(PNG_HEIGHT_OFFSET);
  return width > 0 && height > 0 ? `${width} by ${height}` : null;
}

function isWholePng(contents) {
  const opening = Buffer.concat([PNG_SIGNATURE, PNG_HEADER_CHUNK]);
  return (
    contents.subarray(0, opening.length).equals(opening) &&
    contents.subarray(-PNG_END_CHUNK.length).equals(PNG_END_CHUNK)
  );
}
