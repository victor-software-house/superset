import { createHash, randomBytes } from "node:crypto";
import type { PkceResult } from "./types";

/**
 * Generates a PKCE code verifier and code challenge.
 * The code verifier is a high-entropy cryptographic random string.
 * The code challenge is the SHA-256 hash of the code verifier, Base64URL encoded.
 */
export function generatePkce(): PkceResult {
	// A code verifier is a high-entropy cryptographic random string with a minimum length of 43 characters
	// and a maximum length of 128 characters.
	// 32 bytes gives us 43 characters when base64url encoded.
	const verifierBytes = randomBytes(32);
	const codeVerifier = base64UrlEncode(verifierBytes);

	// The code challenge is the SHA-256 hash of the code verifier, Base64URL encoded.
	const codeChallenge = base64UrlEncode(
		createHash("sha256").update(codeVerifier).digest(),
	);

	return {
		codeVerifier,
		codeChallenge,
	};
}

/**
 * Encodes a buffer as a Base64URL string (RFC 4648 Section 5).
 */
function base64UrlEncode(buffer: Buffer): string {
	return buffer
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=/g, "");
}
