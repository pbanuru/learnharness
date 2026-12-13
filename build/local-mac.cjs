// Local Apple Silicon build. The upstream update feed and notary identity
// must never be used by this separate, locally signed app.
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("js-yaml");
const config = load(fs.readFileSync(path.resolve(__dirname, "../electron-builder.yml"), "utf8"));
module.exports = {
	...config,
	appId: process.env.LH_LOCAL_APP_ID || "local.learnharness.desktop",
	productName: "LearnHarness Local",
	publish: null,
	electronDist: "node_modules/electron/dist",
	electronFuses: {
		enableEmbeddedAsarIntegrityValidation: true,
		onlyLoadAppFromAsar: true,
		enableNodeOptionsEnvironmentVariable: false,
		enableNodeCliInspectArguments: false,
	},
	mac: { ...config.mac, target: "dir", identity: null, notarize: false },
};
