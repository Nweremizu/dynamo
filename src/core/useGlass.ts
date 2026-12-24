import { useEffect, useState } from "react";
import { GLASS_TINT } from "./appearance";
import { command, isTauri, onEvent } from "./bridge";
import type { GlassLevel } from "./settings";
import { whileMoving } from "./whileMoving";

type Kind = "rect" | "earLeft" | "earRight";

interface GlassShape {
	/** The element's own (untransformed) size and radii. */
	width: number;
	height: number;
	radiusTop: number;
	radiusBottom: number;
	kind: Kind;
	/** `[a, b, c, d, e, f]` as in CSS `matrix()`: own px to window px. */
	transform: number[];
}

const round = (v: number) => Math.round(v * 1000) / 1000;

function measure(el: HTMLElement): GlassShape | undefined {
	const style = getComputedStyle(el);
	// Fractional while springs run (`offsetWidth` rounds); border-box, like the probes' 100%.
	const width = Number.parseFloat(style.width) || el.offsetWidth;
	const height = Number.parseFloat(style.height) || el.offsetHeight;
	const probes = el.querySelectorAll<HTMLElement>(":scope > [data-glass-probe]");
	if (width < 1 || height < 1 || probes.length !== 3) return undefined;
	const [o, x, y] = Array.from(probes, (p) => p.getBoundingClientRect());
	// Where the corners land: origin, then one step along each local axis.
	const a = (x.left - o.left) / width;
	const b = (x.top - o.top) / width;
	const c = (y.left - o.left) / height;
	const d = (y.top - o.top) / height;
	// Slid out of the window (hidden island): nothing to blur.
	const bottom = Math.max(o.top, x.top, y.top, x.top + y.top - o.top);
	if (bottom <= 0) return undefined;
	const kind = el.dataset.glass === "earLeft" || el.dataset.glass === "earRight" ? el.dataset.glass : "rect";
	return {
		width,
		height,
		radiusTop: Number.parseFloat(style.borderTopLeftRadius) || 0,
		radiusBottom: Number.parseFloat(style.borderBottomLeftRadius) || 0,
		kind,
		transform: [a, b, c, d, o.left, o.top].map(round),
	};
}

/** Asked once: the backend knows whether it could set the glass up (Windows 11). */
let supportCheck: Promise<boolean> | undefined;

/** Whether this system has frosted glass; `false` until known. The browser preview always does. */
export function useGlassSupported() {
	const [supported, setSupported] = useState(!isTauri);
	useEffect(() => {
		if (!isTauri) return;
		supportCheck ??= command<boolean>("glass_supported").catch(() => false);
		let live = true;
		supportCheck.then((ok) => live && setSupported(ok));
		return () => {
			live = false;
		};
	}, []);
	return supported;
}

/**
 * Frosted glass behind the island. The blur itself is a native window the
 * backend keeps cut to the island's outline: every element marked with
 * `data-glass` is part of it. Measured every frame so the blur follows the
 * springs while anything moves (see `whileMoving`); only changes are sent.
 */
export function useGlass(level: GlassLevel) {
	// Without the glass (Windows 10) the island stays solid, whatever is saved.
	const enabled = useGlassSupported() && level !== "off";

	// How much blur the backend adds on top of the system's.
	useEffect(() => {
		if (!isTauri || !enabled) return;
		const send = () => command("set_glass_level", { level });
		send();
		// The blur's radius is in physical pixels.
		return onEvent("tauri://scale-change", send);
	}, [enabled, level]);

	useEffect(() => {
		if (!enabled) return;
		const root = document.documentElement.style;
		root.setProperty("--island", GLASS_TINT[level]);
		return () => {
			root.removeProperty("--island");
		};
	}, [enabled, level]);

	useEffect(() => {
		if (!isTauri || !enabled) return;
		let last = "";
		const send = () => {
			const shapes: GlassShape[] = [];
			for (const el of document.querySelectorAll<HTMLElement>("[data-glass]")) {
				const shape = measure(el);
				if (shape) shapes.push(shape);
			}
			const key = JSON.stringify(shapes);
			if (key === last) return false;
			last = key;
			command("set_glass_shapes", { shapes });
			return true;
		};
		const stop = whileMoving("[data-glass]", send);
		// On another monitor the outline may be the same, but the blur has to go there too.
		const unlisten = onEvent("tauri://move", () => {
			last = "";
			send();
		});
		return () => {
			stop();
			unlisten();
			command("set_glass_shapes", { shapes: [] });
		};
	}, [enabled]);
}
