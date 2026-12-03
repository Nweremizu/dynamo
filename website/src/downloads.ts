import { REPO } from "./i18n";

const suffixes = new Map([
	["exe", "x64-setup.exe"],
	["msi", "x64_en-US.msi"],
	["zip", "x64-portable.zip"],
]);

export default {
	async fetch(request: Request, env: { ASSETS: { fetch(request: Request): Promise<Response> } }): Promise<Response> {
		const path = new URL(request.url).pathname;
		if (!path.startsWith("/download/")) return env.ASSETS.fetch(request);
		const format = /^\/download\/([^/]+)\/?$/.exec(path)?.[1];
		const suffix = format && suffixes.get(format);
		if (!suffix) return new Response("Download format not found.", { status: 404 });

		try {
			const response = await fetch(`${REPO}/releases/latest`, { method: "HEAD", redirect: "manual" });
			const tag = response.headers.get("Location")?.match(/\/releases\/tag\/(v\d+\.\d+\.\d+)$/)?.[1];
			if (tag) {
				const name = `Dynamo_${tag.slice(1)}_${suffix}`;
				return Response.redirect(`${REPO}/releases/download/${tag}/${name}`, 302);
			}
		} catch {
			// GitHub can temporarily be unavailable.
		}
		return new Response("The download is temporarily unavailable. Please try again shortly.", { status: 503 });
	},
};
