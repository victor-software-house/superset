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

interface AnthropicOAuthDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	authUrl: string | null;
	code: string;
	onCodeChange: (value: string) => void;
	onSubmit: () => void;
	isPending: boolean;
}

export function AnthropicOAuthDialog({
	open,
	onOpenChange,
	code,
	onCodeChange,
	onSubmit,
	isPending,
}: AnthropicOAuthDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-[calc(100vw-2rem)] overflow-hidden sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Connect Anthropic</DialogTitle>
					<DialogDescription>
						Authorize Superset in your browser, then copy the <b>code#state</b>{" "}
						from the URL and paste it below.
					</DialogDescription>
				</DialogHeader>

				<div className="min-w-0 space-y-4">
					<div className="min-w-0 space-y-2">
						<Label htmlFor="anthropic-oauth-code">Code#State</Label>
						<InputGroup>
							<InputGroupInput
								id="anthropic-oauth-code"
								placeholder="Paste code#state here"
								value={code}
								onChange={(event) => onCodeChange(event.target.value)}
								disabled={isPending}
								className="h-11 font-mono"
							/>
						</InputGroup>
						<p className="text-muted-foreground text-xs">
							After authorization, you will be redirected to a page that might
							fail to load. Copy the text in the address bar (e.g.,{" "}
							<code>code_here#state_here</code>).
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
					<Button
						type="button"
						onClick={onSubmit}
						disabled={isPending || !code}
					>
						{isPending ? "Connecting..." : "Connect"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
