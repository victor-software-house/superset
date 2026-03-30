/**
 * Batch-convert curated iTerm2/Ghostty themes to complete Superset theme JSON.
 *
 * Produces full Theme objects with:
 * - All 22 terminal color fields
 * - All 38 UI color fields (derived from terminal palette)
 * - Author attribution (from upstream CREDITS.md)
 * - Description text
 *
 * Usage:
 *   bun run apps/desktop/scripts/convert-curated-themes.ts
 *   bun run apps/desktop/scripts/convert-curated-themes.ts --source iterm2
 *   bun run apps/desktop/scripts/convert-curated-themes.ts --name "Catppuccin Mocha"
 *   bun run apps/desktop/scripts/convert-curated-themes.ts --dry-run
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
	isGhosttyFormat,
	isItermFormat,
	parseGhosttyTheme,
	parseItermTheme,
} from "../src/shared/themes/import";
import { getDefaultTerminalColors } from "../src/shared/themes/types";
import type { TerminalColors, UIColors, Theme } from "../src/shared/themes/types";

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const HOME = process.env.HOME ?? "/Users/victor";
const CURATED_THEMES_ROOT = resolve(HOME, "workspace/victor/pi-curated-themes");
const UPSTREAM_ROOT = join(CURATED_THEMES_ROOT, ".upstream/iTerm2-Color-Schemes");
const ITERM_SCHEMES_DIR = join(UPSTREAM_ROOT, "schemes");
const GHOSTTY_DIR = join(UPSTREAM_ROOT, "ghostty");
const CREDITS_PATH = join(UPSTREAM_ROOT, "CREDITS.md");
const OUTPUT_DIR = join(HOME, "Documents/superset-themes");

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

const { values: args } = parseArgs({
	options: {
		source: { type: "string", default: "ghostty" },
		name: { type: "string" },
		"dry-run": { type: "boolean", default: false },
		"output-dir": { type: "string" },
	},
});

const sourceFormat = args.source ?? "ghostty";
const filterName = args.name;
const dryRun = args["dry-run"] ?? false;
const outputDir = args["output-dir"] ? resolve(args["output-dir"]) : OUTPUT_DIR;

// ---------------------------------------------------------------------------
// Color utilities
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
	const h = hex.replace("#", "");
	if (h.length === 3) {
		return [
			Number.parseInt(`${h[0]}${h[0]}`, 16),
			Number.parseInt(`${h[1]}${h[1]}`, 16),
			Number.parseInt(`${h[2]}${h[2]}`, 16),
		];
	}
	return [
		Number.parseInt(h.slice(0, 2), 16),
		Number.parseInt(h.slice(2, 4), 16),
		Number.parseInt(h.slice(4, 6), 16),
	];
}

function rgbToHex(r: number, g: number, b: number): string {
	const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
	return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}

function luminance(hex: string): number {
	const [r, g, b] = hexToRgb(hex);
	return 0.299 * r + 0.587 * g + 0.114 * b;
}

function lighten(hex: string, amount: number): string {
	const [r, g, b] = hexToRgb(hex);
	return rgbToHex(r + amount, g + amount, b + amount);
}

function darken(hex: string, amount: number): string {
	return lighten(hex, -amount);
}

function withAlpha(hex: string, alpha: number): string {
	return `rgba(${hexToRgb(hex).join(", ")}, ${alpha})`;
}

function saturation(hex: string): number {
	const [r, g, b] = hexToRgb(hex);
	const mx = Math.max(r, g, b);
	const mn = Math.min(r, g, b);
	return mx > 0 ? (mx - mn) / mx : 0;
}

function hueAngle(hex: string): number {
	const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
	const mx = Math.max(r, g, b);
	const mn = Math.min(r, g, b);
	const d = mx - mn;
	if (d === 0) return 0;
	let h: number;
	if (mx === r) h = ((g - b) / d) % 6;
	else if (mx === g) h = (b - r) / d + 2;
	else h = (r - g) / d + 4;
	return ((h * 60) + 360) % 360;
}

// ---------------------------------------------------------------------------
// UI color derivation from terminal palette
// ---------------------------------------------------------------------------

/**
 * Midpoint blend between two colors.
 */
function mid(c1: string, c2: string, ratio = 0.5): string {
	const [r1, g1, b1] = hexToRgb(c1);
	const [r2, g2, b2] = hexToRgb(c2);
	return rgbToHex(
		r1 + (r2 - r1) * ratio,
		g1 + (g2 - g1) * ratio,
		b1 + (b2 - b1) * ratio,
	);
}

/**
 * Euclidean distance between two hex colors.
 */
function colorDist(a: string, b: string): number {
	const [r1, g1, b1] = hexToRgb(a);
	const [r2, g2, b2] = hexToRgb(b);
	return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Derive a complete UIColors from a terminal palette.
 *
 * Based on reverse-engineering 8 official Superset marketplace themes:
 * - catppuccin-mocha, catppuccin-macchiato, catppuccin-frappe, catppuccin-latte
 * - one-dark-pro, monokai-classic, ember, github-dark-colorblind
 *
 * Two layout patterns detected:
 *
 * PATTERN A (black ~= background): Ember, Monokai, One Dark Pro
 *   Grays are lighten(bg) steps. accent/border = lighten(bg, ~35-54).
 *   mutedForeground = brightBlack exactly.
 *
 * PATTERN B (black is a surface, much lighter than bg): Catppuccin variants
 *   black = border/accent surface. muted = midpoint(bg, black).
 *   mutedForeground = white (subtext tone).
 *
 * Universal rules:
 *   primary             = theme's signature accent color
 *   primaryForeground   = background (dark) or near-bg
 *   ring = sidebarRing  = primary
 *   sidebarPrimary      = primary
 *   destructive         = red
 *   destructiveForeground = background (dark)
 *   chart1=primary, chart2=green, chart3=yellow, chart4=blue, chart5=red
 *   highlight           = rgba(primary, 0.2/0.5)
 *   secondary = muted, tertiaryActive = muted, sidebarAccent = muted
 */
function deriveUIColors(terminal: TerminalColors, type: "dark" | "light"): UIColors {
	const bg = terminal.background;
	const fg = terminal.foreground;
	const isDark = type === "dark";

	const bgLum = luminance(bg);
	const blackLum = luminance(terminal.black);
	const bblackLum = luminance(terminal.brightBlack);

	// -- Detect which pattern to use --
	// Pattern B: black is a distinct surface color (much lighter than bg)
	const blackIsSurface = isDark
		? (blackLum - bgLum > 20 && colorDist(terminal.black, bg) > 30)
		: (bgLum - blackLum > 20 && colorDist(terminal.black, bg) > 30);

	// -- Primary accent selection --
	const allColors = [
		terminal.red, terminal.green, terminal.yellow, terminal.blue,
		terminal.magenta, terminal.cyan,
		terminal.brightRed, terminal.brightGreen, terminal.brightYellow,
		terminal.brightBlue, terminal.brightMagenta, terminal.brightCyan,
	];

	// Pick primary: prefer a high-saturation, well-contrasted color.
	// Monokai=green, OneDark=blue, Catppuccin=magenta, Ember=foreground, GitHub=cursor
	const cursorSat = saturation(terminal.cursor);
	const cursorDistinct = terminal.cursor !== fg && terminal.cursor !== bg
		&& cursorSat > 0.3 && Math.abs(luminance(terminal.cursor) - bgLum) > 40;

	const primary = cursorDistinct
		? terminal.cursor
		: allColors.reduce((best, c) => {
				const score = saturation(c) * (luminance(c) + 20) / 275;
				const bestScore = saturation(best) * (luminance(best) + 20) / 275;
				return score > bestScore ? c : best;
			});

	// -- Surface hierarchy --
	let card: string;
	let muted: string;
	let accent: string;
	let border: string;
	let mutedFg: string;
	let tertiary: string;
	let sidebar: string;

	if (blackIsSurface) {
		// PATTERN B: black defines the surface layer (Catppuccin-style)
		// card = darker than bg (toward a "mantle")
		// muted = midpoint toward black (Surface0)
		// accent/border/input = black itself (Surface1)
		// mutedForeground = white (subtext)
		// tertiary = even darker than card (toward "crust")
		card = isDark ? darken(bg, 12) : lighten(bg, 8);
		muted = mid(bg, terminal.black, 0.55);
		accent = terminal.black;
		border = terminal.black;
		mutedFg = terminal.white;
		tertiary = isDark ? darken(bg, 24) : lighten(bg, 16);
		sidebar = card;
	} else {
		// PATTERN A: black ~= bg, grays are lighten(bg) steps (Monokai/OneDark-style)
		// card = lighten(bg, ~10-20), tinted toward palette
		// muted = lighten(bg, ~22-35)
		// accent/border = lighten(bg, ~35-54) -- higher surface
		// mutedForeground = brightBlack exactly
		// tertiary = darken(bg, ~10-14)
		const tintTarget = terminal.brightBlack;
		card = mid(lighten(bg, 12), tintTarget, 0.15);
		muted = mid(lighten(bg, 25), tintTarget, 0.20);
		accent = mid(lighten(bg, 38), tintTarget, 0.25);
		border = accent;
		mutedFg = terminal.brightBlack;
		tertiary = isDark ? darken(bg, 12) : lighten(bg, 8);
		sidebar = tertiary;
	}

	const tertiaryActive = muted;
	const input = accent;

	// -- Destructive --
	const destructive = terminal.red;

	// -- Chart colors: primary + 4 ANSI hues --
	// Official pattern: chart1=primary, chart2=green, chart3=yellow, chart4=blue, chart5=red
	const chart1 = primary;
	const chart2 = terminal.green;
	const chart3 = terminal.yellow;
	const chart4 = terminal.blue;
	const chart5 = terminal.red;

	// -- primaryForeground: almost always the background color --
	const primaryFg = isDark ? bg : bg;

	return {
		background: bg,
		foreground: fg,
		card,
		cardForeground: fg,
		popover: card,
		popoverForeground: fg,
		primary,
		primaryForeground: primaryFg,
		secondary: muted,
		secondaryForeground: fg,
		muted,
		mutedForeground: mutedFg,
		accent,
		accentForeground: fg,
		tertiary,
		tertiaryActive,
		destructive,
		destructiveForeground: primaryFg,
		border,
		input,
		ring: primary,
		sidebar,
		sidebarForeground: fg,
		sidebarPrimary: primary,
		sidebarPrimaryForeground: primaryFg,
		sidebarAccent: muted,
		sidebarAccentForeground: fg,
		sidebarBorder: muted,
		sidebarRing: primary,
		chart1,
		chart2,
		chart3,
		chart4,
		chart5,
		highlightMatch: withAlpha(primary, 0.2),
		highlightActive: withAlpha(primary, 0.5),
	};
}

// ---------------------------------------------------------------------------
// Author extraction from CREDITS.md
// ---------------------------------------------------------------------------

function loadCredits(): Map<string, string> {
	const authorMap = new Map<string, string>();

	if (!existsSync(CREDITS_PATH)) return authorMap;
	const credits = readFileSync(CREDITS_PATH, "utf-8");

	// Map of theme name variants -> canonical curated name
	// so we can match loosely
	const lines = credits.split("\n");
	for (const line of lines) {
		// Extract author: [name](url) pattern
		const authorMatch = line.match(/\[([^\]]+)\]/);
		if (!authorMatch) continue;
		const author = authorMatch[1];

		// Extract theme names mentioned in this line
		// "The X theme" or "The themes X, Y, Z"
		const themeMatches = line.matchAll(/(?:The\s+(?:themes?\s+)?)([\w\s,\-\+\(\)'".]+?)(?:\s+themes?\s+|\s+(?:was|were)\s+)/gi);
		for (const m of themeMatches) {
			const namesStr = m[1];
			if (!namesStr) continue;
			// Split on commas and "and"
			for (let name of namesStr.split(/,\s*(?:and\s+)?/)) {
				name = name.trim().replace(/^and\s+/, "");
				if (name.length > 1 && name.length < 60) {
					authorMap.set(name.toLowerCase(), author);
				}
			}
		}
	}

	return authorMap;
}

function findAuthor(name: string, authorMap: Map<string, string>): string | undefined {
	// Exact match
	const exact = authorMap.get(name.toLowerCase());
	if (exact) return exact;

	// Try base name without variant suffix
	const base = name.split(" - ")[0]?.split("(")[0]?.trim();
	if (base) {
		const baseMatch = authorMap.get(base.toLowerCase());
		if (baseMatch) return baseMatch;
	}

	// Try fuzzy: remove spaces, special chars
	const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, "");
	for (const [key, author] of authorMap) {
		if (key.replace(/[^a-z0-9]/g, "") === normalized) return author;
	}

	return undefined;
}

// Manual author overrides for themes the regex parser can't match
const AUTHOR_OVERRIDES: Record<string, string> = {
	"Adwaita Dark": "cnavajas",
	"Arthur": "baskerville",
	"Atom": "bahlo",
	"Black Metal (Bathory)": "nooneknowspeter",
	"Black Metal (Burzum)": "nooneknowspeter",
	"Black Metal (Khold)": "nooneknowspeter",
	"Brogrammer": "bahlo",
	"Carbonfox": "EdenEast",
	"Catppuccin Mocha": "Catppuccin team",
	"Dark Pastel": "Community",
	"Dimmed Monokai": "zdj",
	"Doom Peacock": "hlissner",
	"Dracula+": "zenorocha",
	"Earthsong": "zdj",
	"Everforest Dark Hard": "NicolasGB",
	"Flexoki Dark": "kepano",
	"Front End Delight": "zdj",
	"Fun Forrest": "zdj",
	"Galizur": "poxipolern",
	"GitHub Dark Colorblind": "cdalvaro",
	"GitHub Dark High Contrast": "cdalvaro",
	"Glacier": "bahlo",
	"Gruvbox Dark": "morhetz",
	"Gruvbox Dark Hard": "morhetz",
	"Gruvbox Material": "sainnhe",
	"Hacktober": "theamallalgi",
	"Hardcore": "hardcore",
	"Havn Skumring": "kegfru",
	"IC Orange PPL": "zdj",
	"iTerm2 Smoooooth": "Community",
	"iTerm2 Tango Dark": "GNOME project",
	"Kanagawa Wave": "rebelot",
	"Kurokula": "Community",
	"Material Darker": "dempfi",
	"Matte Black": "Community",
	"Nvim Dark": "Neovim team",
	"Popping And Locking": "hedinne",
	"Sea Shells": "zdj",
	"Sleepy Hollow": "zdj",
	"Smyck": "hukl",
	"Tomorrow Night Bright": "chriskempson",
	"Vesper": "raunofreiberg",
	"Xcode Dark hc": "Apple",
};

// ---------------------------------------------------------------------------
// Curated list + slug
// ---------------------------------------------------------------------------

function loadCuratedList(): string[] {
	const tomlPath = join(CURATED_THEMES_ROOT, "curated.toml");
	if (!existsSync(tomlPath)) {
		console.error(`Curated list not found: ${tomlPath}`);
		process.exit(1);
	}
	const content = readFileSync(tomlPath, "utf-8");
	const names: string[] = [];
	for (const match of content.matchAll(/"([^"]+)"/g)) {
		if (match[1]) names.push(match[1]);
	}
	return names;
}

function slugify(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/\+/g, "-plus")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

// ---------------------------------------------------------------------------
// Description generation
// ---------------------------------------------------------------------------

/**
 * Hand-written descriptions for curated themes.
 * Falls back to "${name} theme for Superset" if not listed.
 */
const THEME_DESCRIPTIONS: Record<string, string> = {
	"Adventure": "Muted earth-toned dark theme with warm greens and browns",
	"Adwaita Dark": "GNOME desktop's default dark palette",
	"Arcoiris": "Warm rainbow-tinted dark theme",
	"Arthur": "Subdued dark theme with cool undertones",
	"Atom": "Classic Atom editor dark palette",
	"Aura": "Soft purple-accented dark theme by Dalton Menezes",
	"Black Metal (Bathory)": "Dark theme inspired by Bathory's black metal aesthetic",
	"Black Metal (Burzum)": "Dark theme inspired by Burzum's black metal aesthetic",
	"Black Metal (Khold)": "Dark theme inspired by Khold's black metal aesthetic",
	"Box": "Clean dark theme with balanced contrast",
	"Brogrammer": "Vibrant dark theme for late-night coding",
	"Carbonfox": "Cool-toned dark theme from the Nightfox family",
	"Catppuccin Mocha": "Soothing pastel dark theme, deepest Catppuccin variant",
	"Citruszest": "Citrus-inspired dark theme with warm yellow-green accents",
	"Cursor Dark": "Dark theme matching the Cursor editor palette",
	"Cutie Pro": "Playful dark theme with soft colors",
	"Dark Modern": "VS Code's default dark modern color scheme",
	"Dark Pastel": "Dark theme with muted pastel accents",
	"Dimmed Monokai": "Softer, dimmed variant of the classic Monokai palette",
	"Doom Peacock": "Rich dark theme from the Doom Emacs peacock variant",
	"Dracula+": "Enhanced Dracula with vivid purple, pink, and green",
	"Earthsong": "Warm dark theme with earthy reds, oranges, and greens",
	"Everforest Dark Hard": "Nature-inspired dark theme with soft green tones",
	"Fahrenheit": "High-contrast dark theme with warm red and amber tones",
	"Flatland": "Flat dark theme with muted, desaturated colors",
	"Flexoki Dark": "Warm ink-inspired dark theme by Steph Ango",
	"Front End Delight": "Vibrant dark theme crafted for front-end developers",
	"Fun Forrest": "Playful forest-inspired dark theme with greens and earth tones",
	"Galizur": "Dark theme with bright, vivid accent colors",
	"GitHub Dark Colorblind": "GitHub's dark theme optimized for color vision accessibility",
	"GitHub Dark High Contrast": "GitHub's high-contrast dark theme for readability",
	"Glacier": "Cool blue-gray dark theme inspired by glacial landscapes",
	"Gruber Darker": "Minimalist dark theme based on Gruber's color palette",
	"Gruvbox Dark": "Retro groove dark theme with warm contrast",
	"Gruvbox Dark Hard": "Gruvbox dark variant with deeper background",
	"Gruvbox Material": "Material-inspired refinement of the Gruvbox palette",
	"Guezwhoz": "Distinctive dark theme with unique color choices",
	"Hacktober": "Dark theme with Halloween-inspired warm orange and green tones",
	"Hardcore": "High-contrast dark theme with bold, saturated colors",
	"Havn Skumring": "Nordic twilight-inspired dark theme with cool blue tones",
	"IC Orange PPL": "Dark theme with prominent orange and purple accents",
	"iTerm2 Smoooooth": "Smooth, easy-on-the-eyes dark color scheme",
	"iTerm2 Tango Dark": "GNOME Terminal Tango palette adapted for dark backgrounds",
	"Japanesque": "Dark theme inspired by traditional Japanese color aesthetics",
	"Jellybeans": "Vim's classic Jellybeans color scheme with muted jewel tones",
	"Kanagawa Wave": "Dark theme inspired by Katsushika Hokusai's Great Wave painting",
	"Kurokula": "Deep dark theme with carefully balanced contrast",
	"Later This Evening": "Moody dark theme with cool undertones for evening coding",
	"Lovelace": "Refined dark theme with warm, balanced accents",
	"Material Darker": "Material Design's darker variant with muted tones",
	"Matte Black": "Pure matte black theme with clean contrast",
	"Mellow": "Gentle, low-contrast dark theme that's easy on the eyes",
	"Miasma": "Swampy green-tinted dark theme with earthy tones",
	"Nvim Dark": "Neovim's default dark color scheme",
	"Popping And Locking": "Bold dark theme with popping, saturated accent colors",
	"Sea Shells": "Warm dark theme with sandy, ocean-inspired tones",
	"Sleepy Hollow": "Dark, mysterious theme with muted autumnal colors",
	"Smyck": "Clean dark theme with well-balanced color harmony",
	"Tomorrow Night": "Tomorrow's dark variant with cool, muted palette",
	"Tomorrow Night Bright": "Tomorrow Night with brighter, more vivid accent colors",
	"Tomorrow Night Burns": "Warm-shifted variant of Tomorrow Night",
	"Twilight": "Soft dark theme inspired by the twilight hour",
	"Vague": "Hazy, low-saturation dark theme with subtle color shifts",
	"Vesper": "Warm dark theme by Rauno Freiberg with amber accents",
	"Xcode Dark hc": "Apple Xcode's high-contrast dark color scheme",
};

function generateDescription(name: string): string {
	return THEME_DESCRIPTIONS[name] ?? `${name} theme for Superset`;
}

// ---------------------------------------------------------------------------
// Full theme assembly
// ---------------------------------------------------------------------------

function assembleFullTheme(
	name: string,
	parsedConfig: Record<string, unknown>,
	author: string | undefined,
): Theme {
	const terminalPartial = parsedConfig.terminal as Record<string, string> | undefined;
	const type = (parsedConfig.type as "dark" | "light") ?? "dark";
	const defaults = getDefaultTerminalColors(type);
	const slug = slugify(name);

	const terminal: TerminalColors = {
		...defaults,
		...(terminalPartial ?? {}),
	};

	const ui = deriveUIColors(terminal, type);
	const description = generateDescription(name);

	return {
		id: slug,
		name,
		author: author ?? "Community",
		description,
		type,
		ui,
		terminal,
		isBuiltIn: false,
		isCustom: true,
	};
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
	const curatedNames = filterName ? [filterName] : loadCuratedList();
	const authorMap = loadCredits();

	console.log(`Source format: ${sourceFormat}`);
	console.log(`Themes to convert: ${curatedNames.length}`);
	console.log(`Output directory: ${outputDir}`);
	if (dryRun) console.log("DRY RUN: no files will be written\n");
	console.log();

	if (!dryRun) {
		mkdirSync(outputDir, { recursive: true });
	}

	let converted = 0;
	let skipped = 0;
	const allThemes: Theme[] = [];

	for (const name of curatedNames) {
		let content: string;
		let parsedConfig: Record<string, unknown>;

		try {
			if (sourceFormat === "ghostty") {
				const filePath = join(GHOSTTY_DIR, name);
				if (!existsSync(filePath)) {
					console.log(`  SKIP ${name} (ghostty file not found)`);
					skipped++;
					continue;
				}
				content = readFileSync(filePath, "utf-8");
				if (!isGhosttyFormat(content)) {
					console.log(`  SKIP ${name} (not valid Ghostty format)`);
					skipped++;
					continue;
				}
				parsedConfig = parseGhosttyTheme(content, name);
			} else {
				const filePath = join(ITERM_SCHEMES_DIR, `${name}.itermcolors`);
				if (!existsSync(filePath)) {
					console.log(`  SKIP ${name} (itermcolors file not found)`);
					skipped++;
					continue;
				}
				content = readFileSync(filePath, "utf-8");
				if (!isItermFormat(content)) {
					console.log(`  SKIP ${name} (not valid iTerm2 format)`);
					skipped++;
					continue;
				}
				parsedConfig = parseItermTheme(content, name);
			}
		} catch (err) {
			console.log(`  FAIL ${name}: ${err}`);
			skipped++;
			continue;
		}

		// Resolve author
		const author = AUTHOR_OVERRIDES[name]
			?? findAuthor(name, authorMap)
			?? "Community";

		const theme = assembleFullTheme(name, parsedConfig, author);
		allThemes.push(theme);

		const slug = slugify(name);
		const outPath = join(outputDir, `${slug}.json`);

		if (!dryRun) {
			writeFileSync(outPath, JSON.stringify(theme, null, "\t") + "\n");
		}

		console.log(`  OK ${name} -> ${slug}.json (author: ${author})`);
		converted++;
	}

	// Write theme pack
	if (!dryRun && allThemes.length > 0) {
		const packPath = join(outputDir, "_theme-pack.json");
		writeFileSync(
			packPath,
			JSON.stringify({ themes: allThemes }, null, "\t") + "\n",
		);
		console.log(`\n  Wrote theme pack: _theme-pack.json (${allThemes.length} themes)`);
	}

	// Summary
	console.log(`\n--- Summary ---`);
	console.log(`Converted: ${converted}`);
	console.log(`Skipped:   ${skipped}`);
	console.log(`Total:     ${curatedNames.length}`);

	// Verify completeness
	if (allThemes.length > 0) {
		const sample = allThemes[0];
		if (!sample) return;
		const uiKeys = Object.keys(sample.ui);
		const termKeys = sample.terminal ? Object.keys(sample.terminal) : [];
		console.log(`\n--- Schema completeness (sample: ${sample.name}) ---`);
		console.log(`  UI color fields:       ${uiKeys.length}/36`);
		console.log(`  Terminal color fields:  ${termKeys.length}/22`);
		console.log(`  Has author:            ${sample.author ? "yes" : "no"}`);
		console.log(`  Has description:       ${sample.description ? "yes" : "no"}`);
		console.log(`  Has id:                ${sample.id ? "yes" : "no"}`);
		console.log(`  Has name:              ${sample.name ? "yes" : "no"}`);
		console.log(`  Has type:              ${sample.type ? "yes" : "no"}`);
		console.log(`  Has isCustom:          ${sample.isCustom ? "yes" : "no"}`);
	}
}

main();
