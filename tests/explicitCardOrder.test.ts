import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { App, BasesEntry, BasesPropertyId, BasesViewConfig, TFile } from 'obsidian';
import { KanbanView } from '../src/kanbanView.ts';
import { sortByCardOrder, updateCardOrderContent } from '../src/utils/explicitCardOrder.ts';
import {
	createDivWithMethods,
	createMockApp,
	createMockBasesEntry,
	createMockQueryController,
	createMockTFile,
	setupKanbanViewWithApp,
	setupTestEnvironment,
	triggerDataUpdate,
} from './helpers.ts';
import { getFrontMatterInfo, ListValue, NumberValue, parseYaml, stringifyYaml } from './mocks/obsidian.ts';

setupTestEnvironment();

const status = 'note.status' as BasesPropertyId;
const lane = 'note.lane' as BasesPropertyId;
const rank = 'note.rank' as BasesPropertyId;

function frontmatter(content: string): Record<string, unknown> {
	return parseYaml(getFrontMatterInfo(content).frontmatter) as Record<string, unknown>;
}

function createBoard() {
	const notes = new Map([
		['A.md', '---\n{"status":"Todo","lane":"High","rank":1}\n---\nA'],
		['B.md', '---\n{"status":"Todo","lane":"High","rank":2}\n---\nB'],
		['C.md', '---\n{"status":"Done","lane":"Low","rank":1}\n---\nC'],
	]);
	const entries = () =>
		Array.from(notes, ([path, content]) => {
			const properties = Object.fromEntries(
				Object.entries(frontmatter(content)).map(([key, value]) => [`note.${key}`, value]),
			);
			return createMockBasesEntry(createMockTFile(path), properties);
		}).reverse();
	const controller = createMockQueryController(entries(), [status, lane, rank]);
	const { config, data } = controller as unknown as { config: BasesViewConfig; data: { data: BasesEntry[] } };
	config.getAsPropertyId = (key: string) => {
		const value: unknown = config.get(key);
		return typeof value === 'string' ? (value as BasesPropertyId) : null;
	};
	const app = createMockApp();
	const { fileManager }: App = app;
	const writes: string[] = [];
	app.vault.process = async (file: TFile, update: (content: string) => string) => {
		const previous = notes.get(file.path)!;
		const next = update(previous);
		if (previous !== next) writes.push(file.path);
		notes.set(file.path, next);
		return next;
	};
	fileManager.processFrontMatter = async (file: TFile, update: (properties: Record<string, unknown>) => void) => {
		const content = notes.get(file.path)!;
		const info = getFrontMatterInfo(content);
		const properties = frontmatter(content);
		update(properties);
		notes.set(file.path, content.slice(0, info.from) + stringifyYaml(properties) + content.slice(info.to));
		writes.push(file.path);
	};
	config.set('groupByProperty', status);
	config.set('swimlaneByProperty', lane);
	config.set('cardOrderProperty', rank);
	config.set('sort', [{ property: 'file.name', direction: 'DESC' }]);
	config.set('cardOrders', { [`${status}\u001F${lane}`]: { 'High\u001FTodo': ['A.md', 'B.md'] } });
	const view = new KanbanView(controller, createDivWithMethods());
	setupKanbanViewWithApp(view, app);
	triggerDataUpdate(view);
	const cell = (band: string, column: string): HTMLElement => {
		const body = view.containerEl.querySelector<HTMLElement>(
			`.obk-swimlane[data-swimlane-value="${band}"] .obk-column[data-column-value="${column}"] .obk-column-body`,
		);
		assert.ok(body);
		return body;
	};
	const refresh = () => {
		data.data = entries();
		triggerDataUpdate(view);
	};
	return { view, config, fileManager, vault: app.vault, notes, writes, cell, refresh };
}

const paths = (body: HTMLElement) =>
	Array.from(body.querySelectorAll('.obk-card'), (card) => card.getAttribute('data-entry-path'));

test('Card order sorts finite numbers and numeric strings, preserving query order for ties and invalid values', () => {
	const entry = (path: string, value: unknown) => createMockBasesEntry(createMockTFile(path), { [rank]: value });
	const entries = [
		entry('blank', ' '),
		entry('two', 2),
		entry('two-as-text', ' 2 '),
		entry('one', 1),
		{ file: createMockTFile('list'), getValue: () => new ListValue([new NumberValue(1)]) } as unknown as BasesEntry,
		entry('infinite', Infinity),
	];
	assert.deepEqual(
		sortByCardOrder(entries, rank).map(({ file }) => file.path),
		['one', 'two', 'two-as-text', 'blank', 'list', 'infinite'],
	);
});

test('Updating card order preserves correct files byte-for-byte and handles missing frontmatter', () => {
	const unchanged = '---\r\n{ "rank": "2" }\r\n---\r\nBody\r\n';
	assert.equal(updateCardOrderContent(unchanged, 'rank', 2), unchanged);
	assert.equal(updateCardOrderContent('Body\n', 'rank', 2), '---\n{"rank":2}\n---\nBody\n');
	assert.throws(() => updateCardOrderContent('---\n["item"]\n---\nBody', 'rank', 2), /frontmatter mapping/);
});

test('Explicit order survives refresh and can be toggled without modifying saved view order', async (t) => {
	const { view, config, notes, writes, cell, refresh } = createBoard();
	t.after(() => view.onClose());
	const implicit = structuredClone(config.get('cardOrders'));
	const body = cell('High', 'Todo');
	assert.deepEqual(paths(body), ['A.md', 'B.md']);
	const [a, b] = [...body.querySelectorAll('.obk-card')];
	body.insertBefore(b, a);
	await (view as any).handleCardDrop({ item: b, from: body, to: body, oldIndex: 1, newIndex: 0 });
	assert.equal(frontmatter(notes.get('B.md')!).rank, 1);
	assert.equal(frontmatter(notes.get('A.md')!).rank, 2);
	refresh();
	assert.deepEqual(paths(cell('High', 'Todo')), ['B.md', 'A.md']);
	assert.deepEqual(config.get('cardOrders'), implicit);
	config.set('cardOrderProperty', null);
	refresh();
	assert.deepEqual(paths(cell('High', 'Todo')), ['B.md', 'A.md']);
	config.set('sort', []);
	refresh();
	assert.deepEqual(paths(cell('High', 'Todo')), ['A.md', 'B.md']);
	assert.deepEqual(writes, ['B.md', 'A.md']);
});

test('Overlapping drops finish in order even when the query still reports the old positions', async (t) => {
	const { view, fileManager, notes, cell, refresh } = createBoard();
	t.after(() => view.onClose());
	const originalWrite = fileManager.processFrontMatter;
	let releaseWrite: () => void;
	const gate = new Promise<void>((resolve) => {
		releaseWrite = resolve;
	});
	fileManager.processFrontMatter = async (...args) => {
		await gate;
		return originalWrite(...args);
	};
	const from = cell('High', 'Todo');
	const to = cell('Low', 'Done');
	const a = from.querySelector('.obk-card')!;
	const c = to.querySelector('.obk-card')!;
	to.insertBefore(a, c);
	const move = (view as any).handleCardDrop({ item: a, from, to });
	to.insertBefore(c, a);
	const reorder = (view as any).handleCardDrop({ item: c, from: to, to, oldIndex: 1, newIndex: 0 });
	releaseWrite();
	await Promise.all([move, reorder]);
	refresh();
	assert.deepEqual(frontmatter(notes.get('A.md')!), { status: 'Done', lane: 'Low', rank: 2 });
	assert.equal(frontmatter(notes.get('B.md')!).rank, 1);
	assert.equal(frontmatter(notes.get('C.md')!).rank, 1);
	assert.deepEqual(paths(cell('Low', 'Done')), ['C.md', 'A.md']);
});

test('A failed drop cannot overwrite the next reorder with a write that finishes late', async (t) => {
	const { view, vault, notes, cell } = createBoard();
	t.after(() => view.onClose());
	const process = vault.process;
	let releaseWrite: () => void;
	const gate = new Promise<void>((resolve) => {
		releaseWrite = resolve;
	});
	let delayA = true;
	let failB = true;
	vault.process = async (file, update) => {
		if (file.path === 'A.md' && delayA) {
			delayA = false;
			await gate;
		}
		if (file.path === 'B.md' && failB) {
			failB = false;
			throw new Error('Write failed');
		}
		return process(file, update);
	};
	const body = cell('High', 'Todo');
	const [a, b] = [...body.querySelectorAll('.obk-card')];
	body.insertBefore(b, a);
	const failed = assert.rejects(
		(view as any).handleCardDrop({ item: b, from: body, to: body, oldIndex: 1, newIndex: 0 }),
		/Write failed/,
	);
	body.insertBefore(a, b);
	const next = (view as any).handleCardDrop({ item: a, from: body, to: body, oldIndex: 1, newIndex: 0 });
	await setImmediate();
	releaseWrite();
	await Promise.all([failed, next]);
	assert.equal(frontmatter(notes.get('A.md')!).rank, 1);
	assert.equal(frontmatter(notes.get('B.md')!).rank, 2);
});

test('Card order rejects grouping and non-note properties before rendering a writable board', (t) => {
	const { view, config, writes, refresh } = createBoard();
	t.after(() => view.onClose());
	for (const property of [status, lane, 'file.mtime', 'formula.rank']) {
		config.set('cardOrderProperty', property);
		refresh();
		assert.equal(view.containerEl.querySelector('.obk-board'), null);
		assert.match(view.containerEl.textContent ?? '', /separate from both grouping properties/);
	}
	assert.deepEqual(writes, []);
});
