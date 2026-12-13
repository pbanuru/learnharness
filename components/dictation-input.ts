// Device IDs are scoped to the current local origin and change between
// launches. Require the physical interface, never its movable default alias.
export async function scarlettInput(devices: Pick<MediaDevices, "enumerateDevices">): Promise<MediaTrackConstraints> {
	const candidates = await devices.enumerateDevices();
	const input = candidates.find(d => d.kind === "audioinput" && d.deviceId &&
		d.deviceId !== "default" && d.deviceId !== "communications" &&
		/\bScarlett Solo\b/i.test(d.label));
	if (!input) throw new Error("Connect Scarlett Solo USB to dictate.");
	return {
		deviceId: { exact: input.deviceId },
		// The mic can be on either channel. The Web Audio node downmixes
		// both channels to mono before the PCM worklet receives them.
		channelCount: { ideal: 2 },
		echoCancellation: false, noiseSuppression: false, autoGainControl: false,
	};
}

// The USB interface takes ~570 ms after opening to deliver real samples.
// A zero-valued output on that interface starts its clock without opening
// a microphone. Never route this through the default playback device.
export function keepScarlettReady() {
	const media = navigator.mediaDevices;
	if (!media?.enumerateDevices || !document.hasFocus) return;
	let generation = 0;
	let clock: AudioContext | undefined;
	let activeId: string | undefined;
	const closeClock = () => {
		void clock?.close().catch(() => {});
		clock = undefined;
		activeId = undefined;
	};
	const release = () => { generation++; closeClock(); };
	const refresh = async () => {
		if (!document.hasFocus() || document.hidden) { release(); return; }
		const attempt = ++generation;
		try {
			const devices = await media.enumerateDevices();
			if (attempt !== generation) return;
			const output = devices.find(d => d.kind === "audiooutput" && d.deviceId &&
				d.deviceId !== "default" && d.deviceId !== "communications" && /\bScarlett Solo\b/i.test(d.label));
			if (output && activeId === output.deviceId && clock?.state === "running") return;
			closeClock();
			if (!output) return;
			const options = { sinkId: output.deviceId, latencyHint: "interactive" as const };
			clock = new AudioContext(options);
			if ((clock as AudioContext & { sinkId?: string }).sinkId !== output.deviceId) { release(); return; }
			activeId = output.deviceId;
			const silence = clock.createConstantSource();
			silence.offset.value = 0;
			silence.connect(clock.destination);
			silence.start();
			const current = clock;
			void current.resume().catch(() => { if (clock === current) release(); });
		} catch { if (attempt === generation) release(); }
	};
	window.addEventListener("focus", refresh);
	window.addEventListener("blur", release);
	document.addEventListener("visibilitychange", refresh);
	media.addEventListener("devicechange", refresh);
	void refresh();
	return () => {
		window.removeEventListener("focus", refresh);
		window.removeEventListener("blur", release);
		document.removeEventListener("visibilitychange", refresh);
		media.removeEventListener("devicechange", refresh);
		release();
	};
}
