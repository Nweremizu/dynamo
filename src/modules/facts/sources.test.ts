import { afterEach, expect, test } from "bun:test";
import { BIBLE_FACTS } from "./bible";
import { fetchFact } from "./sources";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

test("Bible facts come from the bundled list, with no network", async () => {
	globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
	const fact = await fetchFact(["bibleFacts"]);
	expect(fact?.topic).toBe("bibleFacts");
	expect(BIBLE_FACTS).toContain(fact?.text ?? "");
});

test("an online topic gives nothing when offline, and no topic means general", async () => {
	const asked: string[] = [];
	globalThis.fetch = ((url: string) => {
		asked.push(url);
		return Promise.reject(new Error("offline"));
	}) as unknown as typeof fetch;
	expect(await fetchFact([])).toBeUndefined();
	expect(asked[0]).toContain("uselessfacts");
});

test("verses read as one line with their reference", async () => {
	globalThis.fetch = (() =>
		Promise.resolve(
			Response.json({
				random_verse: { book: "Psalms", chapter: 23, verse: 1, text: "Yahweh is my shepherd:\nI shall lack nothing." },
			}),
		)) as unknown as typeof fetch;
	const fact = await fetchFact(["bibleVerses"]);
	expect(fact?.text).toBe("“Yahweh is my shepherd: I shall lack nothing.” (Psalms 23:1)");
});
