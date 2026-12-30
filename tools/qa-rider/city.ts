// Writes the made-up city of the browser tests as a map file: tsx city.ts <file.pmtiles>
import { writeFileSync } from 'node:fs';
import { tinyCity } from '../../apps/client/e2e/helpers/tiny-city';

writeFileSync(process.argv[2]!, tinyCity({ lat: 31.3712, lng: 74.2486 }));
