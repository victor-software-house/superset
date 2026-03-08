import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useSettingsSearchQuery } from "renderer/stores/settings-state";
import { getMatchingItemsForSection } from "../utils/settings-search";
import { AiProvidersSettings } from "./components/AiProvidersSettings";

export const Route = createFileRoute("/_authenticated/settings/ai-providers/")({
	component: AiProvidersSettingsPage,
});

function AiProvidersSettingsPage() {
	const searchQuery = useSettingsSearchQuery();

	const visibleItems = useMemo(() => {
		if (!searchQuery) return null;
		return getMatchingItemsForSection(searchQuery, "ai-providers").map(
			(item) => item.id,
		);
	}, [searchQuery]);

	return <AiProvidersSettings visibleItems={visibleItems} />;
}
