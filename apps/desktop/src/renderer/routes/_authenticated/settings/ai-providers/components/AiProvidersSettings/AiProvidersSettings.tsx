import { Button } from "@superset/ui/button";
import { Card, CardContent } from "@superset/ui/card";
import { toast } from "@superset/ui/sonner";
import { useState } from "react";
import { HiOutlineCpuChip } from "react-icons/hi2";
import { electronTrpc } from "renderer/lib/electron-trpc";
import {
	isItemVisible,
	SETTING_ITEM_ID,
	type SettingItemId,
} from "../../../utils/settings-search";
import { AnthropicOAuthDialog } from "./components/AnthropicOAuthDialog";
import { OpenAIOAuthDialog } from "./components/OpenAIOAuthDialog";

interface AiProvidersSettingsProps {
	visibleItems?: SettingItemId[] | null;
}

export function AiProvidersSettings({
	visibleItems,
}: AiProvidersSettingsProps) {
	const showAnthropic = isItemVisible(
		SETTING_ITEM_ID.AI_PROVIDERS_ANTHROPIC,
		visibleItems,
	);
	const showOpenAI = isItemVisible(
		SETTING_ITEM_ID.AI_PROVIDERS_OPENAI,
		visibleItems,
	);

	const [anthropicDialogOpen, setAnthropicDialogOpen] = useState(false);
	const [openAIDialogOpen, setOpenAIDialogOpen] = useState(false);
	const [authUrl, setAuthUrl] = useState<string | null>(null);
	const [sessionId, setSessionId] = useState<string | null>(null);
	const [code, setCode] = useState("");
	const [isPending, setIsPending] = useState(false);

	const anthropicStatus = electronTrpc.oauth.getProviderStatus.useQuery({
		provider: "anthropic",
	});
	const openAIStatus = electronTrpc.oauth.getProviderStatus.useQuery({
		provider: "openai",
	});

	const startLoginMutation = electronTrpc.oauth.startLogin.useMutation();
	const completeLoginMutation = electronTrpc.oauth.completeLogin.useMutation();
	const cancelLoginMutation = electronTrpc.oauth.cancelLogin.useMutation();
	const disconnectMutation = electronTrpc.oauth.disconnect.useMutation();

	function clearOAuthSessionState() {
		setSessionId(null);
		setAuthUrl(null);
		setCode("");
	}

	async function handleCancelLogin() {
		if (!sessionId) return;
		try {
			await cancelLoginMutation.mutateAsync({ sessionId });
		} catch {
			// Best effort cleanup for abandoned OAuth sessions.
		} finally {
			clearOAuthSessionState();
		}
	}

	async function handleConnect(provider: "anthropic" | "openai") {
		try {
			setIsPending(true);
			await handleCancelLogin();
			const result = await startLoginMutation.mutateAsync({ provider });
			setAuthUrl(result.url);
			setSessionId(result.sessionId);
			setCode("");
			if (provider === "anthropic") {
				setAnthropicDialogOpen(true);
			} else {
				setOpenAIDialogOpen(true);
			}
			// Open browser
			window.open(result.url, "_blank");
		} catch (error) {
			toast.error(`Failed to start ${provider} login`);
		} finally {
			setIsPending(false);
		}
	}

	async function handleCompleteLogin(provider: "anthropic" | "openai") {
		if (!sessionId) return;
		try {
			setIsPending(true);
			await completeLoginMutation.mutateAsync({
				sessionId,
				code: code || undefined,
			});
			toast.success(`Connected to ${provider}`);
			setAnthropicDialogOpen(false);
			setOpenAIDialogOpen(false);
			clearOAuthSessionState();
			if (provider === "anthropic") {
				anthropicStatus.refetch();
			} else {
				openAIStatus.refetch();
			}
		} catch (error) {
			toast.error(`Failed to complete ${provider} login`);
		} finally {
			setIsPending(false);
		}
	}

	async function handleDisconnect(provider: "anthropic" | "openai") {
		try {
			await disconnectMutation.mutateAsync({ provider });
			toast.success(`Disconnected ${provider}`);
			if (provider === "anthropic") {
				anthropicStatus.refetch();
			} else {
				openAIStatus.refetch();
			}
		} catch (error) {
			toast.error(`Failed to disconnect ${provider}`);
		}
	}

	return (
		<div className="p-6 max-w-4xl w-full">
			<div className="mb-8">
				<h2 className="text-xl font-semibold">AI Providers</h2>
				<p className="text-sm text-muted-foreground mt-1">
					Connect your own AI accounts to use with Superset
				</p>
			</div>

			<div className="space-y-6">
				{showAnthropic && (
					<Card>
						<CardContent className="pt-6">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-4">
									<div className="bg-orange-500/10 p-2 rounded-lg">
										<HiOutlineCpuChip className="w-6 h-6 text-orange-500" />
									</div>
									<div>
										<h3 className="text-sm font-medium">Anthropic</h3>
										<p className="text-xs text-muted-foreground mt-1">
											{anthropicStatus.data?.status === "connected"
												? "Connected to your Claude account"
												: anthropicStatus.data?.status === "expired"
													? "Connection expired"
													: "Use your Claude Pro/Max account"}
										</p>
									</div>
								</div>
								<div className="flex items-center gap-2">
									{anthropicStatus.data?.status === "connected" ? (
										<Button
											variant="outline"
											size="sm"
											onClick={() => handleDisconnect("anthropic")}
										>
											Disconnect
										</Button>
									) : (
										<Button
											size="sm"
											onClick={() => handleConnect("anthropic")}
											disabled={isPending}
										>
											{anthropicStatus.data?.status === "expired"
												? "Reconnect"
												: "Connect"}
										</Button>
									)}
								</div>
							</div>
						</CardContent>
					</Card>
				)}

				{showOpenAI && (
					<Card>
						<CardContent className="pt-6">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-4">
									<div className="bg-emerald-500/10 p-2 rounded-lg">
										<HiOutlineCpuChip className="w-6 h-6 text-emerald-500" />
									</div>
									<div>
										<h3 className="text-sm font-medium">OpenAI</h3>
										<p className="text-xs text-muted-foreground mt-1">
											{openAIStatus.data?.status === "connected"
												? "Connected to your ChatGPT account"
												: openAIStatus.data?.status === "expired"
													? "Connection expired"
													: "Use your ChatGPT Plus/Pro account"}
										</p>
									</div>
								</div>
								<div className="flex items-center gap-2">
									{openAIStatus.data?.status === "connected" ? (
										<Button
											variant="outline"
											size="sm"
											onClick={() => handleDisconnect("openai")}
										>
											Disconnect
										</Button>
									) : (
										<Button
											size="sm"
											onClick={() => handleConnect("openai")}
											disabled={isPending}
										>
											{openAIStatus.data?.status === "expired"
												? "Reconnect"
												: "Connect"}
										</Button>
									)}
								</div>
							</div>
						</CardContent>
					</Card>
				)}
			</div>

			<AnthropicOAuthDialog
				open={anthropicDialogOpen}
				onOpenChange={(open) => {
					setAnthropicDialogOpen(open);
					if (!open) {
						void handleCancelLogin();
					}
				}}
				authUrl={authUrl}
				code={code}
				onCodeChange={setCode}
				onSubmit={() => handleCompleteLogin("anthropic")}
				isPending={isPending}
			/>

			<OpenAIOAuthDialog
				open={openAIDialogOpen}
				onOpenChange={(open) => {
					setOpenAIDialogOpen(open);
					if (!open) {
						void handleCancelLogin();
					}
				}}
				authUrl={authUrl}
				code={code}
				onCodeChange={setCode}
				onSubmit={() => handleCompleteLogin("openai")}
				isPending={isPending}
			/>
		</div>
	);
}
