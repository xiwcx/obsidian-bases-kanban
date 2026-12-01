import { browser, expect } from '@wdio/globals';
import {
	card,
	cell,
	expectInitialBoard,
	expectProperties,
	fixture,
	openBoard,
	pointerDrag,
	readNote,
} from '../helpers/board.mjs';
import { configureBase } from '../helpers/baseConfig.mjs';

async function expectOrder(selector: string, names: string[]) {
	await browser.waitUntil(
		async () =>
			JSON.stringify(await browser.$$(`${selector} .obk-card`).map((el) => el.getAttribute('data-entry-path'))) ===
			JSON.stringify(names.map((name) => `Specimens/${name}.md`)),
	);
}
async function expectRank(name: string, value: number) {
	await browser.waitUntil(async () => new RegExp(`^rank: ${value}$`, 'm').test(await readNote(name)), {
		timeoutMsg: `Expected ${name} rank ${value}`,
	});
}
for (const swimlanes of [false, true]) {
	describe(`Card order ${swimlanes ? 'with' : 'without'} swimlanes in real Obsidian`, () => {
		it('persists pointer reorders and cross-cell ranks through real YAML and restart', async () => {
			await browser.reloadObsidian({ vault: fixture, copy: true });
			await openBoard();
			await expectInitialBoard();
			// Open a fresh view after configuring it so pointer input cannot race a rebuild.
			await browser.executeObsidian(async ({ app }) => {
				await app.workspace.getLeaf(false).setViewState({ type: 'empty' });
			});
			await configureBase({
				cardOrderProperty: 'note.rank',
				swimlaneByProperty: swimlanes ? 'note.band' : null,
				sort: [{ property: 'file.name', direction: 'ASC' }],
			});
			await openBoard();
			const amber = swimlanes ? cell('Amber') : '.obk-column[data-column-value="Amber"]';
			const cobalt = swimlanes ? cell('Cobalt', 'Lower') : '.obk-column[data-column-value="Cobalt"]';
			await expectOrder(amber, ['Prism-001', 'Prism-002']);
			// Explicit rank must override the active ascending Base sort.
			await pointerDrag(card('Prism-002'), card('Prism-001'), 0.1);
			await expectRank('Prism-002', 1);
			await expectRank('Prism-001', 2);
			await expectOrder(amber, ['Prism-002', 'Prism-001']);
			await pointerDrag(card('Prism-002'), `${cobalt} .obk-column-body`, 0.9);
			await expectProperties('Prism-002', 'Cobalt', swimlanes ? 'Lower' : 'Upper');
			// Both affected cells are renumbered starting at one.
			await expectRank('Prism-001', 1);
			await expectRank('Prism-003', 1);
			await expectRank('Prism-002', 2);
			await expectOrder(cobalt, ['Prism-003', 'Prism-002']);
			for (const number of ['001', '002', '003']) {
				expect(await readNote(`Prism-${number}`)).toContain(
					`Synthetic polygon specimen ${number}. This file is invented test data.`,
				);
			}
			await browser.reloadObsidian();
			await openBoard();
			await expectOrder(amber, ['Prism-001']);
			await expectOrder(cobalt, ['Prism-003', 'Prism-002']);
		});
	});
}
