// Browsers keep the site's styles and scripts for hours. Each link to one carries a short code made
// from the file's contents, so a changed file is always fetched again. Run after editing any of them.
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const site = fileURLToPath(new URL('../site/', import.meta.url));

// The number at the start gives every file a new link when it goes up.
export function stamp(html, read) {
  return html.replace(/((?:href|src)=")(\/[\w./-]+\.(?:css|js))(?:\?v=[^"]*)?"/g, (link, start, path) => {
    const text = read(path);
    if (text === null) return link;
    return start + path + '?v=' + createHash('sha256').update('2').update(text.replace(/\r/g, '')).digest('hex').slice(0, 10) + '"';
  });
}

export const readSite = (path) => existsSync(site + path.slice(1)) ? readFileSync(site + path.slice(1), 'utf8') : null;

export const pages = () => readdirSync(site, {recursive: true}).map((name) => name.replaceAll('\\', '/')).filter((name) => name.endsWith('.html'))
  .map((name) => ({name, text: readFileSync(site + name, 'utf8')}));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const {name, text} of pages()) {
    const next = stamp(text, readSite);
    if (next !== text) { writeFileSync(site + name, next); console.log('Updated ' + name); }
  }
}
