import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPublicationFileStorage } from '../../src/repositories/publication-file-storage.ts';

let directory: string;
const KEY = '11111111-1111-4111-8111-111111111111.webp';
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), '2stagram-media-test-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('Real filesystem media adapter', () => {
  it.each([
    { start: -1, end: 1 },
    { start: 0, end: 99 },
    { start: 2, end: 1 },
    { start: 0.5, end: 1 },
  ])('should_close_file_when_storage_range_is_invalid_%#', async (range) => {
    const storage = createPublicationFileStorage(directory);
    await storage.write(KEY, Buffer.from('abc'));
    await expect(storage.open(KEY, range)).rejects.toThrow(
      'Invalid stored media range.',
    );
    await storage.remove(KEY);
  });
  it('should_reject_read_when_storage_entry_is_not_a_regular_file', async () => {
    await mkdir(join(directory, KEY));
    await expect(
      createPublicationFileStorage(directory).open(KEY, { start: 0, end: 0 }),
    ).rejects.toBeDefined();
  });
  it('should_write_read_and_remove_when_storage_key_is_valid', async () => {
    const storage = createPublicationFileStorage(directory);
    await storage.write(KEY, Buffer.from('abcde'));
    const stream = await storage.open(KEY, { start: 1, end: 3 });
    expect(await stream.toArray()).toEqual([Buffer.from('bcd')]);
    await storage.remove(KEY);
    await expect(readFile(join(directory, KEY))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(storage.remove(KEY)).resolves.toBeUndefined();
  });
  it.each([
    '../outside',
    '/absolute',
    'C:\\outside',
    'x'.repeat(1000),
    KEY + '.exe',
    KEY.replace('.webp', '.webm'),
  ])(
    'should_reject_traversal_when_storage_key_is_untrusted_%#',
    async (key) => {
      const storage = createPublicationFileStorage(directory);
      await expect(
        storage.write(key, Buffer.from('bad')),
      ).rejects.toBeDefined();
      await expect(
        storage.open(key, { start: 0, end: 1 }),
      ).rejects.toBeDefined();
      await expect(storage.remove(key)).rejects.toBeDefined();
    },
  );
  it('should_preserve_existing_file_when_generated_name_collides', async () => {
    const storage = createPublicationFileStorage(directory);
    await writeFile(join(directory, KEY), 'original');
    await expect(
      storage.write(KEY, Buffer.from('replacement')),
    ).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await readFile(join(directory, KEY), 'utf8')).toBe('original');
  });
  it('should_leave_no_file_when_write_is_already_cancelled', async () => {
    const storage = createPublicationFileStorage(directory);
    const controller = new AbortController();
    controller.abort();
    await expect(
      storage.write(KEY, Buffer.from('test'), controller.signal),
    ).rejects.toBeDefined();
    await expect(readFile(join(directory, KEY))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
