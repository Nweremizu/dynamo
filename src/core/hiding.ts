import { useCallback, useState } from "react";
import type { ModuleEntry } from "./types";

/**
 * Whether the closed island may show this module: it's busy and the user didn't
 * hide it. What waits on them (a permission, a reminder) shows either way.
 */
export function showsUp({ module, view }: ModuleEntry, hidden: string[]) {
	return view.active && (!!view.attention || !(view.muted || hidden.includes(module.id)));
}

/** The hidden modules still busy with what they were hidden for; the others show up again next time. */
export function stillHidden(hidden: string[], entries: ModuleEntry[]) {
	return hidden.filter((id) => entries.some((e) => e.module.id === id && e.view.active));
}

/** Modules the user took out of the closed island, each until its activity ends. */
export function useHiding(entries: ModuleEntry[]) {
	const [ids, setIds] = useState<string[]>([]);
	const hidden = stillHidden(ids, entries);
	if (hidden.length !== ids.length) setIds(hidden);

	const toggleHidden = useCallback(({ module, view }: ModuleEntry) => {
		if (view.onHide) return view.onHide();
		setIds((ids) => (ids.includes(module.id) ? ids.filter((id) => id !== module.id) : [...ids, module.id]));
	}, []);

	return { hidden, toggleHidden };
}
