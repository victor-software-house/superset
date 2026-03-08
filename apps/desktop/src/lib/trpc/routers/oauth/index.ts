import { z } from "zod";
import { publicProcedure, router } from "../..";
import {
	createAnthropicOAuthSession,
	createOpenAIOAuthSession,
	exchangeAnthropicCode,
	exchangeOpenAICode,
	getValidAccessToken,
	loadCredentials,
	removeCredentials,
	saveCredentials,
} from "main/lib/oauth";
import type { OAuthProvider } from "main/lib/oauth/types";

interface OAuthSession {
	provider: OAuthProvider;
	verifier: string;
	state: string;
	createdAt: number;
	server?: any;
	receivedCode?: string;
}

const sessions = new Map<string, OAuthSession>();

// Cleanup sessions every 10 minutes
setInterval(() => {
	const now = Date.now();
	for (const [id, session] of sessions.entries()) {
		if (now - session.createdAt > 10 * 60 * 1000) {
			if (session.server) {
				session.server.close();
			}
			sessions.delete(id);
		}
	}
}, 60 * 1000);

export const createOAuthRouter = () => {
	return router({
		getProviderStatus: publicProcedure
			.input(z.object({ provider: z.enum(["anthropic", "openai"]) }))
			.query(async ({ input }) => {
				const creds = await loadCredentials(input.provider);
				if (!creds) {
					return { status: "not_connected" as const };
				}

				const isExpired = Boolean(
					creds.expiresAt && Date.now() > creds.expiresAt,
				);
				if (isExpired) {
					// Try refreshing before reporting the provider as expired.
					const refreshedToken = await getValidAccessToken(input.provider);
					if (refreshedToken) {
						const refreshedCreds = await loadCredentials(input.provider);
						return {
							status: "connected" as const,
							expiresAt: refreshedCreds?.expiresAt,
						};
					}
				}
				return {
					status: (isExpired ? "expired" : "connected") as "expired" | "connected",
					expiresAt: creds.expiresAt,
				};
			}),

		startLogin: publicProcedure
			.input(z.object({ provider: z.enum(["anthropic", "openai"]) }))
			.mutation(async ({ input }) => {
				const sessionId = Math.random().toString(36).substring(2, 15);

				if (input.provider === "anthropic") {
					const session = createAnthropicOAuthSession();
					sessions.set(sessionId, {
						provider: "anthropic",
						verifier: session.verifier,
						state: session.state,
						createdAt: Date.now(),
					});
					return { url: session.authUrl, sessionId };
				}

				const session = await createOpenAIOAuthSession((code) => {
					const s = sessions.get(sessionId);
					if (s) {
						s.receivedCode = code;
					}
				});

				sessions.set(sessionId, {
					provider: "openai",
					verifier: session.verifier,
					state: session.state,
					createdAt: Date.now(),
					server: session.server,
				});

				return { url: session.authUrl, sessionId };
			}),

		completeLogin: publicProcedure
			.input(
				z.object({
					sessionId: z.string(),
					code: z.string().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				const session = sessions.get(input.sessionId);
				if (!session) {
					throw new Error("Session not found or expired. Please try again.");
				}

				const code = input.code || session.receivedCode;
				if (!code) {
					throw new Error("Authorization code not received.");
				}

				let credentials;
				if (session.provider === "anthropic") {
					credentials = await exchangeAnthropicCode(code, session.verifier);
				} else {
					credentials = await exchangeOpenAICode(code, session.verifier);
				}

				await saveCredentials(session.provider, credentials);

				if (session.server) {
					session.server.close();
				}
				sessions.delete(input.sessionId);

				return { success: true };
			}),

		disconnect: publicProcedure
			.input(z.object({ provider: z.enum(["anthropic", "openai"]) }))
			.mutation(async ({ input }) => {
				await removeCredentials(input.provider);
				return { success: true };
			}),

		cancelLogin: publicProcedure
			.input(z.object({ sessionId: z.string() }))
			.mutation(async ({ input }) => {
				const session = sessions.get(input.sessionId);
				if (session?.server) {
					session.server.close();
				}
				sessions.delete(input.sessionId);
				return { success: true };
			}),

		getActiveApiKey: publicProcedure
			.input(z.object({ provider: z.enum(["anthropic", "openai"]) }))
			.query(async ({ input }) => {
				return await getValidAccessToken(input.provider);
			}),
	});
};
