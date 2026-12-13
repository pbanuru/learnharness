// Sign the local bundle only. No upload, published update feed or customer distribution.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { signAsync } = require("@electron/osx-sign");
const app = path.resolve("dist/mac-arm64/LearnHarness Local.app");
const identities = execFileSync("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" });
const matches = [...identities.matchAll(/\b([0-9A-F]{40}) "Apple Development:/gi)];
if (matches.length !== 1) throw new Error("Expected a single valid Apple Development identity.");
signAsync({
	app, identity: matches[0][1], identityValidation: false, platform: "darwin", type: "development",
	preAutoEntitlements: false, preEmbedProvisioningProfile: false,
	optionsForFile: file => ({
		timestamp: "none", hardenedRuntime: true,
		...(file === app ? { entitlements: path.resolve("build/entitlements.mac.plist") } : {}),
	}),
}).then(() => {
	execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
	console.log("Signed and verified local LearnHarness.");
}).catch(e => { console.error(e.message); process.exitCode = 1; });
