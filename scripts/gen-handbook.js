// Regenerates docs/handbook/blueprints.md from data/blueprints.json.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderBlueprintsPage } from '../server.js';

fs.writeFileSync(fileURLToPath(new URL('../docs/handbook/blueprints.md', import.meta.url)), renderBlueprintsPage() + '\n');
console.log('docs/handbook/blueprints.md written');
