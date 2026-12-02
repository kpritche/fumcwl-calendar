// Writes dev/fixture.json: the made-up church from the tests, for checking the page without Planning Center.
import { writeFile } from 'node:fs/promises';
import { buildFeed } from '../feed/model.mjs';
import { input } from '../test/fixtures/pco.mjs';

await writeFile(new URL('./fixture.json', import.meta.url), JSON.stringify(buildFeed(input()).feed));
