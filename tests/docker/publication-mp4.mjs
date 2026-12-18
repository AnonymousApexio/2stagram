import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { removeMp4Metadata } from '../../backend/src/lib/publication-mp4.ts';

// Two blue frames, generated locally. No external media or network required.
const input = await readFile(
  new URL('../fixtures/metadata.mp4', import.meta.url),
);
const title = '2stagram-mp4-test';
assert(input.includes(title), 'Missing title in the MP4 fixture');
const output = await removeMp4Metadata(input);
assert(!output.includes(title), 'Video title was retained');

// This fixture has a single short mdat box. Remuxing must preserve its payload.
function payload(video) {
  const offset = video.indexOf('mdat');
  assert(offset >= 4, 'Missing media data');
  const end = offset - 4 + video.readUInt32BE(offset - 4);
  assert(end > offset + 4 && end <= video.length, 'Invalid media data size');
  return video.subarray(offset + 4, end);
}
assert.deepEqual(payload(output), payload(input));
