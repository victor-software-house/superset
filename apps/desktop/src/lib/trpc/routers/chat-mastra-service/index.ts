import { ChatMastraService } from "@superset/chat-mastra/server/trpc";
import { env } from "main/env.main";
import { getValidAccessToken } from "main/lib/oauth";
import { loadToken } from "../auth/utils/auth-functions";

const service = new ChatMastraService({
	headers: async (): Promise<Record<string, string>> => {
		const { token } = await loadToken();
		if (token) return { Authorization: `Bearer ${token}` };
		return {};
	},
	apiUrl: env.NEXT_PUBLIC_API_URL,
	onBeforeAgentCall: async () => {
		try {
			const anthropicToken = await getValidAccessToken("anthropic");
			if (anthropicToken) {
				process.env.ANTHROPIC_API_KEY = anthropicToken;
			}
			const openAIToken = await getValidAccessToken("openai");
			if (openAIToken) {
				process.env.OPENAI_API_KEY = openAIToken;
			}
		} catch (error) {
			console.error(
				"[chat-mastra-service] Failed to inject OAuth tokens:",
				error,
			);
		}
	},
});
export const createChatMastraServiceRouter = () => service.createRouter();

export type ChatMastraServiceDesktopRouter = ReturnType<
	typeof createChatMastraServiceRouter
>;
