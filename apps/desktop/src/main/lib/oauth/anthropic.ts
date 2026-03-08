import { generatePkce } from "./pkce";
import type { OAuthCredentialEntry, PkceResult } from "./types";

const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const AUTHORIZE_URL = "https://claude.ai/oauth/authorize";
const TOKEN_URL = "https://console.anthropic.com/v1/oauth/token";
const REDIRECT_URI = "https://console.anthropic.com/oauth/code/callback";
const SCOPES = "org:create_api_key user:profile user:inference";
const TOKEN_EXCHANGE_TIMEOUT_MS = 15_000;

export interface AnthropicOAuthSession {
	verifier: string;
	state: string;
	authUrl: string;
}

/**
 * Creates a new Anthropic OAuth session with PKCE verifier and state.
 */
export function createAnthropicOAuthSession(): AnthropicOAuthSession {
	const { codeVerifier, codeChallenge } = generatePkce();
	// Use a random string for state
	const state = Math.random().toString(36).substring(2, 15);

	const authParams = new URLSearchParams({
		client_id: CLIENT_ID,
		response_type: "code",
		redirect_uri: REDIRECT_URI,
		scope: SCOPES,
		code_challenge: codeChallenge,
		code_challenge_method: "S256",
		state,
	});

	return {
		verifier: codeVerifier,
		state,
		authUrl: `${AUTHORIZE_URL}?${authParams.toString()}`,
	};
}

/**
 * Exchanges an authorization code for access and refresh tokens.
 * Supports raw code or code#state format.
 */
export async function exchangeAnthropicCode(
	input: string,
	verifier: string,
): Promise<OAuthCredentialEntry> {
	let code = input.trim();

	// Support code#state format
	if (code.includes("#")) {
		const [c, s] = code.split("#", 2);
		if (c) code = c.trim();
	}

	// Support URL format
	if (code.startsWith("http")) {
		try {
			const url = new URL(code);
			const c = url.searchParams.get("code");
			if (c) code = c.trim();
		} catch {
			// Ignore URL parse error and try as raw
		}
	}

	const response = await fetch(TOKEN_URL, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		signal: AbortSignal.timeout(TOKEN_EXCHANGE_TIMEOUT_MS),
		body: JSON.stringify({
			grant_type: "authorization_code",
			client_id: CLIENT_ID,
			code,
			redirect_uri: REDIRECT_URI,
			code_verifier: verifier,
		}),
	});

	if (!response.ok) {
		const errorText = await response.text().catch(() => "");
		throw new Error(
			`Anthropic token exchange failed (${response.status}): ${errorText || "Unknown error"}`,
		);
	}

	const data = (await response.json()) as {
		access_token: string;
		refresh_token: string;
		expires_in: number;
		token_type: string;
		scope: string;
	};

	return {
		accessToken: data.access_token,
		refreshToken: data.refresh_token,
		expiresAt: Date.now() + data.expires_in * 1000 - 60_000, // 1 minute buffer
		tokenType: data.token_type,
		scope: data.scope,
	};
}

/**
 * Refreshes an expired access token using a refresh token.
 */
export async function refreshAnthropicToken(
	refreshToken: string,
): Promise<OAuthCredentialEntry> {
	const response = await fetch(TOKEN_URL, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		signal: AbortSignal.timeout(TOKEN_EXCHANGE_TIMEOUT_MS),
		body: JSON.stringify({
			grant_type: "refresh_token",
			client_id: CLIENT_ID,
			refresh_token: refreshToken,
		}),
	});

	if (!response.ok) {
		const errorText = await response.text().catch(() => "");
		throw new Error(
			`Anthropic token refresh failed (${response.status}): ${errorText || "Unknown error"}`,
		);
	}

	const data = (await response.json()) as {
		access_token: string;
		refresh_token: string;
		expires_in: number;
		token_type: string;
		scope: string;
	};

	return {
		accessToken: data.access_token,
		refreshToken: data.refresh_token,
		expiresAt: Date.now() + data.expires_in * 1000 - 60_000, // 1 minute buffer
		tokenType: data.token_type,
		scope: data.scope,
	};
}
