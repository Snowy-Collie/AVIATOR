# Apple Design (`apple-design`) & Emil Kowalski Design Engineering Guidelines
*Distilled from [`emilkowalski/skills`](https://github.com/emilkowalski/skills) (`skills/apple-design/SKILL.md`, `skills/emil-design-eng/SKILL.md`, and `ui-cheatsheet.md`) for the AVIATOR 4D Flight Route & GIS Smart NOTAM System.*

---

## 1. Materials, Depth & Concentric Surfaces
- **Layered Translucent Dark Materials**:
  - Replace flat opaque slate boxes and harsh neon borders with Apple dark vibrancy surfaces: `bg-zinc-900/75 backdrop-blur-2xl saturate-180` (for primary toolbars/sidebars) and `bg-black/60 backdrop-blur-xl` (for floating map HUD pills).
  - **Material Weight Encodes Hierarchy**: Darker, denser materials separate structural regions (sidebars, modals); lighter, elevated materials draw attention to interactive controls (segmented switches, action pills). Never stack two light translucent surfaces directly on top of each other.
- **Specular Hairline Borders & Ambient Shadows**:
  - Use subtle `1px` inner specular borders (`border border-white/[0.08]` or `ring-1 ring-white/[0.08]`) paired with soft multi-layered depth shadows (`shadow-[0_8px_32px_rgba(0,0,0,0.45)]`).
- **Concentric Border Radii**:
  - Outer container radius MUST equal inner item radius + padding ($\text{R}_{\text{outer}} = \text{R}_{\text{inner}} + \text{padding}$). For example, a card with `rounded-2xl` (`16px`) and `p-3` (`12px`) uses `rounded-lg` (`8px`) or `rounded-xl` (`12px`) for inner banners and code blocks so curves stay optically parallel.

---

## 2. Typography & Numeric Precision (`tabular-nums`)
- **System Font Stack**:
  - UI & Display: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", system-ui, sans-serif`.
  - Monospace Telemetry & Raw NOTAMs: `"SF Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`.
- **Size-Specific Tracking & Leading**:
  - Large display headings (`>24px`) use tighter negative tracking (`tracking-[-0.025em]` to `tracking-[-0.03em]`) and tight leading (`leading-[1.1]`).
  - Dense avionics labels and micro-badges (`10px–11px`) use slight positive tracking (`tracking-[0.04em]`).
  - Body copy is capped around `65ch` for effortless scanning.
- **Strict `tabular-nums` Discipline**:
  - Every coordinate (`34°26.1'N`), Flight Level (`FL350`), distance (`389 NM`), percentage (`92.08%`), and UTC timestamp (`22:50Z`) MUST apply `tabular-nums` (`font-variant-numeric: tabular-nums`) so numbers never jitter or shift layout across rows.

---

## 3. Restrained Color & Tactile Segmented Controls
- **Calm Chrome, High-Signal Semantics**:
  - Structural UI chrome remains neutral (`zinc-950`, `zinc-900`, `white/[0.06]`, `zinc-400` secondary text).
  - High-saturation colors are reserved exclusively for semantic aviation statuses (Apple Dark Mode HIG palette):
    - **CRITICAL (`#FF453A`)**: Closed runways, CAT-2/3 approach downgrades, active firing zones in path.
    - **WARNING (`#FF9F0A`)**: Active taxiway closures, EDCT flow control, parallel runway maintenance, gust/TSRA risks.
    - **SAFE / ACTIVE (`#30D158`)**: Planned open departure/landing runways (`RWY 24L`), active 4D filter state.
    - **INFO / SYSTEM (`#0A84FF` / `#64D2FF`)**: 4D trajectory, waypoint telemetry, informational NOTAMs.
- **iPadOS Segmented Controls**:
  - Replace loud, competing header buttons with recessed iPadOS segmented tracks (`bg-white/[0.06] p-1 rounded-full border border-white/[0.08]`) and elevated active pills (`bg-zinc-800 text-white shadow-sm`).

---

## 4. Fluid Motion, Spring Physics & Micro-Interactions
- **Kill Latency — Respond on Pointer-Down**:
  - Interactive buttons, camera pills, and NOTAM cards must respond immediately on press with `active:scale-[0.97]` or `active:scale-[0.98]`.
- **Natural Custom Easings (Never `ease-in` or `transition: all`)**:
  - Use custom deceleration curves (`cubic-bezier(0.22, 1, 0.36, 1)`) with crisp durations (`150ms–220ms`) on explicit properties (`transition-[transform,opacity,background-color,border-color]`).
  - Modals and sheets materialize from `scale(0.96)` and `opacity: 0` (never `scale(0)`).
- **Accessibility (`prefers-reduced-motion`)**:
  - Respect `prefers-reduced-motion: reduce` by falling back to gentle opacity cross-fades.
