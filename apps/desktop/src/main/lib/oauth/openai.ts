import { createServer } from "node:http";
import { generatePkce } from "./pkce";
import type { OAuthCredentialEntry } from "./types";

const CLIENT_ID = "codex-desktop-app"; // Assuming this is the client ID for OpenAI Codex
const AUTHORIZE_URL = "https://auth.openai.com/oauth/authorize";
const TOKEN_URL = "https://auth.openai.com/oauth/token";
const REDIRECT_URI = "http://localhost:1455/auth/callback";
const SCOPES = "openid profile email offline_access";
const TOKEN_EXCHANGE_TIMEOUT_MS = 15_000;

export interface OpenAIOAuthSession {
	verifier: string;
	state: string;
	authUrl: string;
	server: any; // The local server instance
}

/**
 * Creates a new OpenAI OAuth session with PKCE verifier and state.
 * Starts a local HTTP server to listen for the callback.
 */
export async function createOpenAIOAuthSession(
	onCallback: (code: string, state: string) => void,
): Promise<OpenAIOAuthSession> {
	const { codeVerifier, codeChallenge } = generatePkce();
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

	// Start local server to listen for callback
	const server = createServer((req, res) => {
		const url = new URL(req.url || "", `http://${req.headers.host}`);
		if (url.pathname === "/auth/callback") {
			const code = url.searchParams.get("code");
			const callbackState = url.searchParams.get("state");

			if (code && callbackState) {
				onCallback(code, callbackState);
				res.writeHead(200, { "Content-Type": "text/html" });
				res.end("<h1>Success!</h1><p>You can close this window now.</p>");
			} else {
				res.writeHead(400, { "Content-Type": "text/html" });
				res.end("<h1>Error</h1><p>Missing code or state.</p>");
			}
		} else {
			res.writeHead(404);
			res.end();
		}
	});

	await new Promise<void>((resolve, reject) => {
		server.listen(1455, () => {
			console.log("OAuth callback server listening on port 1455");
			resolve();
		});
		server.on("error", reject);
	});

	return {
		verifier: codeVerifier,
		state,
		authUrl: `${AUTHORIZE_URL}?${authParams.toString()}`,
		server,
	};
}

/**
 * Exchanges an authorization code for access and refresh tokens.
 */
export async function exchangeOpenAICode(
	input: string,
	verifier: string,
): Promise<OAuthCredentialEntry> {
	let code = input.trim();

	// Support URL format (common for OpenAI callback)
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
			`OpenAI token exchange failed (${response.status}): ${errorText || "Unknown error"}`,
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
export async function refreshOpenAIToken(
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
			`OpenAI token refresh failed (${response.status}): ${errorText || "Unknown error"}`,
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
