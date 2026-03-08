import type {
	OAuthCredentialEntry,
	OAuthCredentials,
} from "@superset/local-db/schema/zod";

export type OAuthProvider = "anthropic" | "openai";

export type { OAuthCredentialEntry, OAuthCredentials };

export interface PkceResult {
	codeVerifier: string;
	codeChallenge: string;
}
