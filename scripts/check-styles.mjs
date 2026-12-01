import { readFileSync } from 'node:fs';

const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const selectors = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(:has\()/gi;
let found = false;
for (const match of styles.matchAll(selectors)) {
	if (!match[1]) continue;
	const line = styles.slice(0, match.index).split('\n').length;
	console.error(`styles.css:${line}: Replace :has() with a class selector to avoid costly style invalidation.`);
	found = true;
}
if (found) process.exitCode = 1;
