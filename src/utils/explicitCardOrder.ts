import type { BasesEntry, BasesPropertyId, TFile, Vault } from 'obsidian';
import { getFrontMatterInfo, NumberValue, parseYaml, StringValue, stringifyYaml } from 'obsidian';

export type CardOrderUpdate = { file: TFile; order: number };

function readCardOrder(value: unknown): number | null {
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	if (typeof value !== 'string' || value.trim() === '') return null;
	const order = Number(value);
	return Number.isFinite(order) ? order : null;
}

/** Sort one cell by numeric rank. Unranked cards come last and ties keep query order. */
export function sortByCardOrder(entries: BasesEntry[], propertyId: BasesPropertyId): BasesEntry[] {
	return entries
		.map((entry) => {
			const value = entry.getValue(propertyId);
			const order = value instanceof NumberValue || value instanceof StringValue ? readCardOrder(value.toString()) : null;
			return { entry, order };
		})
		.sort((a, b) => {
			if (a.order === b.order) return 0;
			return (a.order ?? Infinity) - (b.order ?? Infinity);
		})
		.map(({ entry }) => entry);
}

/**
 * Use current file content so a stale Bases query cannot skip a required write.
 * Return the original text when the numeric rank already matches, preserving its YAML formatting.
 */
export function updateCardOrderContent(content: string, propertyName: string, order: number): string {
	const info = getFrontMatterInfo(content);
	const frontmatter: unknown = info.exists ? (parseYaml(info.frontmatter) ?? {}) : {};
	if (!isFrontmatterRecord(frontmatter)) {
		throw new Error('Card order requires a frontmatter mapping');
	}
	if (readCardOrder(frontmatter[propertyName]) === order) return content;
	const updated = stringifyYaml({ ...frontmatter, [propertyName]: order });
	return info.exists ? content.slice(0, info.from) + updated + content.slice(info.to) : `---\n${updated}---\n${content}`;
}

export async function writeCardOrders(vault: Vault, property: string, updates: CardOrderUpdate[]): Promise<void> {
	// Wait for the whole drop before the next one can write overlapping positions.
	const writes = updates.map(({ file, order }) =>
		vault.process(file, (content) => updateCardOrderContent(content, property, order)),
	);
	const failed = (await Promise.allSettled(writes)).find((result) => result.status === 'rejected');
	if (failed) throw failed.reason;
}

function isFrontmatterRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
