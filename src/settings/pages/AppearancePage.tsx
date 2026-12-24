import { PencilIcon } from "lucide-react";
import { Block, Desc, Row, Section } from "../../components/ui/card";
import { Segmented } from "../../components/ui/form";
import { BORDER_PRESETS, PALETTE, swatchBackground, THICKNESSES, useAppearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { appearanceSettings, GLASS_LEVELS, ISLAND_HIDDEN_KEY, readSetting, setSetting } from "../../core/settings";
import { useGlassSupported } from "../../core/useGlass";
import { PageHeader } from "../components/Heading";
import { StylePicker } from "../components/StylePicker";
import { Toggle, ToggleRow } from "../components/Toggle";
import { PAGES } from "../nav";

/**
 * Look of the island: the style picker, the settings both styles share, then
 * the Windows Island rim and layout.
 */
export function AppearancePage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const glassSupported = useGlassSupported();
	const look = useAppearance();
	const border = readSetting(values, appearanceSettings.border);
	const custom = readSetting(values, appearanceSettings.customColors);
	const windows = look.style === "windows";

	return (
		<>
			<PageHeader
				icon={PAGES.appearance.icon}
				tone={PAGES.appearance.tone}
				title={t("appearance.title")}
				desc={t("appearance.lead")}
			/>

			<Section title={t("appearance.style.label")} className="bg-transparent p-0 pt-1 shadow-none">
				<StylePicker />
			</Section>

			{/* Both styles. */}
			<Section title={t("appearance.groups.island")}>
				{glassSupported && (
					<Row label={t("appearance.glass.label")} desc={t("appearance.glass.desc")}>
						<Segmented
							label={t("appearance.glass.label")}
							options={GLASS_LEVELS.map((level) => ({ value: level, label: t(`appearance.glass.${level}`) }))}
							value={look.glass}
							onChange={(level) => setSetting(appearanceSettings.glass, level)}
						/>
					</Row>
				)}
				<Row as="label" label={t("appearance.hide.label")} desc={t("appearance.hide.desc")}>
					<Toggle checked={values[ISLAND_HIDDEN_KEY] === true} onChange={(v) => setSetting(ISLAND_HIDDEN_KEY, v)} />
				</Row>
			</Section>

			{windows ? (
				<>
					<Section title={t("appearance.border.label")}>
						<Block className="pt-3.5">
							<Desc>{t("appearance.border.desc")}</Desc>
							<fieldset
								aria-label={t("appearance.border.label")}
								className="m-0 grid min-w-0 grid-cols-5 gap-x-1 gap-y-3 border-0 p-0"
							>
								{BORDER_PRESETS.map((p) => (
									<Preset
										key={p.id}
										fill={swatchBackground(p.colors)}
										outlined={!p.colors.length}
										name={t(p.name)}
										selected={border === p.id}
										onPick={() => setSetting(appearanceSettings.border, p.id)}
									/>
								))}
								<Preset
									fill={swatchBackground(custom)}
									name={t("appearance.preset.custom")}
									selected={border === "custom"}
									onPick={() => setSetting(appearanceSettings.border, "custom")}
									edit
								/>
							</fieldset>
							{border === "custom" && (
								<div className="grid grid-cols-2 gap-2">
									{[0, 1].map((index) => (
										<fieldset
											key={index}
											aria-label={t(index ? "appearance.custom.end" : "appearance.custom.start")}
											className="m-0 flex min-w-0 flex-col gap-1.5 rounded-lg border-0 bg-black/15 p-2.5 shadow-[inset_0_0_0_1px_var(--hairline)]"
										>
											<Desc>{t(index ? "appearance.custom.end" : "appearance.custom.start")}</Desc>
											<div className="flex flex-wrap gap-1">
												{PALETTE.map((color) => (
													<Swatch
														key={color}
														fill={color}
														title={color}
														selected={custom[index]?.toLowerCase() === color.toLowerCase()}
														onPick={() => {
															const next = [custom[0] ?? PALETTE[7], custom[1] ?? PALETTE[4]];
															next[index] = color;
															setSetting(appearanceSettings.customColors, next);
														}}
													/>
												))}
											</div>
										</fieldset>
									))}
								</div>
							)}
						</Block>
						{/* ponytail: Classic is a plain hairline, so its rim has nothing to tune. */}
						{look.rim.length > 0 && (
							<>
								<Row label={t("appearance.thickness.label")}>
									<Segmented
										label={t("appearance.thickness.label")}
										options={THICKNESSES.map((n) => ({ value: n, label: t(`appearance.thickness.${n}`) }))}
										value={look.thickness}
										onChange={(n) => setSetting(appearanceSettings.thickness, n)}
									/>
								</Row>
								<ToggleRow def={appearanceSettings.animate} value={look.animate} />
								<ToggleRow def={appearanceSettings.glow} value={look.glow} />
							</>
						)}
					</Section>

					<Section title={t("appearance.groups.windows")}>
						<ToggleRow def={appearanceSettings.idleClock} value={look.idleClock} />
						<Row label={t("appearance.tabsPosition.label")} desc={t("appearance.tabsPosition.desc")}>
							<Segmented
								label={t("appearance.tabsPosition.label")}
								options={[
									{ value: "top", label: t("appearance.tabsPosition.top") },
									{ value: "bottom", label: t("appearance.tabsPosition.bottom") },
								]}
								value={look.tabsPosition}
								onChange={(value) => setSetting(appearanceSettings.tabsPosition, value)}
							/>
						</Row>
					</Section>
				</>
			) : (
				<Section title={t("appearance.groups.windows")}>
					<Row label={t("appearance.windowsOnly")} desc={t("appearance.style.windowsDesc")}>
						<button
							type="button"
							className="rounded-md px-3 py-1.5 text-[13px] font-medium shadow-[inset_0_0_0_1px_var(--hairline)] transition-[background-color,scale] duration-150 ease-out hover:bg-white/6 active:scale-[0.97]"
							onClick={() => setSetting(appearanceSettings.style, "windows")}
						>
							{t("appearance.switchToWindows")}
						</button>
					</Row>
				</Section>
			)}
		</>
	);
}

/** A border preset: its colors in a circle, its name under it. */
function Preset({
	fill,
	name,
	selected,
	onPick,
	outlined,
	edit,
}: {
	fill: string;
	name: string;
	selected: boolean;
	onPick: () => void;
	outlined?: boolean;
	edit?: boolean;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			className="group flex min-w-0 flex-col items-center gap-1.5 rounded-lg py-1 transition-[scale] duration-150 ease-out active:scale-[0.96]"
			onClick={onPick}
		>
			<span
				className={cn(
					"grid size-10 place-items-center rounded-full shadow-[inset_0_0_0_2px_transparent] transition-[box-shadow] duration-150 ease-out group-hover:shadow-[inset_0_0_0_2px_rgb(255_255_255/0.35)]",
					selected && "shadow-[inset_0_0_0_2px_#fff] group-hover:shadow-[inset_0_0_0_2px_#fff]",
				)}
			>
				<span
					className={cn(
						"grid size-[calc(100%-8px)] place-items-center rounded-full text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)] [&_svg]:drop-shadow-[0_1px_1px_rgb(0_0_0/0.6)]",
						outlined && "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.35)]",
					)}
					style={{ background: fill }}
				>
					{edit && <PencilIcon aria-hidden size={13} strokeWidth={2.4} />}
				</span>
			</span>
			<span
				className={cn(
					"line-clamp-2 w-full text-center text-[11.5px]/[1.25] text-balance",
					selected ? "font-medium text-text" : "text-text-dim",
				)}
			>
				{name}
			</span>
		</button>
	);
}

/** One color of the custom gradient. */
function Swatch({
	fill,
	title,
	selected,
	onPick,
}: {
	fill: string;
	title: string;
	selected: boolean;
	onPick: () => void;
}) {
	return (
		<button
			type="button"
			className={cn(
				"grid size-6.5 place-items-center rounded-full shadow-[inset_0_0_0_2px_transparent] transition-[box-shadow,scale] duration-150 ease-out hover:shadow-[inset_0_0_0_2px_rgb(255_255_255/0.35)] active:scale-[0.96]",
				selected && "shadow-[inset_0_0_0_2px_#fff] hover:shadow-[inset_0_0_0_2px_#fff]",
			)}
			aria-pressed={selected}
			aria-label={title}
			title={title}
			onClick={onPick}
		>
			<span
				className="size-[calc(100%-8px)] rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]"
				style={{ background: fill }}
			/>
		</button>
	);
}
