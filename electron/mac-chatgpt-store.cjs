"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { validateState } = require("./chatgpt.cjs");

const format = "learnharness.chatgpt.keychain.v1";
const context = Buffer.from(format);
const error = () => new Error("storage");

// Only the signed main process owns this store. Electron protects a fresh
// data key with Keychain. GCM authenticates all account and token data.
function macChatGPTStore(file, safeStorage, importLegacy = false) {
	const check = async () => {
		if (!(await safeStorage.isAsyncEncryptionAvailable())) throw error();
	};
	async function seal(state) {
		await check();
		const key = crypto.randomBytes(32);
		try {
			const wrapped = await safeStorage.encryptStringAsync(key.toString("base64"));
			const iv = crypto.randomBytes(12);
			const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
			cipher.setAAD(context);
			const body = Buffer.concat([cipher.update(JSON.stringify(state), "utf8"), cipher.final()]);
			return { format, wrapped: wrapped.toString("base64"), iv: iv.toString("base64"),
				body: body.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
		} finally { key.fill(0); }
	}
	async function unseal(record) {
		if (record?.format !== format) throw error();
		await check();
		const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(record.wrapped, "base64"));
		const key = Buffer.from(result, "base64");
		try {
			const iv = Buffer.from(record.iv, "base64");
			if (iv.length !== 12) throw error();
			const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
			decipher.setAAD(context);
			decipher.setAuthTag(Buffer.from(record.tag, "base64"));
			const value = Buffer.concat([decipher.update(Buffer.from(record.body, "base64")), decipher.final()]);
			return { state: validateState(JSON.parse(value.toString("utf8"))), shouldReEncrypt };
		} finally { key.fill(0); }
	}
	async function write(state) {
		const temp = file + "." + crypto.randomUUID() + ".tmp";
		let created = false;
		try {
			const sealed = await seal(validateState(state));
			const handle = await fs.open(temp, "wx", 0o600);
			created = true;
			try {
				await handle.writeFile(JSON.stringify(sealed) + "\n");
				await handle.sync();
			} finally { await handle.close(); }
			// Prove that the actual bytes on disk decrypt before replacing anything.
			const verified = await unseal(JSON.parse(await fs.readFile(temp, "utf8")));
			if (JSON.stringify(verified.state) !== JSON.stringify(state)) throw error();
			await fs.rename(temp, file);
			created = false;
			const dir = await fs.open(path.dirname(file), "r");
			try { await dir.sync(); } finally { await dir.close(); }
		} catch { throw error(); }
		finally { if (created) await fs.unlink(temp).catch(() => {}); }
	}
	async function read() {
		let meta;
		try { meta = await fs.lstat(file); }
		catch (e) { if (e.code === "ENOENT") return null; throw error(); }
		try {
			if (!meta.isFile() || meta.nlink !== 1 || meta.uid !== process.getuid() || (meta.mode & 0o077)) throw error();
			const record = JSON.parse(await fs.readFile(file, "utf8"));
			if (importLegacy && record?.version === 1 && !Object.hasOwn(record, "format")) {
				const state = validateState(record);
				await write(state);
				return state;
			}
			const { state, shouldReEncrypt } = await unseal(record);
			if (shouldReEncrypt) await write(state);
			return state;
		} catch { throw error(); }
	}
	return { read, write };
}
module.exports = { macChatGPTStore };
