import { motion } from "motion/react";
import { useEffect, useMemo } from "react";
import { useAppearance } from "../core/appearance";
import { useTauriEvent } from "../core/bridge";
import { cn } from "../core/cn";
import { useSyncLocale } from "../core/i18n";
import { type IslandApi, IslandContext } from "../core/island";
import { LEAVE, SLIDE } from "../core/motion";
import { setIslandControls } from "../core/plugins/host";
import { useGlass } from "../core/useGlass";
import { useHitRects } from "../core/useHitRects";
import { useIslandController } from "../core/useIslandController";
import { useIslandDrag } from "../core/useIslandDrag";
import { modules } from "../modules";
import { requestAskFocus } from "../modules/ask/store";
import { requestFindFocus } from "../modules/find/store";
import { AmbientBubbles, SecondaryBubble } from "./island/Bubbles";
import { islandContent } from "./island/content";
import { GlassProbes } from "./island/GlassProbes";
import { ambientWidth, BUBBLE, BUBBLE_GAP, geometry, swell, variantOf } from "./island/geometry";
import { launcherSize } from "./island/Launcher";
import { Rim } from "./island/Rim";
import { Surface } from "./island/Surface";
import { useIslandFileDrop } from "./island/useIslandFileDrop";
import { PluginBackgrounds } from "./plugins/PluginBackgrounds";

/** How far the resting island's shadow or glow reaches below it (px). */
const SHADOW_REACH = 40;

export function Island() {
	const ctl = useIslandController(modules);
	const { mode, primary, secondary, focused } = ctl;
	const look = useAppearance();
	const windows = look.style === "windows";
	const v = variantOf(look);
	useHitRects();
	useGlass(look.glass);
	useSyncLocale();
	useIslandFileDrop(ctl);

	const bigSize = ctl.launcher ? launcherSize(ctl.entries.length) : focused?.view.expandedSize;
	const big = mode === "expanded" || mode === "peek";
	const hidden = mode === "hidden";
	const resting = mode === "compact" || mode === "idle";
	const g = swell(geometry(v, look, mode, bigSize, primary), resting && ctl.hovered);
	const showSecondary = mode === "compact" && secondary !== undefined;
	const transition = big ? v.expandSpring : v.shellSpring;

	const drag = useIslandDrag({
		width: g.width,
		leftExtra: g.ear + (resting ? ambientWidth(ctl.entries.filter((e) => e.view.ambient).length) : 0),
		rightExtra: g.ear + (showSecondary ? BUBBLE_GAP + BUBBLE : 0),
		canReturn: !big,
		onDragChange: ctl.lockHover,
	});

	// Global shortcut: the page opens (controller) and its input takes the keyboard.
	useTauriEvent("island://ask", requestAskFocus);
	useTauriEvent("island://find", requestFindFocus);

	const api: IslandApi = useMemo(
		() => ({ mode, tab: ctl.tab, expand: ctl.expand, collapse: ctl.collapse, keepOpen: ctl.keepOpen }),
		[mode, ctl.tab, ctl.expand, ctl.collapse, ctl.keepOpen],
	);

	// What plugins may ask of the island (`island.expand` / `collapse`).
	useEffect(() => {
		setIslandControls({ expand: ctl.expand, collapse: ctl.collapse });
		return () => setIslandControls(null);
	}, [ctl.expand, ctl.collapse]);

	const content = islandContent(ctl, look, v);
	const rim = windows ? <Rim look={look} /> : null;
	const bubble = { transition: v.shellSpring, rim, onOpen: ctl.expand, onHide: ctl.toggleHidden };

	return (
		<IslandContext.Provider value={api}>
			<PluginBackgrounds />
			<div className="pointer-events-none fixed inset-0 flex items-start justify-center">
				<motion.div
					className={cn(
						"pointer-events-auto relative touch-none will-change-[width,height,transform]",
						drag.dragging && "cursor-grabbing **:cursor-grabbing",
					)}
					{...(hidden ? {} : { "data-hit": true })}
					{...ctl.domHover}
					style={{ ...drag.style, marginTop: v.top }}
					onPointerDown={drag.onPointerDown}
					onClickCapture={drag.onClickCapture}
					onUpdate={drag.onShellUpdate}
					onWheel={ctl.onWheel}
					initial={false}
					animate={{
						width: g.width,
						height: g.height,
						// Hiding only moves it: straight up past the edge of the screen, and back down.
						y: hidden || drag.hopping ? -g.height - v.top - SHADOW_REACH : 0,
					}}
					transition={{ ...transition, y: drag.hopping ? LEAVE : SLIDE }}
					onClick={() => resting && ctl.expand()}
					onContextMenu={(e) => {
						if (!resting) return;
						e.preventDefault();
						if (primary) ctl.toggleHidden(primary);
					}}
				>
					{/* Concave "ears" that blend the notch into the top edge of the screen. */}
					{!windows && (
						<>
							<motion.span
								data-glass="earLeft"
								className="pointer-events-none absolute top-0 right-full bg-[radial-gradient(circle_at_0_100%,transparent_calc(70.7%_-_0.5px),var(--island)_calc(70.7%_+_0.5px))]"
								initial={false}
								animate={{ width: g.ear, height: g.ear }}
								transition={v.shellSpring}
							>
								<GlassProbes />
							</motion.span>
							<motion.span
								data-glass="earRight"
								className="pointer-events-none absolute top-0 left-full bg-[radial-gradient(circle_at_100%_100%,transparent_calc(70.7%_-_0.5px),var(--island)_calc(70.7%_+_0.5px))]"
								initial={false}
								animate={{ width: g.ear, height: g.ear }}
								transition={v.shellSpring}
							>
								<GlassProbes />
							</motion.span>
						</>
					)}

					<Surface g={g} big={big} look={look} transition={transition} contentKey={content.key} rim={rim}>
						{content.node}
					</Surface>

					<AmbientBubbles entries={ctl.entries} visible={resting} shrunk={mode === "idle" && !windows} {...bubble} />
					<SecondaryBubble entry={showSecondary ? secondary : undefined} {...bubble} />
				</motion.div>
			</div>
		</IslandContext.Provider>
	);
}
