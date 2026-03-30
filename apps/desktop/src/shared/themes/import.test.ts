import { describe, expect, it } from "bun:test";
import {
	isGhosttyFormat,
	isItermFormat,
	parseGhosttyTheme,
	parseItermPlist,
	parseItermTheme,
	parseThemeConfigFile,
} from "./import";

// ---------------------------------------------------------------------------
// JSON format (original tests)
// ---------------------------------------------------------------------------

describe("parseThemeConfigFile (JSON)", () => {
	it("parses a single theme object", () => {
		const result = parseThemeConfigFile(
			JSON.stringify({
				id: "Solarized Dark",
				name: "Solarized Dark",
				type: "dark",
				terminal: {
					background: "#002b36",
					foreground: "#839496",
				},
			}),
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.themes).toHaveLength(1);
		expect(result.themes[0]?.id).toBe("solarized-dark");
		expect(result.themes[0]?.name).toBe("Solarized Dark");
		expect(result.themes[0]?.terminal?.background).toBe("#002b36");
		expect(result.themes[0]?.terminal?.foreground).toBe("#839496");
		expect(result.themes[0]?.terminal?.red).toBeDefined();
	});

	it("parses a theme pack from { themes: [] }", () => {
		const result = parseThemeConfigFile(
			JSON.stringify({
				themes: [
					{ name: "Pack One", type: "dark" },
					{ name: "Pack Two", type: "light" },
				],
			}),
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.themes).toHaveLength(2);
		expect(result.themes[0]?.id).toBe("pack-one");
		expect(result.themes[1]?.id).toBe("pack-two");
		expect(result.themes[0]?.type).toBe("dark");
		expect(result.themes[1]?.type).toBe("light");
	});

	it("supports top-level colors alias and partial UI overrides", () => {
		const result = parseThemeConfigFile(
			JSON.stringify({
				name: "Alias Theme",
				type: "light",
				ui: {
					background: "#fefefe",
				},
				colors: {
					background: "#1e1e2e",
				},
			}),
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.themes[0]?.ui.background).toBe("#fefefe");
		expect(result.themes[0]?.terminal?.background).toBe("#1e1e2e");
		expect(result.themes[0]?.terminal?.foreground).toBeDefined();
	});

	it("returns an error for invalid JSON", () => {
		const result = parseThemeConfigFile("{invalid-json");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain("Unrecognized theme format");
	});

	it("skips invalid entries but keeps valid themes", () => {
		const result = parseThemeConfigFile(
			JSON.stringify([{ name: "Valid Theme" }, { id: "dark" }]),
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.themes).toHaveLength(1);
		expect(result.themes[0]?.id).toBe("valid-theme");
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0]).toContain("reserved");
	});

	it("fails when no valid themes exist", () => {
		const result = parseThemeConfigFile(JSON.stringify([{ id: "dark" }]));

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain("reserved");
	});
});

// ---------------------------------------------------------------------------
// Ghostty format detection
// ---------------------------------------------------------------------------

describe("isGhosttyFormat", () => {
	it("detects Ghostty palette lines", () => {
		const content = [
			"palette = 0=#000000",
			"palette = 1=#ff0000",
			"palette = 2=#00ff00",
			"background = #1e1e1e",
			"foreground = #cccccc",
		].join("\n");
		expect(isGhosttyFormat(content)).toBe(true);
	});

	it("detects Ghostty with comments", () => {
		const content = [
			"# A nice theme",
			"palette = 0=#000000",
			"palette = 1=#ff0000",
			"background = #1e1e1e",
		].join("\n");
		expect(isGhosttyFormat(content)).toBe(true);
	});

	it("rejects JSON", () => {
		expect(isGhosttyFormat('{"name":"test"}')).toBe(false);
	});

	it("rejects iTerm2 plist", () => {
		expect(
			isGhosttyFormat('<?xml version="1.0"?><!DOCTYPE plist'),
		).toBe(false);
	});

	it("rejects arbitrary text", () => {
		expect(isGhosttyFormat("hello world\nfoo bar")).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// Ghostty theme parsing
// ---------------------------------------------------------------------------

const SAMPLE_GHOSTTY = [
	"# Dimmed Monokai",
	"palette = 0=#3a3d43",
	"palette = 1=#be3f48",
	"palette = 2=#879a3b",
	"palette = 3=#c5a635",
	"palette = 4=#4f76a1",
	"palette = 5=#855c8d",
	"palette = 6=#578fa4",
	"palette = 7=#b9bcba",
	"palette = 8=#888987",
	"palette = 9=#fb001f",
	"palette = 10=#0f722f",
	"palette = 11=#c47033",
	"palette = 12=#186de3",
	"palette = 13=#fb0067",
	"palette = 14=#2e706d",
	"palette = 15=#fdffb9",
	"background = #1f1f1f",
	"foreground = #b9bcba",
	"cursor-color = #f83e19",
	"cursor-text = #171717",
	"selection-background = #2a2d32",
	"selection-foreground = #b9bcba",
].join("\n");

describe("parseGhosttyTheme", () => {
	it("parses all 16 palette colors", () => {
		const result = parseGhosttyTheme(SAMPLE_GHOSTTY, "Dimmed Monokai");
		const terminal = result.terminal as Record<string, string>;

		expect(terminal.black).toBe("#3a3d43");
		expect(terminal.red).toBe("#be3f48");
		expect(terminal.green).toBe("#879a3b");
		expect(terminal.yellow).toBe("#c5a635");
		expect(terminal.blue).toBe("#4f76a1");
		expect(terminal.magenta).toBe("#855c8d");
		expect(terminal.cyan).toBe("#578fa4");
		expect(terminal.white).toBe("#b9bcba");

		expect(terminal.brightBlack).toBe("#888987");
		expect(terminal.brightRed).toBe("#fb001f");
		expect(terminal.brightGreen).toBe("#0f722f");
		expect(terminal.brightYellow).toBe("#c47033");
		expect(terminal.brightBlue).toBe("#186de3");
		expect(terminal.brightMagenta).toBe("#fb0067");
		expect(terminal.brightCyan).toBe("#2e706d");
		expect(terminal.brightWhite).toBe("#fdffb9");
	});

	it("parses special keys", () => {
		const result = parseGhosttyTheme(SAMPLE_GHOSTTY);
		const terminal = result.terminal as Record<string, string>;

		expect(terminal.background).toBe("#1f1f1f");
		expect(terminal.foreground).toBe("#b9bcba");
		expect(terminal.cursor).toBe("#f83e19");
		expect(terminal.cursorAccent).toBe("#171717");
		expect(terminal.selectionBackground).toBe("#2a2d32");
		expect(terminal.selectionForeground).toBe("#b9bcba");
	});

	it("infers dark type from dark background", () => {
		const result = parseGhosttyTheme(SAMPLE_GHOSTTY);
		expect(result.type).toBe("dark");
	});

	it("infers light type from light background", () => {
		const content = [
			"palette = 0=#000000",
			"palette = 1=#ff0000",
			"palette = 2=#00ff00",
			"background = #f5f5f5",
			"foreground = #333333",
		].join("\n");
		const result = parseGhosttyTheme(content);
		expect(result.type).toBe("light");
	});

	it("uses provided name", () => {
		const result = parseGhosttyTheme(SAMPLE_GHOSTTY, "My Theme");
		expect(result.name).toBe("My Theme");
	});

	it("uses default name when not provided", () => {
		const result = parseGhosttyTheme(SAMPLE_GHOSTTY);
		expect(result.name).toBe("Imported Ghostty Theme");
	});
});

// ---------------------------------------------------------------------------
// iTerm2 format detection
// ---------------------------------------------------------------------------

describe("isItermFormat", () => {
	it("detects DOCTYPE plist", () => {
		expect(
			isItermFormat(
				'<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"',
			),
		).toBe(true);
	});

	it("detects plist + Ansi", () => {
		expect(isItermFormat('<plist version="1.0"><dict><key>Ansi 0 Color</key>')).toBe(true);
	});

	it("rejects JSON", () => {
		expect(isItermFormat('{"name":"test"}')).toBe(false);
	});

	it("rejects Ghostty", () => {
		expect(isItermFormat("palette = 0=#000000\nbackground = #1e1e1e")).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// iTerm2 plist parsing
// ---------------------------------------------------------------------------

const SAMPLE_ITERM = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Ansi 0 Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.0</real>
		<key>Green Component</key>
		<real>0.0</real>
		<key>Red Component</key>
		<real>0.0</real>
	</dict>
	<key>Ansi 1 Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.0</real>
		<key>Green Component</key>
		<real>0.0</real>
		<key>Red Component</key>
		<real>1.0</real>
	</dict>
	<key>Ansi 2 Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.0</real>
		<key>Green Component</key>
		<real>1.0</real>
		<key>Red Component</key>
		<real>0.0</real>
	</dict>
	<key>Background Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.11764705882352941</real>
		<key>Green Component</key>
		<real>0.11764705882352941</real>
		<key>Red Component</key>
		<real>0.11764705882352941</real>
	</dict>
	<key>Foreground Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.90196078431372551</real>
		<key>Green Component</key>
		<real>0.90196078431372551</real>
		<key>Red Component</key>
		<real>0.90196078431372551</real>
	</dict>
	<key>Cursor Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.90196078431372551</real>
		<key>Green Component</key>
		<real>0.90196078431372551</real>
		<key>Red Component</key>
		<real>0.90196078431372551</real>
	</dict>
	<key>Selection Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.35294117647058826</real>
		<key>Green Component</key>
		<real>0.35294117647058826</real>
		<key>Red Component</key>
		<real>0.35294117647058826</real>
	</dict>
</dict>
</plist>`;

describe("parseItermPlist", () => {
	it("extracts color entries from plist XML", () => {
		const result = parseItermPlist(SAMPLE_ITERM);

		expect(result["Ansi 0 Color"]).toBeDefined();
		expect(result["Ansi 1 Color"]).toBeDefined();
		expect(result["Background Color"]).toBeDefined();

		expect(result["Ansi 0 Color"]?.["Red Component"]).toBe("0.0");
		expect(result["Ansi 1 Color"]?.["Red Component"]).toBe("1.0");
		expect(result["Ansi 2 Color"]?.["Green Component"]).toBe("1.0");
	});

	it("returns empty for non-plist content", () => {
		const result = parseItermPlist("not xml at all");
		expect(Object.keys(result)).toHaveLength(0);
	});
});

describe("parseItermTheme", () => {
	it("converts float RGB to hex", () => {
		const result = parseItermTheme(SAMPLE_ITERM, "Test Theme");
		const terminal = result.terminal as Record<string, string>;

		// Ansi 0 = rgb(0,0,0) = #000000
		expect(terminal.black).toBe("#000000");
		// Ansi 1 = rgb(1,0,0) = #ff0000
		expect(terminal.red).toBe("#ff0000");
		// Ansi 2 = rgb(0,1,0) = #00ff00
		expect(terminal.green).toBe("#00ff00");
	});

	it("maps special keys", () => {
		const result = parseItermTheme(SAMPLE_ITERM);
		const terminal = result.terminal as Record<string, string>;

		// Background = rgb(0.118, 0.118, 0.118) ~ #1e1e1e
		expect(terminal.background).toBe("#1e1e1e");
		// Foreground = rgb(0.902, 0.902, 0.902) ~ #e6e6e6
		expect(terminal.foreground).toBe("#e6e6e6");
		expect(terminal.cursor).toBe("#e6e6e6");
		expect(terminal.selectionBackground).toBe("#5a5a5a");
	});

	it("infers dark theme type from dark background", () => {
		const result = parseItermTheme(SAMPLE_ITERM);
		expect(result.type).toBe("dark");
	});

	it("handles P3 color space", () => {
		const p3Plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Ansi 0 Color</key>
	<dict>
		<key>Color Space</key>
		<string>P3</string>
		<key>Blue Component</key>
		<real>0.0</real>
		<key>Green Component</key>
		<real>0.0</real>
		<key>Red Component</key>
		<real>1.0</real>
	</dict>
	<key>Background Color</key>
	<dict>
		<key>Blue Component</key>
		<real>0.0</real>
		<key>Green Component</key>
		<real>0.0</real>
		<key>Red Component</key>
		<real>0.0</real>
	</dict>
</dict>
</plist>`;

		const result = parseItermTheme(p3Plist);
		const terminal = result.terminal as Record<string, string>;

		// P3 pure red should convert to sRGB -- will be slightly different from #ff0000
		// but should be close and valid hex
		expect(terminal.black).toMatch(/^#[0-9a-f]{6}$/);
		expect(terminal.background).toBe("#000000");
	});

	it("uses provided name", () => {
		const result = parseItermTheme(SAMPLE_ITERM, "Custom Name");
		expect(result.name).toBe("Custom Name");
	});
});

// ---------------------------------------------------------------------------
// parseThemeConfigFile: format dispatch
// ---------------------------------------------------------------------------

describe("parseThemeConfigFile (Ghostty format)", () => {
	it("auto-detects and parses Ghostty content", () => {
		const result = parseThemeConfigFile(SAMPLE_GHOSTTY, "Dimmed Monokai");

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.themes).toHaveLength(1);
		expect(result.themes[0]?.id).toBe("dimmed-monokai");
		expect(result.themes[0]?.name).toBe("Dimmed Monokai");
		expect(result.themes[0]?.type).toBe("dark");
		expect(result.themes[0]?.terminal?.background).toBe("#1f1f1f");
		expect(result.themes[0]?.terminal?.red).toBe("#be3f48");
		expect(result.themes[0]?.terminal?.brightWhite).toBe("#fdffb9");
		// UI should be inherited from base dark theme
		expect(result.themes[0]?.ui.background).toBeDefined();
	});

	it("fills in default terminal colors for missing palette entries", () => {
		const sparse = [
			"palette = 0=#111111",
			"background = #1a1a1a",
			"foreground = #dddddd",
		].join("\n");

		const result = parseThemeConfigFile(sparse);
		expect(result.ok).toBe(true);
		if (!result.ok) return;

		// Provided colors should be used
		expect(result.themes[0]?.terminal?.black).toBe("#111111");
		expect(result.themes[0]?.terminal?.background).toBe("#1a1a1a");
		// Missing colors should fall back to defaults
		expect(result.themes[0]?.terminal?.red).toBeDefined();
	});
});

describe("parseThemeConfigFile (iTerm2 format)", () => {
	it("auto-detects and parses iTerm2 plist content", () => {
		const result = parseThemeConfigFile(SAMPLE_ITERM, "Test Theme.itermcolors");

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.themes).toHaveLength(1);
		expect(result.themes[0]?.id).toBe("test-theme");
		expect(result.themes[0]?.name).toBe("Test Theme");
		expect(result.themes[0]?.type).toBe("dark");
		expect(result.themes[0]?.terminal?.black).toBe("#000000");
		expect(result.themes[0]?.terminal?.red).toBe("#ff0000");
		// UI should be inherited from base dark theme
		expect(result.themes[0]?.ui.background).toBeDefined();
	});
});

describe("parseThemeConfigFile (unrecognized)", () => {
	it("returns error for unrecognized content", () => {
		const result = parseThemeConfigFile("just some random text\nwith lines");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain("Unrecognized theme format");
	});
});
