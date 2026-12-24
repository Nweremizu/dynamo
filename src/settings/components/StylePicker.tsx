import {
	BellIcon,
	CalendarIcon,
	LayoutGridIcon,
	type LucideIcon,
	MusicIcon,
	PauseIcon,
	SettingsIcon,
	SkipBackIcon,
	SkipForwardIcon,
	TimerIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useState } from "react";
import { cornerRadius, type Geo, geometry, variantOf } from "../../components/island/geometry";
import { glowStyle, RimRing } from "../../components/island/Rim";
import { Desc } from "../../components/ui/card";
import { type Appearance, GLASS_TINT, rimBackground, useAppearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import { type MessageKey, useT } from "../../core/i18n";
import { appearanceSettings, type GlassLevel, type IslandStyle, setSetting } from "../../core/settings";
import { useGlassSupported } from "../../core/useGlass";

export const STYLES: { id: IslandStyle; name: MessageKey; desc: MessageKey }[] = [
	{ id: "dynamic", name: "appearance.style.dynamic", desc: "appearance.style.dynamicDesc" },
	{ id: "windows", name: "appearance.style.windows", desc: "appearance.style.windowsDesc" },
];

/**
 * The two styles, each on a small desktop with the island drawn as it's set up
 * right now. The chosen one is open; the other rests, and opens under the
 * pointer like the real one, so both states can be compared before choosing.
 */
export function StylePicker() {
	const t = useT();
	const saved = useAppearance();
	// Without the glass (Windows 10) the island stays solid, whatever is saved.
	const look: Appearance = { ...saved, glass: useGlassSupported() ? saved.glass : "off" };
	const [hovered, setHovered] = useState<IslandStyle | null>(null);
	return (
		<fieldset aria-label={t("appearance.style.label")} className="m-0 grid min-w-0 grid-cols-2 gap-4 border-0 p-0">
			{STYLES.map(({ id, name, desc }) => {
				const chosen = look.style === id;
				return (
					<label
						key={id}
						className="group flex cursor-pointer flex-col gap-3.5 transition-[scale] duration-150 ease-out active:scale-[0.985]"
						onPointerEnter={() => setHovered(id)}
						onPointerLeave={() => setHovered(null)}
					>
						<span
							aria-hidden
							className={cn(
								"relative block h-44 overflow-hidden rounded-xl transition-[box-shadow] duration-150 ease-out",
								chosen
									? "shadow-[0_0_0_3px_var(--settings-window),0_0_0_5px_var(--brand)]"
									: "shadow-[0_0_0_1px_var(--hairline)] group-hover:shadow-[0_0_0_3px_var(--settings-window),0_0_0_5px_rgb(255_255_255/0.2)]",
							)}
						>
							<Wallpaper />
							<MiniIsland look={{ ...look, style: id }} open={chosen || hovered === id} />
						</span>
						<span className="flex items-start gap-2.5 px-0.5">
							<input
								type="radio"
								name="island-style"
								checked={chosen}
								onChange={() => setSetting(appearanceSettings.style, id)}
								className="m-0 mt-px size-4 flex-none cursor-pointer appearance-none rounded-full border-[1.5px] border-white/35 transition-[border-width,border-color] duration-150 ease-out checked:border-5 checked:border-brand checked:bg-white"
							/>
							<span className="flex min-w-0 flex-col gap-0.5">
								<span className="text-[13.5px] font-semibold">{t(name)}</span>
								<Desc>{t(desc)}</Desc>
							</span>
						</span>
					</label>
				);
			})}
		</fieldset>
	);
}

/** Hills at dusk over a taskbar: light at the top, so the black island reads, with color for the glass to blur. */
function Wallpaper() {
	return (
		<>
			<svg className="absolute inset-x-0 top-0 h-40 w-full" viewBox="0 0 280 160" preserveAspectRatio="xMidYMax slice">
				<title>Wallpaper</title>
				<defs>
					<linearGradient id="style-sky" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0" stopColor="#aebcf5" />
						<stop offset="0.45" stopColor="#d9c9ee" />
						<stop offset="0.8" stopColor="#ffd9c2" />
					</linearGradient>
				</defs>
				<rect width="280" height="160" fill="url(#style-sky)" />
				<circle cx="206" cy="108" r="15" fill="#fff3e2" />
				<path d="M0 126C38 100 74 104 112 120s86 14 168-14v70H0z" fill="#a79bee" />
				<path d="M0 146c52-24 96-14 140-4s92 0 140-20v54H0z" fill="#7a72e6" />
				<path d="M0 162c60-16 130-10 176-4s74-2 104-10v28H0z" fill="#4a46b8" />
			</svg>
			<span className="absolute inset-x-0 bottom-0 flex h-4 items-center justify-center gap-1 bg-[#262452]">
				{["#aebcf5", "#fff3e2", "#ffd9c2", "#a79bee", "#ff9a72"].map((color) => (
					<span key={color} className="size-1.75 rounded-[2px]" style={{ background: color }} />
				))}
			</span>
		</>
	);
}

/** How much smaller than the real island. At rest it's drawn a little larger, or its clock couldn't be read. */
const SCALE = { open: 0.42, rest: 0.56 };

const BLUR: Record<GlassLevel, string | undefined> = {
	off: undefined,
	subtle: "blur(4px)",
	moderate: "blur(7px)",
	strong: "blur(10px)",
};

function shrink(g: Geo, scale: number): Geo {
	return { width: g.width * scale, height: g.height * scale, radius: g.radius * scale, ear: g.ear * scale };
}

/** The island in miniature: the real one's sizes, corners and springs, playing a song. */
function MiniIsland({ look, open }: { look: Appearance; open: boolean }) {
	const windows = look.style === "windows";
	const v = variantOf(look);
	const rest = shrink(geometry(v, look, windows ? "idle" : "compact", undefined, undefined), SCALE.rest);
	const full = shrink(geometry(v, look, "expanded", undefined, undefined), SCALE.open);
	const g = open ? full : rest;
	const background = rimBackground(look.rim);
	const fill = GLASS_TINT[look.glass];
	const spring = open ? v.expandSpring : v.shellSpring;
	return (
		<motion.span
			// Centered by layout, not a transform: that one leaves a seam between the notch and its ears.
			className="relative mx-auto block"
			style={{ top: v.top }}
			initial={false}
			animate={{ width: g.width, height: g.height }}
			transition={spring}
		>
			{!windows &&
				(["right-full", "left-full"] as const).map((side, i) => (
					<motion.span
						key={side}
						className={cn("absolute top-0", side)}
						style={{
							background: `radial-gradient(circle at ${i * 100}% 100%, transparent 70%, ${fill} 72%)`,
						}}
						initial={false}
						animate={{ width: g.ear, height: g.ear }}
						transition={spring}
					/>
				))}
			<motion.span
				className="absolute inset-0 overflow-hidden shadow-[0_10px_24px_-10px_rgb(0_0_0/0.6)] transition-[background-color,box-shadow] duration-300 ease-out"
				style={{
					backgroundColor: fill,
					backdropFilter: BLUR[look.glass],
					...(windows && glowStyle(look)),
				}}
				initial={false}
				animate={cornerRadius(g, windows)}
				transition={spring}
			>
				<Layer shown={!open} g={rest}>
					{windows ? look.idleClock && <Clock /> : <NowPlaying />}
				</Layer>
				<Layer shown={open} g={full}>
					<Player look={look} />
				</Layer>
				{windows && <RimRing background={background} width={background ? look.thickness : 1} animate={look.animate} />}
			</motion.span>
		</motion.span>
	);
}

/** What the island shows in one state, laid out at that state's size: the island uncovers it, it never squashes. */
function Layer({ shown, g, children }: { shown: boolean; g: Geo; children: ReactNode }) {
	return (
		<span
			className={cn(
				"absolute top-0 left-1/2 grid -translate-x-1/2 place-items-center text-white transition-[opacity,filter] duration-200 ease-out",
				!shown && "opacity-0 blur-[4px]",
			)}
			style={{ width: g.width, height: g.height }}
		>
			{children}
		</span>
	);
}

function Clock() {
	return <span className="text-[10.5px] font-[650] tabular-nums">9:41</span>;
}

const ART = "flex-none bg-[linear-gradient(145deg,#ffc371,#ff5f6d_55%,#7f5af0)]";

function NowPlaying() {
	return (
		<span className="flex w-full items-center justify-between px-2">
			<span className={cn("size-3.5 rounded-[4px]", ART)} />
			<Bars />
		</span>
	);
}

function Bars() {
	return (
		<span className="flex h-3 items-center gap-0.5">
			{[5, 10, 7, 11, 4].map((height, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing, never reordered
				<span key={i} className="w-0.5 rounded-full bg-[#ff9a72]" style={{ height }} />
			))}
		</span>
	);
}

const TABS: { icon: LucideIcon; color: string }[] = [
	{ icon: MusicIcon, color: "#ff9a72" },
	{ icon: BellIcon, color: "#7d9bff" },
	{ icon: CalendarIcon, color: "#ff6b62" },
	{ icon: TimerIcon, color: "#ffb340" },
];

/** The open island, its tabs where the style puts them: named on top, or round icons on either side. */
function Player({ look }: { look: Appearance }) {
	const t = useT();
	const windows = look.style === "windows";
	const bottom = windows && look.tabsPosition === "bottom";
	return (
		<span className={cn("flex size-full flex-col justify-between px-3 py-2", bottom && "flex-col-reverse pt-3")}>
			<span className={cn("flex items-center gap-1.5", bottom && "justify-center")}>
				{TABS.map(({ icon: Icon, color }, i) => (
					<span
						key={color}
						className={cn(
							"flex h-4.5 items-center gap-1 rounded-full",
							windows ? "w-4.5 justify-center" : i === 0 ? "px-1.75" : "px-1",
							i === 0 ? "bg-white/14" : windows && "opacity-60",
						)}
						style={
							windows && i === 0
								? { boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 70%, transparent)` }
								: undefined
						}
					>
						<Icon size={9} strokeWidth={2.5} color={color} />
						{!windows && i === 0 && <span className="text-[9px] font-semibold">{t("music.title")}</span>}
					</span>
				))}
				<span className={cn("flex items-center gap-1.5 text-white/45", bottom ? "ms-1" : "ms-auto")}>
					<LayoutGridIcon size={9} />
					<SettingsIcon size={9} />
				</span>
			</span>
			<span className="flex items-center gap-2.5">
				<span className={cn("size-12 rounded-[9px]", ART)} />
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="flex items-center justify-between">
						<span className="flex flex-col">
							<span className="text-[10.5px]/[1.2] font-semibold">Night Drive</span>
							<span className="text-[9px]/[1.3] text-white/55">Neon Coast</span>
						</span>
						<Bars />
					</span>
					<span className="mt-1.5 h-0.5 rounded-full bg-white/20">
						<span className="block h-full w-2/5 rounded-full bg-white" />
					</span>
					<span className="mt-1.5 flex items-center justify-center gap-3 [&_svg]:fill-current">
						<SkipBackIcon size={9} />
						<PauseIcon size={10} strokeWidth={0} />
						<SkipForwardIcon size={9} />
					</span>
				</span>
			</span>
		</span>
	);
}
