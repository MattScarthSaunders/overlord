// Every local link, image, script and stylesheet in site/ must point at a
// file that's there, and every #fragment at an id on that page.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'site');
const pages = [];
const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full);
        } else if (/\.(html|css)$/.test(entry.name)) {
            pages.push(full);
        }
    }
};
walk(root);

const ids = new Map();
const idsOf = (file) => {
    if (!ids.has(file)) {
        const html = fs.readFileSync(file, 'utf8');
        ids.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
    }
    return ids.get(file);
};

/** The file a site URL is served from, as Render serves it. */
const resolve = (from, url) => {
    const target = url.startsWith('/') ? path.join(root, url) : path.resolve(path.dirname(from), url);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        return path.join(target, 'index.html');
    }
    return target;
};

let problems = 0;
for (const file of pages) {
    const text = fs.readFileSync(file, 'utf8');
    const refs = file.endsWith('.css')
        ? [...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1])
        : [...text.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    for (const ref of refs) {
        if (/^(https?:|mailto:|data:)/.test(ref)) {
            continue;
        }
        const [urlPath, fragment] = ref.split('#');
        const target = urlPath ? resolve(file, urlPath) : file;
        const where = path.relative(root, file);
        if (!fs.existsSync(target)) {
            console.error(`${where}: missing ${ref}`);
            problems += 1;
        } else if (fragment && target.endsWith('.html') && !idsOf(target).has(fragment)) {
            console.error(`${where}: no #${fragment} in ${path.relative(root, target)}`);
            problems += 1;
        }
    }
}
console.log(`Checked ${pages.length} files: ${problems ? `${problems} broken` : 'all links good'}.`);
process.exit(problems ? 1 : 0);
