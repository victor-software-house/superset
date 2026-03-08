import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { InputGroup, InputGroupInput } from "@superset/ui/input-group";
import { Label } from "@superset/ui/label";

interface OpenAIOAuthDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	authUrl: string | null;
	code: string;
	onCodeChange: (value: string) => void;
	onSubmit: () => void;
	isPending: boolean;
}

export function OpenAIOAuthDialog({
	open,
	onOpenChange,
	code,
	onCodeChange,
	onSubmit,
	isPending,
}: OpenAIOAuthDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-[calc(100vw-2rem)] overflow-hidden sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Connect OpenAI</DialogTitle>
					<DialogDescription>
						Authorize Superset in your browser. Connection will complete
						automatically. If it doesn't, paste the redirected localhost
						callback URL below.
					</DialogDescription>
				</DialogHeader>

				<div className="min-w-0 space-y-4">
					<div className="min-w-0 space-y-2">
						<Label htmlFor="openai-oauth-code">Callback URL (optional)</Label>
						<InputGroup>
							<InputGroupInput
								id="openai-oauth-code"
								placeholder="Paste full http://localhost:1455/auth/callback?... URL"
								value={code}
								onChange={(event) => onCodeChange(event.target.value)}
								disabled={isPending}
								className="h-11 font-mono"
							/>
						</InputGroup>
						<p className="text-muted-foreground text-xs">
							If browser redirects to `localhost`, copy the full URL from the
							address bar and paste it here.
						</p>
					</div>
				</div>

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={isPending}
					>
						Cancel
					</Button>
					<Button type="button" onClick={onSubmit} disabled={isPending}>
						{isPending ? "Connecting..." : "Connect"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
