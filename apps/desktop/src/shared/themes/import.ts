import { z } from "zod";
import { builtInThemes, darkTheme, lightTheme } from "./built-in";
import { getDefaultTerminalColors, type Theme } from "./types";

const uiColorsSchema = z
	.object({
		background: z.string().optional(),
		foreground: z.string().optional(),
		card: z.string().optional(),
		cardForeground: z.string().optional(),
		popover: z.string().optional(),
		popoverForeground: z.string().optional(),
		primary: z.string().optional(),
		primaryForeground: z.string().optional(),
		secondary: z.string().optional(),
		secondaryForeground: z.string().optional(),
		muted: z.string().optional(),
		mutedForeground: z.string().optional(),
		accent: z.string().optional(),
		accentForeground: z.string().optional(),
		tertiary: z.string().optional(),
		tertiaryActive: z.string().optional(),
		destructive: z.string().optional(),
		destructiveForeground: z.string().optional(),
		border: z.string().optional(),
		input: z.string().optional(),
		ring: z.string().optional(),
		sidebar: z.string().optional(),
		sidebarForeground: z.string().optional(),
		sidebarPrimary: z.string().optional(),
		sidebarPrimaryForeground: z.string().optional(),
		sidebarAccent: z.string().optional(),
		sidebarAccentForeground: z.string().optional(),
		sidebarBorder: z.string().optional(),
		sidebarRing: z.string().optional(),
		chart1: z.string().optional(),
		chart2: z.string().optional(),
		chart3: z.string().optional(),
		chart4: z.string().optional(),
		chart5: z.string().optional(),
		highlightMatch: z.string().optional(),
		highlightActive: z.string().optional(),
	})
	.passthrough();

const terminalColorsSchema = z
	.object({
		background: z.string().optional(),
		foreground: z.string().optional(),
		cursor: z.string().optional(),
		cursorAccent: z.string().optional(),
		selectionBackground: z.string().optional(),
		selectionForeground: z.string().optional(),
		black: z.string().optional(),
		red: z.string().optional(),
		green: z.string().optional(),
		yellow: z.string().optional(),
		blue: z.string().optional(),
		magenta: z.string().optional(),
		cyan: z.string().optional(),
		white: z.string().optional(),
		brightBlack: z.string().optional(),
		brightRed: z.string().optional(),
		brightGreen: z.string().optional(),
		brightYellow: z.string().optional(),
		brightBlue: z.string().optional(),
		brightMagenta: z.string().optional(),
		brightCyan: z.string().optional(),
		brightWhite: z.string().optional(),
	})
	.passthrough();

const themeConfigSchema = z
	.object({
		id: z.string().optional(),
		name: z.string().optional(),
		author: z.string().optional(),
		version: z.string().optional(),
		description: z.string().optional(),
		type: z.enum(["dark", "light"]).optional(),
		ui: uiColorsSchema.optional(),
		terminal: terminalColorsSchema.optional(),
		colors: terminalColorsSchema.optional(),
	})
	.passthrough();

const RESERVED_THEME_IDS = new Set([
	"system",
	...builtInThemes.map((theme) => theme.id),
]);

function normalizeThemeId(value: string): string {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

function isThemePack(value: unknown): value is {
	themes: unknown[];
} {
	return (
		typeof value === "object" &&
		value !== null &&
		"themes" in value &&
		Array.isArray((value as { themes?: unknown[] }).themes)
	);
}

function parseThemeEntry(
	entry: unknown,
	index: number,
): { ok: true; theme: Theme } | { ok: false; issue: string } {
	const parsedEntry = themeConfigSchema.safeParse(entry);
	if (!parsedEntry.success) {
		const issue = parsedEntry.error.issues[0]?.message ?? "Invalid theme shape";
		return { ok: false, issue: `Theme ${index + 1}: ${issue}` };
	}

	const config = parsedEntry.data;
	const rawName = config.name?.trim();
	const rawId = config.id?.trim() ?? rawName;
	if (!rawId) {
		return {
			ok: false,
			issue: `Theme ${index + 1}: Missing required "id" or "name"`,
		};
	}

	const id = normalizeThemeId(rawId);
	if (!id) {
		return {
			ok: false,
			issue: `Theme ${index + 1}: Theme ID resolved to empty value`,
		};
	}

	if (RESERVED_THEME_IDS.has(id)) {
		return {
			ok: false,
			issue: `Theme ${index + 1}: "${id}" is reserved by Superset`,
		};
	}

	const type = config.type ?? "dark";
	const baseTheme = type === "light" ? lightTheme : darkTheme;
	const terminalOverrides = config.terminal ?? config.colors;

	return {
		ok: true,
		theme: {
			id,
			name: rawName || config.id || id,
			author: config.author,
			version: config.version,
			description: config.description,
			type,
			ui: {
				...baseTheme.ui,
				...(config.ui ?? {}),
			},
			terminal: {
				...getDefaultTerminalColors(type),
				...(terminalOverrides ?? {}),
			},
		},
	};
}

// ---------------------------------------------------------------------------
// Ghostty theme parser
// ---------------------------------------------------------------------------

/**
 * ANSI palette index to TerminalColors key mapping.
 * Ghostty uses `palette = N=#hex` where N is 0-15.
 */
const GHOSTTY_PALETTE_MAP: Record<number, string> = {
	0: "black",
	1: "red",
	2: "green",
	3: "yellow",
	4: "blue",
	5: "magenta",
	6: "cyan",
	7: "white",
	8: "brightBlack",
	9: "brightRed",
	10: "brightGreen",
	11: "brightYellow",
	12: "brightBlue",
	13: "brightMagenta",
	14: "brightCyan",
	15: "brightWhite",
};

/**
 * Ghostty special key to TerminalColors key mapping.
 */
const GHOSTTY_SPECIAL_MAP: Record<string, string> = {
	background: "background",
	foreground: "foreground",
	"cursor-color": "cursor",
	"cursor-text": "cursorAccent",
	"selection-background": "selectionBackground",
	"selection-foreground": "selectionForeground",
};

/**
 * Detect whether content looks like a Ghostty theme file.
 * Ghostty themes are line-based key=value files with `palette = N=...`
 * or standard keys like `background = ...`.
 */
export function isGhosttyFormat(content: string): boolean {
	const lines = content.split("\n");
	let ghosttyKeyCount = 0;
	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed === "" || trimmed.startsWith("#")) continue;
		if (/^palette\s*=\s*\d+=/.test(trimmed)) {
			ghosttyKeyCount++;
		} else if (/^(background|foreground|cursor-color|cursor-text|selection-background|selection-foreground)\s*=/.test(trimmed)) {
			ghosttyKeyCount++;
		}
	}
	return ghosttyKeyCount >= 3;
}

/**
 * Parse a Ghostty theme file into a partial theme config object.
 * Returns a JSON-compatible object suitable for `parseThemeEntry()`.
 */
export function parseGhosttyTheme(
	content: string,
	name?: string,
): Record<string, unknown> {
	const terminal: Record<string, string> = {};

	for (const line of content.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "" || trimmed.startsWith("#")) continue;

		const eqIndex = trimmed.indexOf("=");
		if (eqIndex === -1) continue;

		const key = trimmed.slice(0, eqIndex).trim();
		const value = trimmed.slice(eqIndex + 1).trim();

		if (key === "palette") {
			// Format: N=#hex
			const paletteEq = value.indexOf("=");
			if (paletteEq === -1) continue;
			const index = Number.parseInt(value.slice(0, paletteEq).trim(), 10);
			const color = value.slice(paletteEq + 1).trim();
			const termKey = GHOSTTY_PALETTE_MAP[index];
			if (termKey) {
				terminal[termKey] = color;
			}
		} else {
			const termKey = GHOSTTY_SPECIAL_MAP[key];
			if (termKey) {
				terminal[termKey] = value;
			}
		}
	}

	const bg = terminal.background;
	const inferredType = bg ? inferThemeType(bg) : "dark";

	return {
		name: name ?? "Imported Ghostty Theme",
		type: inferredType,
		terminal,
	};
}

// ---------------------------------------------------------------------------
// iTerm2 (.itermcolors) plist parser
// ---------------------------------------------------------------------------

/**
 * iTerm2 Ansi key to palette index mapping.
 */
const ITERM_ANSI_MAP: Record<string, number> = {
	"Ansi 0 Color": 0,
	"Ansi 1 Color": 1,
	"Ansi 2 Color": 2,
	"Ansi 3 Color": 3,
	"Ansi 4 Color": 4,
	"Ansi 5 Color": 5,
	"Ansi 6 Color": 6,
	"Ansi 7 Color": 7,
	"Ansi 8 Color": 8,
	"Ansi 9 Color": 9,
	"Ansi 10 Color": 10,
	"Ansi 11 Color": 11,
	"Ansi 12 Color": 12,
	"Ansi 13 Color": 13,
	"Ansi 14 Color": 14,
	"Ansi 15 Color": 15,
};

/**
 * iTerm2 special key to TerminalColors key mapping.
 */
const ITERM_SPECIAL_MAP: Record<string, string> = {
	"Background Color": "background",
	"Foreground Color": "foreground",
	"Cursor Color": "cursor",
	"Cursor Text Color": "cursorAccent",
	"Selection Color": "selectionBackground",
	"Selected Text Color": "selectionForeground",
};

/**
 * Palette index to TerminalColors key mapping (shared with Ghostty).
 */
const PALETTE_INDEX_MAP: Record<number, string> = GHOSTTY_PALETTE_MAP;

/**
 * Detect whether content looks like an iTerm2 .itermcolors plist file.
 */
export function isItermFormat(content: string): boolean {
	return (
		content.includes("<!DOCTYPE plist") ||
		(content.includes("<plist") && content.includes("Ansi"))
	);
}

/**
 * Convert P3 color space float RGB to sRGB float RGB.
 * Uses the standard P3 -> XYZ -> sRGB matrix transform.
 */
function p3ToSrgb(r: number, g: number, b: number): [number, number, number] {
	const toLinear = (c: number): number =>
		c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	const fromLinear = (c: number): number =>
		c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

	const rl = toLinear(r);
	const gl = toLinear(g);
	const bl = toLinear(b);

	// P3 -> XYZ (D65)
	const x = 0.4865709486 * rl + 0.2656676932 * gl + 0.1982172852 * bl;
	const y = 0.2289745641 * rl + 0.6917385218 * gl + 0.0792869141 * bl;
	const z = 0.0 * rl + 0.0451133819 * gl + 1.0439443689 * bl;

	// XYZ -> sRGB
	const sr = 3.2404541621 * x - 1.5371385940 * y - 0.4985314096 * z;
	const sg = -0.9692660305 * x + 1.8760108454 * y + 0.0415560175 * z;
	const sb = 0.0556434309 * x - 0.2040259135 * y + 1.0572251882 * z;

	return [
		Math.max(0, Math.min(1, fromLinear(sr))),
		Math.max(0, Math.min(1, fromLinear(sg))),
		Math.max(0, Math.min(1, fromLinear(sb))),
	];
}

/**
 * Convert float RGB components (0.0-1.0) to a #RRGGBB hex string.
 */
function floatRgbToHex(r: number, g: number, b: number): string {
	const toHexByte = (v: number): string =>
		Math.max(0, Math.min(255, Math.round(v * 255)))
			.toString(16)
			.padStart(2, "0");
	return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

/**
 * Minimal XML plist parser for iTerm2 .itermcolors files.
 * Extracts top-level dict entries where each value is a nested dict
 * containing Red/Green/Blue Component float values.
 *
 * Does not depend on external XML libraries -- uses regex extraction
 * since the plist structure is highly regular.
 */
export function parseItermPlist(content: string): Record<string, Record<string, string>> {
	const result: Record<string, Record<string, string>> = {};

	// Extract the top-level <dict> content
	const dictMatch = content.match(/<dict>([\s\S]*)<\/dict>/);
	if (!dictMatch) return result;
	const dictContent = dictMatch[1];
	if (!dictContent) return result;

	// Split into key-value pairs at the top level.
	// Pattern: <key>Name</key>\n<dict>...inner...</dict>
	const entryPattern = /<key>([^<]+)<\/key>\s*<dict>([\s\S]*?)<\/dict>/g;
	let match;
	while ((match = entryPattern.exec(dictContent)) !== null) {
		const entryKey = match[1];
		const innerDict = match[2];
		if (!entryKey || !innerDict) continue;

		const components: Record<string, string> = {};
		const innerPattern = /<key>([^<]+)<\/key>\s*<(real|string)>([^<]*)<\/\2>/g;
		let innerMatch;
		while ((innerMatch = innerPattern.exec(innerDict)) !== null) {
			const compKey = innerMatch[1];
			const compVal = innerMatch[3];
			if (compKey && compVal !== undefined) {
				components[compKey] = compVal;
			}
		}
		result[entryKey] = components;
	}

	return result;
}

/**
 * Convert a parsed iTerm2 color dict (with R/G/B float components) to hex.
 * Handles both sRGB and P3 color spaces.
 */
function itermColorToHex(components: Record<string, string>): string {
	const r = Number.parseFloat(components["Red Component"] ?? "0");
	const g = Number.parseFloat(components["Green Component"] ?? "0");
	const b = Number.parseFloat(components["Blue Component"] ?? "0");

	const colorSpace = (components["Color Space"] ?? "sRGB").trim();
	if (colorSpace === "P3") {
		const [sr, sg, sb] = p3ToSrgb(r, g, b);
		return floatRgbToHex(sr, sg, sb);
	}

	return floatRgbToHex(r, g, b);
}

/**
 * Parse an iTerm2 .itermcolors plist file into a partial theme config object.
 * Returns a JSON-compatible object suitable for `parseThemeEntry()`.
 */
export function parseItermTheme(
	content: string,
	name?: string,
): Record<string, unknown> {
	const plist = parseItermPlist(content);
	const terminal: Record<string, string> = {};

	for (const [key, components] of Object.entries(plist)) {
		const hex = itermColorToHex(components);

		if (key in ITERM_ANSI_MAP) {
			const paletteIndex = ITERM_ANSI_MAP[key];
			if (paletteIndex !== undefined) {
				const termKey = PALETTE_INDEX_MAP[paletteIndex];
				if (termKey) {
					terminal[termKey] = hex;
				}
			}
		}

		if (key in ITERM_SPECIAL_MAP) {
			const termKey = ITERM_SPECIAL_MAP[key];
			if (termKey) {
				terminal[termKey] = hex;
			}
		}
	}

	const bg = terminal.background;
	const inferredType = bg ? inferThemeType(bg) : "dark";

	return {
		name: name ?? "Imported iTerm2 Theme",
		type: inferredType,
		terminal,
	};
}

// ---------------------------------------------------------------------------
// Dark/light theme type inference
// ---------------------------------------------------------------------------

/**
 * Parse a hex color (#RGB, #RRGGBB, or #RRGGBBAA) to [r, g, b] in 0-255.
 */
function hexToRgb(hex: string): [number, number, number] | null {
	const h = hex.replace("#", "");
	if (h.length === 3) {
		const r = Number.parseInt(`${h[0]}${h[0]}`, 16);
		const g = Number.parseInt(`${h[1]}${h[1]}`, 16);
		const b = Number.parseInt(`${h[2]}${h[2]}`, 16);
		return [r, g, b];
	}
	if (h.length >= 6) {
		const r = Number.parseInt(h.slice(0, 2), 16);
		const g = Number.parseInt(h.slice(2, 4), 16);
		const b = Number.parseInt(h.slice(4, 6), 16);
		return [r, g, b];
	}
	return null;
}

/**
 * Compute relative luminance (ITU-R BT.601 luma) of a hex color.
 * Returns 0-255 where 0 is black and 255 is white.
 */
function hexLuminance(hex: string): number {
	const rgb = hexToRgb(hex);
	if (!rgb) return 128;
	return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
}

/**
 * Infer whether a background color represents a dark or light theme.
 * Threshold at luminance 128 (midpoint of 0-255 scale).
 */
function inferThemeType(background: string): "dark" | "light" {
	return hexLuminance(background) < 128 ? "dark" : "light";
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export type ThemeConfigParseResult =
	| { ok: false; error: string }
	| { ok: true; themes: Theme[]; issues: string[] };

/**
 * Parse user-supplied theme config file.
 *
 * Supports multiple formats:
 * - **Superset JSON**: single theme object, array of themes, or `{ themes: [...] }`
 * - **Ghostty**: line-based `palette = N=#hex` / `key = value` format
 * - **iTerm2**: `.itermcolors` Apple plist XML with float RGB components
 *
 * For Ghostty and iTerm2 formats, only terminal colors are extracted.
 * UI colors fall back to the base dark or light theme (inferred from background luminance).
 *
 * An optional `fileName` can be provided to derive the theme name from the file name
 * when the format does not include an explicit name field.
 */
export function parseThemeConfigFile(
	content: string,
	fileName?: string,
): ThemeConfigParseResult {
	const trimmed = content.trim();

	// Derive a display name from file name (strip extension)
	const nameFromFile = fileName
		? fileName
				.replace(/\.(itermcolors|json)$/i, "")
				.replace(/[_-]+/g, " ")
				.trim() || undefined
		: undefined;

	// --- iTerm2 plist detection ---
	if (isItermFormat(trimmed)) {
		const config = parseItermTheme(trimmed, nameFromFile);
		return parseJsonThemeEntries([config]);
	}

	// --- Ghostty format detection ---
	if (isGhosttyFormat(trimmed)) {
		const config = parseGhosttyTheme(trimmed, nameFromFile);
		return parseJsonThemeEntries([config]);
	}

	// --- JSON (original path) ---
	let parsedJson: unknown;
	try {
		parsedJson = JSON.parse(trimmed);
	} catch {
		return { ok: false, error: "Unrecognized theme format (not JSON, Ghostty, or iTerm2 plist)" };
	}

	const entries = Array.isArray(parsedJson)
		? parsedJson
		: isThemePack(parsedJson)
			? parsedJson.themes
			: [parsedJson];

	return parseJsonThemeEntries(entries);
}

/**
 * Internal helper: validate and convert an array of JSON theme entries.
 */
function parseJsonThemeEntries(entries: unknown[]): ThemeConfigParseResult {
	if (entries.length === 0) {
		return { ok: false, error: "No themes found in file" };
	}

	const themes: Theme[] = [];
	const issues: string[] = [];

	for (const [index, entry] of entries.entries()) {
		const parsedEntry = parseThemeEntry(entry, index);
		if (!parsedEntry.ok) {
			issues.push(parsedEntry.issue);
			continue;
		}
		themes.push(parsedEntry.theme);
	}

	if (themes.length === 0) {
		return {
			ok: false,
			error: issues[0] ?? "No valid themes found in file",
		};
	}

	return { ok: true, themes, issues };
}
