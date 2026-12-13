import { execFile } from "node:child_process";
import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { GroqDictationModel } from "../core/dictation.ts";

// In the local desktop build, a private helper handles the authenticated
// upload. The app passes a WAV and receives JSON, never a provider key.
export function usesMacGroq() {
	return process.env.LH_LOCAL_MAC === "1" && process.env.LH_DESKTOP_SERVER === "1" && process.platform === "darwin";
}

function helperPath(): string | undefined {
	if (!usesMacGroq()) return;
	const file = join(homedir(), ".local", "libexec", "learnharness-groq");
	try {
		const stat = lstatSync(/* turbopackIgnore: true */ file);
		if (stat.isFile() && stat.uid === process.getuid?.() && (stat.mode & 0o777) === 0o700) return file;
	} catch {}
}

export function macGroqReady() { return !!helperPath(); }

export async function macGroqTranscribe(audio: Blob, model: GroqDictationModel, language: string | undefined, signal: AbortSignal): Promise<Response> {
	const file = helperPath();
	if (!file) throw new Error("Missing transcription helper");
	const bytes = Buffer.from(await audio.arrayBuffer());
	signal.throwIfAborted();
	return new Promise((resolve, reject) => {
		const fail = () => reject(new Error("Groq transcription helper failed"));
		const child = execFile(/* turbopackIgnore: true */ file, [model, language ?? ""], {
			env: { NODE_ENV: "production", HOME: homedir(), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
			cwd: homedir(), signal, timeout: 295_000, maxBuffer: 1024 * 1024 + 4, encoding: "utf8",
		}, (error, stdout) => {
			if (error || !/\n[1-5]\d\d$/.test(stdout)) return fail();
			const status = Number(stdout.slice(-3));
			// Provider errors must never echo credentials or input into the app.
			resolve(new Response(status === 200 ? stdout.slice(0, -4) : null, { status: status >= 200 ? status : 502 }));
		});
		child.stdin?.on("error", fail);
		child.stdin?.end(bytes);
	});
}
