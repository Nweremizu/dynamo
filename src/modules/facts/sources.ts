import type { MessageKey } from "../../core/i18n";
import type { SettingDef } from "../../core/settings";
import { BIBLE_FACTS } from "./bible";

export type Topic = "general" | "history" | "animals" | "bibleVerses" | "bibleFacts";

export interface Fact {
	text: string;
	topic: Topic;
}

/** One switch per topic on the module's settings page. */
export const topicSettings = {
	general: { key: "facts.topic.general", label: "facts.topic.general", default: true },
	history: { key: "facts.topic.history", label: "facts.topic.history", default: false },
	animals: { key: "facts.topic.animals", label: "facts.topic.animals", default: false },
	bibleVerses: {
		key: "facts.topic.bibleVerses",
		label: "facts.topic.bibleVerses",
		description: "facts.topic.bibleVersesDesc",
		default: false,
	},
	bibleFacts: { key: "facts.topic.bibleFacts", label: "facts.topic.bibleFacts", default: false },
} satisfies Record<Topic, SettingDef>;

/** What the panel calls each kind of fact. */
export const topicLabel: Record<Topic, MessageKey> = {
	general: "facts.label",
	history: "facts.onThisDay",
	animals: "facts.label",
	bibleVerses: "facts.verse",
	bibleFacts: "facts.bible",
};

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

async function json(url: string): Promise<unknown> {
	const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
	if (!res.ok) throw new Error(`${res.status}`);
	return res.json();
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** Each topic's source. Every one but the bundled Bible facts needs the internet. */
const SOURCES: Record<Topic, () => Promise<string | undefined>> = {
	// uselessfacts.jsph.pl: random trivia (English and German only).
	general: async () => {
		const { text } = (await json("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en")) as {
			text?: string;
		};
		return text;
	},
	// Wikipedia's "On this day", for today's date.
	history: async () => {
		const now = new Date();
		const mm = String(now.getMonth() + 1).padStart(2, "0");
		const dd = String(now.getDate()).padStart(2, "0");
		const { selected } = (await json(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/${mm}/${dd}`)) as {
			selected?: { text: string; year: number }[];
		};
		const event = selected?.length ? pick(selected) : undefined;
		return event && `${event.year}: ${event.text}`;
	},
	// Cats or dogs, at random.
	animals: async () => {
		if (Math.random() < 0.5) {
			const { fact } = (await json("https://catfact.ninja/fact")) as { fact?: string };
			return fact;
		}
		const { data } = (await json("https://dogapi.dog/api/v2/facts?limit=1")) as {
			data?: { attributes: { body: string } }[];
		};
		return data?.[0]?.attributes.body;
	},
	// bible-api.com: a random verse from the World English Bible (public domain).
	bibleVerses: async () => {
		const { random_verse: v } = (await json("https://bible-api.com/data/web/random")) as {
			random_verse?: { book: string; chapter: number; verse: number; text: string };
		};
		return v && `“${oneLine(v.text)}” (${v.book} ${v.chapter}:${v.verse})`;
	},
	bibleFacts: async () => pick(BIBLE_FACTS),
};

/** A fact from one of the chosen topics (general when none is chosen); `undefined` offline. */
export async function fetchFact(topics: Topic[]): Promise<Fact | undefined> {
	const topic = pick(topics.length ? topics : (["general"] as Topic[]));
	try {
		const text = await SOURCES[topic]();
		return text?.trim() ? { text: oneLine(text), topic } : undefined;
	} catch {
		// Offline or the site is down: no fact this time.
		return undefined;
	}
}
