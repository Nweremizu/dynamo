import { describe, expect, test } from "bun:test";
import type { Appearance } from "../../core/appearance";
import type { ModuleEntry } from "../../core/types";
import { geometry, MAX_HEIGHT, swell, variantOf } from "./geometry";

const look = { style: "dynamic" } as Appearance;
const v = variantOf(look);

describe("geometry", () => {
	test("expanded island keeps the module's size plus the tab bar", () => {
		expect(geometry(v, look, "expanded", { width: 620, height: 300 }, undefined).height).toBe(300 + v.tabBar);
	});

	test("a module taller than the window is clamped so its corners stay visible", () => {
		// AI Agents with several agents, the usage chart and four sessions asks for 464 + tab bar.
		const g = geometry(v, look, "expanded", { width: 620, height: 900 }, undefined);
		expect(g.height).toBe(MAX_HEIGHT);
	});

	test("the island swells under the pointer and goes back", () => {
		const idle = geometry(v, look, "idle", undefined, undefined);
		expect(swell(idle, true).width).toBeGreaterThan(idle.width);
		expect(swell(idle, false)).toEqual(idle);
	});

	test("hiding keeps the shape it rests in, so the island only moves", () => {
		const busy = { view: { compact: { width: 340 } } } as ModuleEntry;
		for (const primary of [busy, undefined]) {
			const rest = geometry(v, look, primary ? "compact" : "idle", undefined, primary);
			expect(geometry(v, look, "hidden", undefined, primary)).toEqual(rest);
		}
	});

	test("peek has no tab bar and is clamped too", () => {
		expect(geometry(v, look, "peek", { width: 560, height: 200 }, undefined).height).toBe(200);
		expect(geometry(v, look, "peek", { width: 560, height: 900 }, undefined).height).toBe(MAX_HEIGHT);
	});
});
