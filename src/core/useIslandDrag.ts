import { animate, useMotionValue, useSpring, useTransform, useVelocity } from "motion/react";
import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { command, isTauri, useTauriEvent } from "./bridge";
import { GLIDE, LEAVE, rubberBand, spring } from "./motion";
import { ISLAND_OFFSET_KEY, positionSettings, readSetting, setSetting, useSettings } from "./settings";

/** Pixels the pointer must travel before a press becomes a drag (not a click). */
const DRAG_THRESHOLD = 5;
/** Gap kept between the island (plus its bubbles) and the screen edges. */
const EDGE_MARGIN = 12;
/** Releases this close to the middle snap back to it. */
const CENTER_SNAP = 28;
/** Seconds of release velocity added to where the island lands. */
const FLING = 0.1;
/** How far past the edge of the monitor the pointer gets before the island follows it to the next one. */
const HOP_DEPTH = 40;
/** For the island's new place to be drawn, and the leap there to no longer count as speed. */
const LANDING_MS = 50;

/** `moving` between two monitors: still past the edge where it was pulled to, but not deformed. */
const RIGID = 1e-6;

/** Where the island's window ended up (`follow_pointer` in `display.rs`), in CSS px. */
interface Landing {
	/** The pointer, from the window's left edge. */
	x: number;
	width: number;
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** The pointer is well off this monitor. The island's window spans the monitor's top, but not its height. */
const offMonitor = (e: globalThis.PointerEvent) =>
	isTauri &&
	(e.clientX < -HOP_DEPTH ||
		e.clientX > window.innerWidth + HOP_DEPTH ||
		e.clientY < -HOP_DEPTH ||
		e.clientY > window.screen.height + HOP_DEPTH);

/** Settle of the stretch: follows the speed, barely overshoots. */
const wobble = spring(0.25, 0.8);

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rubber = (v: number, min: number, max: number) =>
	v > max ? max + rubberBand(v - max) : v < min ? min + rubberBand(v - min) : v;

interface Options {
	/** Target shell width (the live, animated width is tracked via `onShellUpdate`). */
	width: number;
	/** Space taken beyond the shell on each side (ears, bubbles). */
	leftExtra: number;
	rightExtra: number;
	/** False while the island is open: it only drifts back to the center once collapsed. */
	canReturn: boolean;
	onDragChange?: (dragging: boolean) => void;
}

/**
 * Horizontal dragging of the island along the top edge of the screen, glued to
 * the pointer and slightly stretched by its speed; let go, it glides on at the
 * speed it was thrown. Taken past the edge of the monitor, it slides out of
 * sight (`hopping`), changes monitor and slides back in under the pointer.
 * Returns motion values for the shell's `style` plus the pointer handlers.
 *
 * `x` is the offset from the center the user chose; what's rendered is that
 * offset clamped to the screen for the island's current (animated) width, so
 * expanding next to an edge grows inward instead of off-screen.
 */
export function useIslandDrag({ width, leftExtra, rightExtra, canReturn, onDragChange }: Options) {
	const settings = useSettings();
	const returnToCenter = readSetting(settings, positionSettings.returnToCenter);
	const returnDelay = readSetting(settings, positionSettings.returnDelay);
	const stored = Number(settings[ISLAND_OFFSET_KEY]) || 0;

	/** Where the island is heading; `x` is where it is. */
	const target = useRef(0);
	const x = useMotionValue(0);
	const liveWidth = useMotionValue(width);
	const stageWidth = useMotionValue(typeof window === "undefined" ? 0 : window.innerWidth);
	const left = useMotionValue(leftExtra);
	const right = useMotionValue(rightExtra);
	left.set(leftExtra);
	right.set(rightExtra);
	// 1 while dragging / gliding (deforms and allows rubber-banding), 0 at rest.
	const moving = useMotionValue(0);

	useEffect(() => {
		const onResize = () => stageWidth.set(window.innerWidth);
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [stageWidth]);

	const limits = useCallback(
		(w: number) => {
			const half = stageWidth.get() / 2 - w / 2 - EDGE_MARGIN;
			return { min: Math.min(0, -(half - left.get())), max: Math.max(0, half - right.get()) };
		},
		[stageWidth, left, right],
	);

	const offset = useTransform(() => {
		const { min, max } = limits(liveWidth.get());
		return moving.get() ? rubber(x.get(), min, max) : clamp(x.get(), min, max);
	});

	// --- squash & stretch ------------------------------------------------------
	const velocity = useVelocity(offset);
	const stretch = useSpring(
		useTransform(() => moving.get() * Math.min(Math.abs(velocity.get()) / 16000, 0.06)),
		wobble,
	);
	// Hanging from the top edge, the bottom trails behind the movement.
	const skewX = useSpring(
		useTransform(() => moving.get() * clamp(-velocity.get() / 900, -2.5, 2.5)),
		wobble,
	);
	const scaleX = useTransform(stretch, (s) => 1 + s);
	const scaleY = useTransform(stretch, (s) => 1 - s * 0.5);

	const dragging = useRef(false);
	const [parked, setParked] = useState(false);

	/** Spring to an offset from wherever it is now, at the given speed (px/s). */
	const springTo = useCallback(
		(to: number, speed?: number) => {
			target.current = to;
			moving.set(1);
			setParked(to !== 0);
			animate(x, to, {
				...GLIDE,
				...(speed === undefined ? {} : { velocity: speed }),
				onComplete: () => {
					if (!dragging.current) moving.set(0);
				},
			});
		},
		[moving, x],
	);

	/** Glide to an offset (animated, deforming). */
	const glideTo = useCallback(
		(to: number) => {
			// Start from what's on screen, which may be clamped narrower than `x`.
			if (!moving.get()) x.jump(offset.get());
			springTo(to);
		},
		[moving, x, offset, springTo],
	);

	const recenter = useCallback(() => {
		glideTo(0);
		setSetting(ISLAND_OFFSET_KEY, 0);
	}, [glideTo]);
	useTauriEvent("island://recenter", recenter);

	// Return to the middle after a while (only once collapsed).
	const [isDragging, setIsDragging] = useState(false);
	const [hopping, setHopping] = useState(false);
	useEffect(() => {
		if (!returnToCenter || !parked || isDragging || !canReturn) return;
		const id = window.setTimeout(recenter, Math.max(0, returnDelay) * 1000);
		return () => window.clearTimeout(id);
	}, [returnToCenter, returnDelay, parked, isDragging, canReturn, recenter]);

	// Staying put: restore the saved spot (on launch, or changed by another window).
	useEffect(() => {
		if (returnToCenter || dragging.current || Math.abs(stored - target.current) < 0.5) return;
		glideTo(stored);
	}, [stored, returnToCenter, glideTo]);

	// --- pointer -----------------------------------------------------------------
	const suppressClick = useRef(false);
	const onDragChangeRef = useRef(onDragChange);
	onDragChangeRef.current = onDragChange;

	const onPointerDown = useCallback(
		(e: PointerEvent<HTMLElement>) => {
			if (e.button !== 0) return;
			if ((e.target as Element).closest("input, textarea, select, [data-no-drag]")) return;

			const el = e.currentTarget;
			const pointerId = e.pointerId;
			const startX = e.clientX;
			/** What added to the pointer's position gives `x`. */
			let origin = 0;
			let active = false;
			let lastX = startX;
			let lastT = performance.now();
			let speed = 0;
			let changing = false;
			/** Let go on the way to another monitor: it gets there first. */
			let released = false;
			/** The pointer seemed off the monitor, but there was no other one under it. */
			let nowhere = false;

			const move = (ev: globalThis.PointerEvent) => {
				if (ev.pointerId !== pointerId) return;
				// The release never came (the window lost the mouse while it was down,
				// e.g. a click that activated it): moving with the button up is no drag.
				if ((ev.buttons & 1) === 0) {
					end(ev);
					return;
				}
				const off = offMonitor(ev);
				if (!active) {
					if (Math.abs(ev.clientX - startX) < DRAG_THRESHOLD && !off) return;
					active = true;
					dragging.current = true;
					if (!moving.get()) x.jump(offset.get());
					// Caught mid-glide: it stops right under the pointer.
					x.stop();
					moving.set(1);
					origin = x.get() - ev.clientX;
					try {
						el.setPointerCapture(pointerId);
					} catch {
						/* pointer already gone */
					}
					setIsDragging(true);
					onDragChangeRef.current?.(true);
					command("set_dragging", { dragging: true });
				}
				const now = performance.now();
				const dt = Math.max(1, now - lastT);
				speed = speed * 0.6 + ((ev.clientX - lastX) / dt) * 1000 * 0.4;
				lastX = ev.clientX;
				lastT = now;
				if (changing) return;
				x.set(origin + lastX);
				if (!off) nowhere = false;
				else if (!nowhere) changeMonitor();
			};

			const changeMonitor = async () => {
				changing = true;
				setHopping(true);
				moving.set(RIGID);
				await sleep(LEAVE.duration * 1000);
				const before = window.innerWidth;
				const landing = await command<Landing | null>("follow_pointer").catch(() => null);
				nowhere = !landing;
				if (landing) {
					lastX = landing.x;
					// The page gets its new size a little later, when the monitors differ.
					for (let i = 0; i < 20 && Math.abs(window.innerWidth - landing.width) > 1; i++) await sleep(16);
					stageWidth.set(window.innerWidth);
					// Same grip on the island, now measured from another middle.
					origin += (before - window.innerWidth) / 2;
				}
				x.jump(origin + lastX);
				await sleep(LANDING_MS);
				x.set(origin + lastX);
				speed = 0;
				moving.set(1);
				setHopping(false);
				changing = false;
				if (released) drop();
			};

			const end = (ev: globalThis.PointerEvent) => {
				if (ev.pointerId !== pointerId) return;
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", end);
				window.removeEventListener("pointercancel", end);
				if (!active) return;
				// The click that follows pointerup must not expand / press buttons.
				suppressClick.current = true;
				window.setTimeout(() => (suppressClick.current = false), 0);
				if (changing) released = true;
				else drop();
			};

			const drop = () => {
				dragging.current = false;
				setIsDragging(false);
				onDragChangeRef.current?.(false);
				command("set_dragging", { dragging: false });
				try {
					el.releasePointerCapture(pointerId);
				} catch {
					/* already released */
				}
				// A pause before letting go cancels the fling.
				if (performance.now() - lastT > 80) speed = 0;

				const { min, max } = limits(liveWidth.get());
				let to = clamp(origin + lastX + speed * FLING, min, max);
				if (Math.abs(to) < CENTER_SNAP) to = 0;
				springTo(to, speed);
				setSetting(ISLAND_OFFSET_KEY, Math.round(to));
			};

			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", end);
			window.addEventListener("pointercancel", end);
		},
		[limits, liveWidth, moving, offset, springTo, stageWidth, x],
	);

	const onClickCapture = useCallback((e: MouseEvent) => {
		if (!suppressClick.current) return;
		suppressClick.current = false;
		e.stopPropagation();
		e.preventDefault();
	}, []);

	/** Pass to the shell's `onUpdate` so clamping follows the animated width. */
	const onShellUpdate = useCallback(
		(latest: Record<string, unknown>) => {
			if (typeof latest.width === "number") liveWidth.set(latest.width);
		},
		[liveWidth],
	);

	return {
		style: { x: offset, scaleX, scaleY, skewX, transformOrigin: "50% 0" },
		dragging: isDragging,
		hopping,
		onPointerDown,
		onClickCapture,
		onShellUpdate,
	};
}
