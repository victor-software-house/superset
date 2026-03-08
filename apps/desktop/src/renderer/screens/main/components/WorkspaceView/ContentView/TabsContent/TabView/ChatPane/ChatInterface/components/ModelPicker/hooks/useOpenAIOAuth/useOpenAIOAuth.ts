import { useCallback, useEffect, useMemo, useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";

function getErrorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim()) {
		return error.message;
	}
	return fallback;
}

interface UseOpenAIOAuthParams {
	isModelSelectorOpen: boolean;
	onModelSelectorOpenChange: (open: boolean) => void;
}

interface OpenAIOAuthDialogState {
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

interface UseOpenAIOAuthResult {
	isOpenAIOAuthAuthenticated: boolean;
	isStartingOAuth: boolean;
	startOpenAIOAuth: () => Promise<void>;
	oauthDialog: OpenAIOAuthDialogState;
}
export function useOpenAIOAuth({
	isModelSelectorOpen,
	onModelSelectorOpenChange,
}: UseOpenAIOAuthParams): UseOpenAIOAuthResult {
	const [oauthDialogOpen, setOauthDialogOpen] = useState(false);
	const [oauthUrl, setOauthUrl] = useState<string | null>(null);
	const [oauthCode, setOauthCode] = useState("");
	const [oauthError, setOauthError] = useState<string | null>(null);
	const [sessionId, setSessionId] = useState<string | null>(null);

	const { data: openAIStatus, refetch: refetchOpenAIStatus } =
		electronTrpc.oauth.getProviderStatus.useQuery({ provider: "openai" });
	const startOpenAIOAuthMutation = electronTrpc.oauth.startLogin.useMutation();
	const completeOpenAIOAuthMutation =
		electronTrpc.oauth.completeLogin.useMutation();
	const cancelOpenAIOAuthMutation = electronTrpc.oauth.cancelLogin.useMutation();

	useEffect(() => {
		if (!isModelSelectorOpen) return;
		void refetchOpenAIStatus();
	}, [isModelSelectorOpen, refetchOpenAIStatus]);

	const openOAuthUrl = useCallback(async (url: string) => {
		try {
			window.open(url, "_blank");
			setOauthError(null);
		} catch (error) {
			setOauthError(getErrorMessage(error, "Failed to open browser"));
		}
	}, []);

	const startOpenAIOAuth = useCallback(async () => {
		setOauthError(null);
		try {
			const result = await startOpenAIOAuthMutation.mutateAsync({
				provider: "openai",
			});
			setOauthUrl(result.url);
			setOauthCode("");
			setSessionId(result.sessionId);
			setOauthDialogOpen(true);
			void openOAuthUrl(result.url);
		} catch (error) {
			setOauthDialogOpen(true);
			setOauthError(
				getErrorMessage(error, "Failed to start OpenAI OAuth flow"),
			);
		}
	}, [startOpenAIOAuthMutation, openOAuthUrl]);

	const copyOAuthUrl = useCallback(async () => {
		if (!oauthUrl) return;
		try {
			await navigator.clipboard.writeText(oauthUrl);
			setOauthError(null);
		} catch (error) {
			setOauthError(getErrorMessage(error, "Failed to copy URL"));
		}
	}, [oauthUrl]);

	const completeOpenAIOAuth = useCallback(async () => {
		if (!sessionId) return;
		setOauthError(null);
		try {
			const code = oauthCode.trim();
			await completeOpenAIOAuthMutation.mutateAsync({
				sessionId,
				code: code.length > 0 ? code : undefined,
			});
			setOauthDialogOpen(false);
			setOauthUrl(null);
			setOauthCode("");
			setSessionId(null);
			onModelSelectorOpenChange(true);
			await refetchOpenAIStatus();
		} catch (error) {
			setOauthError(getErrorMessage(error, "Failed to complete OpenAI OAuth"));
		}
	}, [
		completeOpenAIOAuthMutation,
		oauthCode,
		sessionId,
		onModelSelectorOpenChange,
		refetchOpenAIStatus,
	]);

	const cancelOpenAIOAuthSession = useCallback(() => {
		if (!sessionId) return;
		void cancelOpenAIOAuthMutation
			.mutateAsync({ sessionId })
			.catch(() => {
				// Best effort cleanup for abandoned OAuth sessions.
			});
	}, [cancelOpenAIOAuthMutation, sessionId]);

	const onOAuthDialogOpenChange = useCallback(
		(nextOpen: boolean) => {
			setOauthDialogOpen(nextOpen);
			if (nextOpen) return;
			onModelSelectorOpenChange(true);
			cancelOpenAIOAuthSession();

			setOauthCode("");
			setOauthError(null);
			setOauthUrl(null);
			setSessionId(null);
		},
		[cancelOpenAIOAuthSession, onModelSelectorOpenChange],
	);
	const oauthDialog = useMemo(
		() => ({
			open: oauthDialogOpen,
			authUrl: oauthUrl,
			code: oauthCode,
			errorMessage: oauthError,
			isPending: completeOpenAIOAuthMutation.isPending,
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
				void completeOpenAIOAuth();
			},
		}),
		[
			completeOpenAIOAuth,
			completeOpenAIOAuthMutation.isPending,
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
		isOpenAIOAuthAuthenticated: openAIStatus?.status === "connected",
		isStartingOAuth: startOpenAIOAuthMutation.isPending,
		startOpenAIOAuth,
		oauthDialog,
	};
}
