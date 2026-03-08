import {
	createCipheriv,
	createDecipheriv,
	createHash,
	randomBytes,
} from "node:crypto";
import { eq } from "drizzle-orm";
import { settings } from "@superset/local-db/schema";
import { getMachineId } from "../device-info";
import { localDb } from "../local-db";
import { refreshAnthropicToken } from "./anthropic";
import { refreshOpenAIToken } from "./openai";
import type {
	OAuthCredentialEntry,
	OAuthCredentials,
	OAuthProvider,
} from "./types";

const ENCRYPTION_ALGORITHM = "aes-256-cbc";
const ENCRYPTION_KEY = createHash("sha256")
	.update(getMachineId() + "superset-oauth-v1")
	.digest();

/**
 * Encrypts a string using AES-256-CBC.
 */
function encrypt(text: string): string {
	const iv = randomBytes(16);
	const cipher = createCipheriv(ENCRYPTION_ALGORITHM, ENCRYPTION_KEY, iv);
	let encrypted = cipher.update(text, "utf8", "hex");
	encrypted += cipher.final("hex");
	return `${iv.toString("hex")}:${encrypted}`;
}

/**
 * Decrypts a string using AES-256-CBC.
 */
function decrypt(text: string): string {
	const [ivHex, encryptedText] = text.split(":");
	if (!ivHex || !encryptedText)
		throw new Error("Invalid encrypted text format");
	const iv = Buffer.from(ivHex, "hex");
	const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, ENCRYPTION_KEY, iv);
	let decrypted = decipher.update(encryptedText, "hex", "utf8");
	decrypted += decipher.final("utf8");
	return decrypted;
}

/**
 * Saves OAuth credentials for a provider to the local database, encrypting sensitive fields.
 */
export async function saveCredentials(
	provider: OAuthProvider,
	entry: OAuthCredentialEntry,
): Promise<void> {
	const currentSettings = await localDb.select().from(settings).limit(1);
	const oauthCredentials =
		(currentSettings[0]?.oauthCredentials as OAuthCredentials) || {};

	// Encrypt sensitive parts
	const encryptedEntry: OAuthCredentialEntry = {
		...entry,
		accessToken: encrypt(entry.accessToken),
		refreshToken: entry.refreshToken ? encrypt(entry.refreshToken) : undefined,
	};

	oauthCredentials[provider] = encryptedEntry;

	await localDb
		.update(settings)
		.set({ oauthCredentials })
		.where(eq(settings.id, 1));
}

/**
 * Loads and decrypts OAuth credentials for a provider from the local database.
 */
export async function loadCredentials(
	provider: OAuthProvider,
): Promise<OAuthCredentialEntry | null> {
	const currentSettings = await localDb.select().from(settings).limit(1);
	const oauthCredentials =
		(currentSettings[0]?.oauthCredentials as OAuthCredentials) || {};
	const entry = oauthCredentials[provider];

	if (!entry) return null;

	try {
		return {
			...entry,
			accessToken: decrypt(entry.accessToken),
			refreshToken: entry.refreshToken
				? decrypt(entry.refreshToken)
				: undefined,
		};
	} catch (error) {
		console.error(
			`[oauth] Failed to decrypt credentials for ${provider}:`,
			error,
		);
		return null;
	}
}

/**
 * Removes stored credentials for a provider.
 */
export async function removeCredentials(
	provider: OAuthProvider,
): Promise<void> {
	const currentSettings = await localDb.select().from(settings).limit(1);
	const oauthCredentials =
		(currentSettings[0]?.oauthCredentials as OAuthCredentials) || {};

	if (oauthCredentials[provider]) {
		delete oauthCredentials[provider];
		await localDb
			.update(settings)
			.set({ oauthCredentials })
			.where(eq(settings.id, 1));
	}
}

/**
 * Loads the access token for a provider, automatically refreshing it if it's expired.
 */
export async function getValidAccessToken(
	provider: OAuthProvider,
): Promise<string | null> {
	const creds = await loadCredentials(provider);
	if (!creds) return null;

	const now = Date.now();
	if (creds.expiresAt && now > creds.expiresAt) {
		if (!creds.refreshToken) return null;

		try {
			const newCreds =
				provider === "anthropic"
					? await refreshAnthropicToken(creds.refreshToken)
					: await refreshOpenAIToken(creds.refreshToken);

			await saveCredentials(provider, newCreds);
			return newCreds.accessToken;
		} catch (error) {
			console.error(`[oauth] Failed to refresh token for ${provider}:`, error);
			return null;
		}
	}

	return creds.accessToken;
}
