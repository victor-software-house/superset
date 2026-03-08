import { useCallback, useEffect, useMemo, useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";

function getErrorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim()) {
		return error.message;
	}
	return fallback;
}

interface UseAnthropicOAuthParams {
	isModelSelectorOpen: boolean;
	onModelSelectorOpenChange: (open: boolean) => void;
}

interface AnthropicOAuthDialogState {
	open: boolean;
	authUrl: string | null;
	code: string;
	errorMessage: string | null;
	isPending: boolean;
	onOpenChange: (open: boolean) => void;
	onCodeChange: (value: string) => void;
	onOpenAuthUrl: () => void;
	onCopyAuthUrl: () => void;
	onSubmit: () => void;
}

interface UseAnthropicOAuthResult {
	isAnthropicOAuthAuthenticated: boolean;
	isStartingOAuth: boolean;
	startAnthropicOAuth: () => Promise<void>;
	oauthDialog: AnthropicOAuthDialogState;
}

export function useAnthropicOAuth({
	isModelSelectorOpen,
	onModelSelectorOpenChange,
}: UseAnthropicOAuthParams): UseAnthropicOAuthResult {
	const [oauthDialogOpen, setOauthDialogOpen] = useState(false);
	const [oauthUrl, setOauthUrl] = useState<string | null>(null);
	const [oauthCode, setOauthCode] = useState("");
	const [oauthError, setOauthError] = useState<string | null>(null);
	const [sessionId, setSessionId] = useState<string | null>(null);

	const { data: anthropicStatus, refetch: refetchAnthropicStatus } =
		electronTrpc.oauth.getProviderStatus.useQuery({ provider: "anthropic" });
	const startAnthropicOAuthMutation =
		electronTrpc.oauth.startLogin.useMutation();
	const completeAnthropicOAuthMutation =
		electronTrpc.oauth.completeLogin.useMutation();
	const cancelAnthropicOAuthMutation =
		electronTrpc.oauth.cancelLogin.useMutation();

	useEffect(() => {
		if (!isModelSelectorOpen) return;
		void refetchAnthropicStatus();
	}, [isModelSelectorOpen, refetchAnthropicStatus]);

	const openOAuthUrl = useCallback(async (url: string) => {
		try {
			window.open(url, "_blank");
			setOauthError(null);
		} catch (error) {
			setOauthError(getErrorMessage(error, "Failed to open browser"));
		}
	}, []);

	const startAnthropicOAuth = useCallback(async () => {
		setOauthError(null);

		try {
			const result = await startAnthropicOAuthMutation.mutateAsync({
				provider: "anthropic",
			});
			setOauthUrl(result.url);
			setOauthCode("");
			setSessionId(result.sessionId);
			setOauthDialogOpen(true);
			void openOAuthUrl(result.url);
		} catch (error) {
			setOauthDialogOpen(true);
			setOauthError(
				getErrorMessage(error, "Failed to start Anthropic OAuth flow"),
			);
		}
	}, [startAnthropicOAuthMutation, openOAuthUrl]);

	const copyOAuthUrl = useCallback(async () => {
		if (!oauthUrl) return;
		try {
			await navigator.clipboard.writeText(oauthUrl);
			setOauthError(null);
		} catch (error) {
			setOauthError(getErrorMessage(error, "Failed to copy URL"));
		}
	}, [oauthUrl]);

	const completeAnthropicOAuth = useCallback(async () => {
		const code = oauthCode.trim();
		if (!code || !sessionId) return;

		setOauthError(null);
		try {
			await completeAnthropicOAuthMutation.mutateAsync({ sessionId, code });
			setOauthDialogOpen(false);
			setOauthUrl(null);
			setOauthCode("");
			setSessionId(null);
			onModelSelectorOpenChange(true);
			await refetchAnthropicStatus();
		} catch (error) {
			setOauthError(
				getErrorMessage(error, "Failed to complete Anthropic OAuth"),
			);
		}
	}, [
		completeAnthropicOAuthMutation,
		oauthCode,
		sessionId,
		onModelSelectorOpenChange,
		refetchAnthropicStatus,
	]);

	const cancelAnthropicOAuthSession = useCallback(() => {
		if (!sessionId) return;
		void cancelAnthropicOAuthMutation
			.mutateAsync({ sessionId })
			.catch(() => {
				// Best effort cleanup for abandoned OAuth sessions.
			});
	}, [cancelAnthropicOAuthMutation, sessionId]);

	const onOAuthDialogOpenChange = useCallback(
		(nextOpen: boolean) => {
			setOauthDialogOpen(nextOpen);
			if (nextOpen) return;
			onModelSelectorOpenChange(true);
			cancelAnthropicOAuthSession();

			setOauthCode("");
			setOauthError(null);
			setOauthUrl(null);
			setSessionId(null);
		},
		[cancelAnthropicOAuthSession, onModelSelectorOpenChange],
	);
	const oauthDialog = useMemo(
		() => ({
			open: oauthDialogOpen,
			authUrl: oauthUrl,
			code: oauthCode,
			errorMessage: oauthError,
			isPending: completeAnthropicOAuthMutation.isPending,
			onOpenChange: onOAuthDialogOpenChange,
			onCodeChange: (value: string) => {
				setOauthCode(value);
			},
			onOpenAuthUrl: () => {
				if (oauthUrl) void openOAuthUrl(oauthUrl);
			},
			onCopyAuthUrl: () => {
				void copyOAuthUrl();
			},
			onSubmit: () => {
				void completeAnthropicOAuth();
			},
		}),
		[
			completeAnthropicOAuth,
			completeAnthropicOAuthMutation.isPending,
			copyOAuthUrl,
			onOAuthDialogOpenChange,
			openOAuthUrl,
			oauthCode,
			oauthDialogOpen,
			oauthError,
			oauthUrl,
		],
	);

	return {
		isAnthropicOAuthAuthenticated: anthropicStatus?.status === "connected",
		isStartingOAuth: startAnthropicOAuthMutation.isPending,
		startAnthropicOAuth,
		oauthDialog,
	};
}
