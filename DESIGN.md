# Splendor 3D — Visual Design System

## Visual World
**15th-Century Antwerp & Venice Gem Merchant's Guild Table.**
The interface is not a floating SaaS dashboard over a WebGL canvas; every HUD element behaves like an inlaid brass-and-ebony tabletop fixture, a jeweler's tray, or an illuminated guild charter belonging to the physical table.

## Core Palette (Semantic Tokens)
- `--bg-obsidian` (`#0c1010`): Deep warm-tinted obsidian surrounding the tabletop.
- `--surface-ebony` (`#141918`): Matte lacquered ebony used for docked rails and trays.
- `--surface-walnut` (`#1d1712`): Warm aged walnut surface signaling active turn ownership and charters.
- `--surface-velvet` (`#0f211e`): Recessed emerald-black velvet wells for card pockets and token inlays.
- `--ink-ivory` (`#efe7d6`): Primary warm parchment ink (14.2:1 contrast on ebony).
- `--ink-muted` (`#b5ab96`): Secondary warm-tinted parchment ink (7.6:1 contrast, never cold gray).
- `--accent-brass` (`#c8a45d`): Brushed antique brass for hairline inlays, prestige numerals, and primary craft accents.
- `--accent-emerald` (`#2d8a64`): Affirmation / affordable state.
- `--accent-crimson` (`#c44552`): Excess-token warning / error state.

## Typography
- **Display & Prestige Numerals**: `Cinzel`, `Noto Serif SC`, `Songti SC`, Georgia, serif.
- **UI Body & Micro-Data**: `Noto Sans SC`, system humanist sans, with strict `font-variant-numeric: tabular-nums` on every counter.

## Craft Rules
- Zero nested cards: group data with hairline brass dividers and generous negative space rather than boxes inside boxes.
- Zero neon glow halos: depth comes exclusively from directional shadows and crisp 1px illuminated top bevels.
- Quiet chrome: utility actions live in a single unified top-right instrument rail; the 3D tabletop owns >82% of the viewport.
- No middle-dot metadata strings, no dashed dropzone placeholders, and full `prefers-reduced-motion` support.
