// Puts FTC events on the map. FIRST posts an event's city but not where that is, so this looks each new
// city up once with OpenStreetMap's Nominatim and keeps the answer in deploy/ftc/places.json.
//
//   node scripts/find-places.mjs [--asks 1500] [--again]
//
// Run by hand now and then; the scheduled job only reads the file. One question every 1.5 seconds, as
// Nominatim's usage policy asks for at most one a second. Data © OpenStreetMap contributors (ODbL).
// --again also asks for the cities it did not find before.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {listEvents, place, placeKey, wanted} from './find-ftc.mjs';

const FILE = fileURLToPath(new URL('../deploy/ftc/places.json', import.meta.url)), AGENT = 'SolarScout/1.0 (+https://skyloft.tech)';
const at = process.argv.indexOf('--asks'), again = process.argv.includes('--again');
let left = at < 0 ? 1500 : Number(process.argv[at + 1]), found = 0, asked = 0;
const places = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'));
const save = async () => { await mkdir(new URL('../deploy/ftc/', import.meta.url), {recursive: true}); await writeFile(FILE, JSON.stringify(Object.fromEntries(Object.entries(places).sort(([a], [b]) => a < b ? -1 : 1)), null, 0).replace(/\],/g, '],\n') + '\n'); };
const wants = new Map((await listEvents()).filter((event) => wanted(event, Date.now())).map((event) => [placeKey(event.location), event.location]).filter(([key]) => key && !(key in places) || again && !places[key]));
console.log(wants.size + ' new cities');
for (const [key, location] of wants) {
  if (left-- <= 0) break;
  if (asked++) await new Promise((resolve) => setTimeout(resolve, 1500));
  const {city: posted, region, country} = place(location);
  // Some write the state after the city: "Allen, Texas".
  const city = posted.split(',')[0].trim();
  const answer = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({city, ...(region ? {state: region} : {}), country, format: 'jsonv2', limit: '1'}), {headers: {'User-Agent': AGENT}, signal: AbortSignal.timeout(30000)}).catch(() => null);
  if (!answer?.ok) { console.log('Nominatim answered ' + (answer?.status ?? 'nothing') + '. Stopping here.'); break; }
  const [first] = await answer.json();
  // Null is remembered too, so a city it does not know is not asked for again.
  places[key] = first ? [Number(Number(first.lat).toFixed(3)), Number(Number(first.lon).toFixed(3))] : null;
  if (first) found++;
  if (asked % 50 === 0) { await save(); console.log(asked + ' asked, ' + found + ' found'); }
}
await save();
console.log(asked + ' asked, ' + found + ' found');
