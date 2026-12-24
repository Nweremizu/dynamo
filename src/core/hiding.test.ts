import { describe, expect, test } from "bun:test";
import { showsUp, stillHidden } from "./hiding";
import type { ModuleEntry, ModuleView } from "./types";

const entry = (id: string, view: Partial<ModuleView>) => ({ module: { id }, view }) as ModuleEntry;

describe("hiding a module from the closed island", () => {
	test("a hidden one stays out, unless it waits on the user", () => {
		expect(showsUp(entry("music", { active: true }), [])).toBe(true);
		expect(showsUp(entry("music", { active: true }), ["music"])).toBe(false);
		expect(showsUp(entry("activities", { active: true, muted: true }), [])).toBe(false);
		expect(showsUp(entry("ai-agents", { active: true, attention: true }), ["ai-agents"])).toBe(true);
		expect(showsUp(entry("music", { active: false }), [])).toBe(false);
	});

	test("lasts until its activity ends", () => {
		const hidden = ["music", "ai-agents"];
		const entries = [entry("music", { active: true }), entry("ai-agents", { active: false })];
		expect(stillHidden(hidden, entries)).toEqual(["music"]);
		expect(stillHidden(["gone"], entries)).toEqual([]);
	});
});
