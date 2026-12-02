/**
 * Facts — at random moments a fun fact takes the collapsed island for a few
 * seconds, then it goes back to what it showed. Live activity (playing music,
 * agents at work) keeps the island, and a fact is never a side bubble (`filler`).
 * The user picks the topics; each has its own source (`sources.ts`).
 *
 * ponytail: English only (the sources are); the gaps are fixed at 2-8 minutes. Add a frequency setting if people ask for one.
 */
import { LightbulbIcon, RefreshCwIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Marquee } from "../../components/Marquee";
import { SectionLabel } from "../../components/ui/text";
import { useT } from "../../core/i18n";
import { moduleEnabled, useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { type Fact, fetchFact, type Topic, topicLabel, topicSettings } from "./sources";

const MINUTE = 60_000;
const SHOW_FOR = 25_000;
const YELLOW = "#ffd60a";

/** A random wait between `min` and `max` ms, so facts don't arrive like clockwork. */
const randomGap = (min: number, max: number) => min + Math.random() * (max - min);

function FactsPanel({ fact, onNext }: { fact?: Fact; onNext: () => void }) {
	const t = useT();
	return (
		<div className="flex h-full items-center gap-3.5 px-2.5">
			<span className="grid size-11.5 flex-none place-items-center rounded-2xl bg-[rgba(255,214,10,0.14)]">
				<LightbulbIcon size={21} color={YELLOW} />
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<SectionLabel size="sm">{t(fact ? topicLabel[fact.topic] : "facts.label")}</SectionLabel>
				<p className="line-clamp-4 text-[14px]/[1.35] font-[560]">{fact?.text ?? t("facts.empty")}</p>
			</div>
			<button
				type="button"
				aria-label={t("facts.another")}
				title={t("facts.another")}
				className="grid size-8 flex-none place-items-center rounded-full bg-white/9 text-text-dim transition-[filter] hover:brightness-125"
				onClick={(e) => {
					e.stopPropagation();
					onNext();
				}}
			>
				<RefreshCwIcon size={14} />
			</button>
		</div>
	);
}

export const factsModule: IslandModule = {
	id: "facts",
	title: "facts.title",
	settingsIcon: <LightbulbIcon size={15} />,
	enabledByDefault: false,
	settings: Object.values(topicSettings),
	useView(): ModuleView {
		const enabled = useSetting(moduleEnabled(factsModule));
		const on = {
			general: useSetting(topicSettings.general),
			history: useSetting(topicSettings.history),
			animals: useSetting(topicSettings.animals),
			bibleVerses: useSetting(topicSettings.bibleVerses),
			bibleFacts: useSetting(topicSettings.bibleFacts),
		};
		// A string, so the callback below only changes when the chosen topics do.
		const topicsKey = (Object.keys(on) as Topic[]).filter((topic) => on[topic]).join();
		const [fact, setFact] = useState<Fact>();
		const [showing, setShowing] = useState(false);

		const next = useCallback(async () => {
			const found = await fetchFact(topicsKey ? (topicsKey.split(",") as Topic[]) : []);
			if (found) setFact(found);
			return !!found;
		}, [topicsKey]);

		useEffect(() => {
			if (!enabled) return;
			let live = true;
			let hide: number | undefined;
			let wait: number | undefined;
			const show = async () => {
				if ((await next()) && live) {
					setShowing(true);
					hide = window.setTimeout(() => setShowing(false), SHOW_FOR);
				}
				if (live) wait = window.setTimeout(show, randomGap(2 * MINUTE, 8 * MINUTE));
			};
			// The first one soon after start, then every 2 to 8 minutes.
			wait = window.setTimeout(show, randomGap(10_000, 45_000));
			return () => {
				live = false;
				window.clearTimeout(wait);
				window.clearTimeout(hide);
				setShowing(false);
			};
		}, [enabled, next]);

		const active = showing && !!fact;
		return {
			active,
			// Over the resting kinds (paused music, notifications, the shelf); under anything live
			// (playing music, agents at work, reminders).
			priority: 40,
			filler: true,
			accent: YELLOW,
			icon: <LightbulbIcon size={14} color={YELLOW} />,
			compact:
				active && fact
					? {
							left: (
								<>
									<LightbulbIcon size={15} color={YELLOW} className="flex-none" />
									<Marquee text={fact.text} className="max-w-75 min-w-0 text-[13px] font-semibold" />
								</>
							),
							right: null,
							width: 360,
						}
					: undefined,
			expanded: <FactsPanel fact={fact} onNext={next} />,
			expandedSize: { width: 560, height: 140 },
		};
	},
};
