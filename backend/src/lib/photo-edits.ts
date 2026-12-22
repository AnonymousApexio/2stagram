import type { PhotoEdits } from '@2stagram/shared';
import type { Sharp } from 'sharp';

type Matrix = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];
function saturation(amount: number): Matrix {
  const r = (1 - amount) * 0.213,
    g = (1 - amount) * 0.715,
    b = (1 - amount) * 0.072;
  return [
    [r + amount, g, b],
    [r, g + amount, b],
    [r, g, b + amount],
  ];
}
function preset(name: PhotoEdits['preset']): Matrix {
  switch (name) {
    case 'mono':
      return saturation(0);
    case 'sepia':
      return [
        [0.393, 0.769, 0.189],
        [0.349, 0.686, 0.168],
        [0.272, 0.534, 0.131],
      ];
    case 'vivid':
      return saturation(1.6);
    case 'cool':
      return [
        [0.88, 0, 0],
        [0, 1, 0],
        [0, 0, 1.14],
      ];
    case 'warm':
      return [
        [1.14, 0, 0],
        [0, 1, 0],
        [0, 0, 0.88],
      ];
    default:
      return saturation(1);
  }
}
function multiply(a: Matrix, b: Matrix): Matrix {
  const red: Matrix[0] = [b[0][0], b[1][0], b[2][0]];
  const green: Matrix[0] = [b[0][1], b[1][1], b[2][1]];
  const blue: Matrix[0] = [b[0][2], b[1][2], b[2][2]];
  function row(values: Matrix[0]): Matrix[0] {
    const sum = ([r, g, blue]: Matrix[0]) =>
      values[0] * r + values[1] * g + values[2] * blue;
    return [sum(red), sum(green), sum(blue)];
  }
  return [row(a[0]), row(a[1]), row(a[2])];
}
/** Applies a bounded crop in rotated image space and preserves alpha. */
export function applyPhotoEdits(
  image: Sharp,
  options: PhotoEdits,
  width: number,
  height: number,
) {
  const { rotation, crop, brightness, contrast, preset: name } = options;
  const [w, h] = rotation % 180 ? [height, width] : [width, height];
  if (rotation) image.rotate(rotation);
  if (crop) {
    const left = Math.min(w - 1, Math.round((crop.x * w) / 100));
    const top = Math.min(h - 1, Math.round((crop.y * h) / 100));
    image.extract({
      left,
      top,
      width: Math.max(
        1,
        Math.min(w - left, Math.round((crop.width * w) / 100)),
      ),
      height: Math.max(
        1,
        Math.min(h - top, Math.round((crop.height * h) / 100)),
      ),
    });
  }
  const matrix = multiply(
    saturation(1 + options.saturation / 100),
    preset(name),
  );
  const factor = (1 + brightness / 100) * (1 + contrast / 100);
  const offset = (-127.5 * contrast) / 100;
  return image
    .toColourspace('srgb')
    .recomb(matrix)
    .linear([factor, factor, factor], [offset, offset, offset]);
}
