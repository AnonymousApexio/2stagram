import { writeFile } from 'node:fs/promises';
import { format } from 'prettier';
import { createPublicationOpenApi } from '../backend/src/lib/publication-openapi.ts';

const target = new URL('../docs/api/publication.openapi.json', import.meta.url);
await writeFile(
  target,
  await format(JSON.stringify(createPublicationOpenApi()), { parser: 'json' }),
);
