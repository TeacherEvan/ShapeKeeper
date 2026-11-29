# ShapeKeeper — Expanded Visual Blueprints & UX/UI Implementation Specification

**Version:** 3.0  
**Prepared:** 28 November 2026  
**Product:** [ShapeKeeper](https://shape-keeper.vercel.app/)  
**Repository:** [TeacherEvan/ShapeKeeper](https://github.com/TeacherEvan/ShapeKeeper)  
**Document status:** Proposed design handoff; implementation requires team approval  
**Scope:** Visual design, interaction design, responsive behaviour, component states, accessibility, and visual QA

---

## 0. How to use this document

This is an expanded design specification, not a proposal to replace the game engine or rewrite the application. It describes the intended experience, the layout of each major screen, the behaviour of its controls, and the acceptance criteria that should be met before a visual change is considered complete.

The document deliberately distinguishes three categories:

- **Existing product behaviour** — confirmed from the repository's current documentation and source structure.
- **Design direction** — a recommendation for how an existing capability should be presented.
- **Validation item** — a behaviour or implementation detail that must be checked against the current deployed build before a developer changes it.

### Primary design rule

> The game board and the player's next decision are always more important than decoration.

### What this document is not

- It is not a new game design or a change to scoring rules.
- It is not authority to change Convex schemas, mutations, multiplayer ownership, save payloads, or replay formats.
- It is not a payment-provider integration specification. Donation presentation is covered, but payment provider selection, verification, and settlement need their own technical decision record.
- It is not a claim that every proposed visual state already exists in production.

---

# 1. Product baseline and design constraints

## 1.1 Product model confirmed in the repository

ShapeKeeper is a browser-based territory-capture game inspired by Dots and Boxes. The current repository describes:

- A 100-level campaign organised into five progression bands.
- Local two-player hot-seat play, AI play, and a four-step guided tutorial.
- Online rooms supporting 2–6 players, with a lobby browser, invite links, room codes, ready checks, and automatic reconnection recovery.
- Multiple board sizes for local and online play: 5×5, 10×10, 20×20, and 30×30 dot presets.
- Campaign boards that scale from small warm-up boards to a 10×15 finale.
- Bonus turns for completing squares; campaign draws count as wins.
- Hidden mines on campaign levels 15 and above, square multipliers, and a multiplayer opponent-tap mechanic.
- A turn countdown (“Lava Timer”) with a random-line fallback on timeout.
- Undo/redo, local save/load, replay step controls, sound controls, achievements, and sprite collectibles.
- A swipeable home pager with a central menu and sprite playground experiences on the side pages.
- Cosmic Void and Dawn themes, with a celestially styled home stage and a custom Canvas 2D game board.
- An optional donation prompt; the current repository states that donations do not unlock gameplay advantages.

This inventory matters because the design must give these systems a coherent place in the interface. The game should not be flattened into a generic “menu → board → win” template.

## 1.2 Existing technical structure to preserve

The repository currently uses a static HTML shell, vanilla ES modules, Canvas 2D rendering, Web Audio, and a Convex real-time backend. The `index.html` shell contains the main menu, setup, levels, lobby, lobby browser, game, winner, and donation-prompt containers.

The game board is a `<canvas id="gameCanvas">`, not a DOM grid of individual square components. The blueprint therefore treats the canvas as the rendered play surface and the surrounding HTML as the accessible HUD and controls. Keyboard access is provided through the game's accessible-grid navigation implementation.

Existing CSS is modular. The entry stylesheet imports the base/menu/game/interactions/overlay/achievement/tutorial/blueprint/donation/control/menu-redesign layers, with `cosmic-identity.css` loaded last as the authoritative identity-token layer. The visual refresh should extend the existing system rather than create a competing second token system.

### Locked or high-risk contracts

Preserve unless a separate engineering change is approved:

- Existing element IDs and `data-testid` hooks used by application code and Playwright tests.
- Existing button labels and accessible names when exact-label tests depend on them.
- `data-level`, level state classes, and level-tier metadata used by the campaign controller and tests.
- Canvas ownership, renderer lifecycle, board coordinate calculations, and game-state ownership.
- Convex room/game contracts, server-authoritative moves, player identity, turn ownership, and reconnection flow.
- Local save/load format and replay event format.
- Existing theme storage key and theme-change event behaviour.
- Existing CSP and external-script/SRI assumptions.

**Implementation principle:** visual refactoring may alter layout and CSS. It must not silently change gameplay semantics or backend contracts.

## 1.3 Known validation items from the codebase

These are not reasons to stop design work; they are reasons to coordinate design and engineering carefully.

1. **Local turn timer controls:** the current setup markup contains both a preset timer selector and a numeric “Allowed Time” input. A repository audit dated 27 November 2026 also records a permanently hidden local timer section and a failing timer E2E test. The design should converge on one clearly labelled, canonical control after the team verifies the current branch and test state.
2. **Lobby timer consistency:** the lobby UI should expose only supported timer presets and explain the timeout fallback in plain language. Do not design an arbitrary free-number input unless the server contract is changed and tested separately.
3. **Large-board layout:** the repository audit reported footer overlap on the campaign 10×15 finale at a short desktop viewport. The game layout needs explicit short-viewport and large-board tests.
4. **Six-player presentation:** the README promises 2–6-player online play. The HUD and result layout must therefore be designed for six scorecards, not just a two-player screenshot.
5. **Keyboard focus on the canvas:** preserve a clearly visible focus indicator when the keyboard user navigates dots. A visually attractive focus ring that is not shown in the rendered board is still a usability failure.
6. **Reduced-motion and hidden-page lifecycle:** the audit reported animation work continuing on hidden screens and some motion continuing under reduced-motion settings. Decorative animation must be lifecycle-aware, not merely visually subtle.
7. **Donation destination:** the current `DONATION_URL` fallback points to the local donation page. The existing donation page explains that support options are coming soon; it is not a live payment checkout. Do not present a successful payment state until a real provider flow and server-side confirmation are implemented.

The 27 November audit is a dated source artefact, not proof that every listed defect remains in the latest deployment. Re-run the relevant tests before opening implementation tickets.

---

# 2. Design vision and experience principles

## 2.1 Positioning

**ShapeKeeper should feel like a crafted celestial strategy table:** atmospheric and characterful outside a match, precise and calm while the player is thinking, and rewarding when a move changes the board.

The interface should combine:

- The drama of the existing celestial brand art.
- The tactility of a machined game table and luminous line work.
- The clarity of a modern strategy-game HUD.
- The warmth of a collectable-driven campaign.

Avoid turning every control into a glowing object. Glow is a scarce visual resource: reserve it for active, selected, urgent, or newly earned states.

## 2.2 Five principles

### A. Board-first
During a match, the board owns the largest and clearest visual region. The score, turn indicator, timer, and controls are supporting information.

### B. The next action is obvious
Every screen has one primary action. Secondary actions are visually quieter. Destructive actions such as Exit or Leave Room are separated from progress actions.

### C. Explain unusual mechanics before they punish the player
Mines, multipliers, the bonus-turn rule, the opponent-tap mechanic, and timeout random-line fallback must be explained at the point where they become relevant.

### D. One system, two themes
Cosmic Void and Dawn use the same spacing, component anatomy, states, and interactions. Only theme tokens and a small number of theme-specific effects change.

### E. Accessibility is structural
Keyboard, screen-reader, reduced-motion, high-contrast, and touch behaviour are part of each component's definition, not a QA patch at the end.

## 2.3 Experience goals

| Goal | Player question the interface should answer | Primary measure |
|---|---|---|
| Fast first match | “Where do I start?” | Time from landing to first move |
| Understand the rules | “What does this special tile or timer do?” | Tutorial completion and rule-related exits |
| Confident multiplayer | “Who is here, whose turn is it, and am I connected?” | Lobby start and reconnect success |
| Satisfying progression | “What did I earn, and what should I play next?” | Level starts and repeat sessions |
| Safe support flow | “Is this optional, what amount am I paying, and did it work?” | Verified payment completion and support-flow abandonment |

Do not invent target percentages until a reliable baseline exists.

---

# 3. Information architecture and primary user journeys

## 3.1 Recommended information architecture

```text
SHAPEKEEPER
│
├── HOME PAGER
│   ├── Sprite Playground — left
│   ├── Main Menu — centre
│   └── Sprite Playground — right
│       ├── Pager navigation / return to menu
│       └── Theme toggle
│
├── CAMPAIGN
│   ├── Progress summary
│   ├── Five progression tiers
│   ├── Level detail / pre-flight briefing
│   ├── Active campaign match
│   └── Result / next level / retry
│
├── LOCAL PLAY
│   ├── Mode and opponent
│   ├── Board size
│   ├── Player colours
│   ├── Tutorial setting
│   ├── Turn timer
│   └── Load saved game
│
├── ONLINE PLAY
│   ├── Create room
│   ├── Browse open rooms
│   ├── Join by invite link / code
│   ├── Passcode entry when required
│   ├── Waiting room / ready state
│   └── Active multiplayer match
│
├── SHARED MATCH EXPERIENCE
│   ├── Loading / sync recovery
│   ├── Board and score HUD
│   ├── Tutorial overlay
│   ├── Controls / replay / save
│   ├── Achievements
│   ├── Game-over / result
│   └── Rematch / next level / exit
│
└── SUPPORT
    ├── Optional donation prompt
    ├── Donation information and amount selection
    ├── Hosted provider checkout
    └── Pending / success / failed return state
```

## 3.2 Journey A — New player starts a campaign level

```text
Landing on ShapeKeeper
    ↓
Understand the game identity and available play modes
    ↓
Choose “LET'S GO!”
    ↓
See progress, sprite count, timer and tier structure
    ↓
Choose the current or another available level
    ↓
Read level briefing (board size, mines, timer, special rule)
    ↓
Start match
    ↓
Make first move with clear current-turn feedback
    ↓
Complete the board
    ↓
Review score, reward and next action
```

The new-player path should not require the player to understand every mechanic before the first move. The first few levels should teach core line/square behaviour; later briefings should surface special mechanics before play.

## 3.3 Journey B — Player joins a room from an invite

```text
Open invite link
    ↓
Resolve room code and current room availability
    ↓
If needed: request display name / passcode
    ↓
Show room identity, host, board size, timer, occupancy
    ↓
Join room
    ↓
Show waiting room with player list and ready states
    ↓
Player selects READY
    ↓
Host starts when requirements are met
    ↓
Loading / sync status
    ↓
Active match
```

If a room is private or a passcode is required, show an actual passcode-entry state. Do not strand the player on a generic error toast with no recovery action.

## 3.4 Journey C — Local play / tutorial

```text
Home → LOCAL PLAY
    ↓
Choose Local Player or AI Opponent
    ↓
Choose board size and player colours
    ↓
Choose tutorial on/off
    ↓
Choose one canonical turn-time preset
    ↓
Start game
    ↓
Optional four-step tutorial
    ↓
Match
```

When AI is selected, reveal AI difficulty. When hot-seat two-player mode is selected, hide or disable AI-only controls and explain why. When Tutorial is enabled, preserve the four-step guided sequence and make Skip / Exit options available.

## 3.5 Journey D — Optional contribution

```text
Post-level prompt (dismissible)
    ↓
Player chooses “Sure”
    ↓
Support information page
    ↓
Choose contribution amount / custom amount if supported
    ↓
Continue to named payment provider's hosted checkout
    ↓
Return to ShapeKeeper
    ↓
Show Pending until server verification is complete
    ↓
Show Confirmed or Failed with transaction reference / retry guidance
```

The support path must not gate play, levels, multiplayer, cosmetics, scores, or queue priority. A donation is not a purchase of an entitlement.

---

# 4. Brand and visual design system

## 4.1 Preserve the current identity

Use the existing brand mark / plate artwork, split ShapeKeeper wordmark, Oxanium / Space Grotesk / Space Mono type system, radial nebula depth, solar-gold and cobalt accents, and the faceted relic board language.

The current identity tokens in `styles/cosmic-identity.css` are the baseline. Do not reintroduce the older rainbow or blueprint palettes as a competing active theme. Do not add grid-line wallpaper to screen backgrounds; the existing design direction explicitly favours radial nebula washes without background gridlines.

## 4.2 Current theme palette reference

The following values are present in the current identity stylesheet. They are references, not a request to hard-code raw hex values into individual components.

| Token | Cosmic Void (`data-theme="dark"`) | Dawn (`data-theme="light"`) | Use |
|---|---|---|---|
| `--bg-primary` | `#0b0e14` | `#f7f4ec` | Main screen background |
| `--bg-secondary` | `#131822` | `#ede8dc` | Secondary surface |
| `--bg-tertiary` | `#1c2432` | `#e0d9c8` | Raised / selected surface |
| `--bg-elevated` | `#151b26` | `#ffffff` | Cards and controls |
| `--text-primary` | `#f6f3eb` | `#141821` | Main text |
| `--text-secondary` | `#b9c2d1` | `#434b5c` | Supporting text |
| `--text-tertiary` | `#8491a6` | `#596275` | Muted labels |
| `--accent-primary` | `#f5b727` | `#8c5500` | Primary action / focus / campaign emphasis |
| `--accent-secondary` | `#5c9bff` | `#1d4ed8` | Secondary action / information |
| `--accent-success` | `#34d399` | `#047857` | Ready / verified / completed states |
| `--accent-warning` | `#f5b727` | `#92400e` | Time warning / caution |
| `--accent-danger` | `#ff6b7a` | `#be123c` | Error / destructive state |
| `--border-color` | `#283347` | `#d6cebc` | Default border |
| `--border-strong` | `#3c4d69` | `#b8ae98` | Emphasized border |

### Palette rules

- Use `--accent-primary` for one primary action or one important active state per region, not every button.
- Use `--accent-secondary` for supporting actions, links, selected informational states, and secondary game identity accents.
- Use success only for genuine positive states (Ready, saved, payment verified, achievement earned).
- Use warning for urgency, such as timer low; do not use it as an all-purpose highlight.
- Use danger for failed, destructive, or penalty states. Mines should be identifiable with icon + label + colour, never red alone.
- Check contrast for text, icons, borders, focus rings, and canvas markers in both themes.

## 4.3 Typography

| Role | Typeface | Recommended treatment |
|---|---|---|
| Brand / display | Oxanium | Short uppercase headings, tier names, result headlines |
| Interface / body | Space Grotesk | Labels, descriptions, instructions, player names |
| Telemetry | Space Mono | Scores, timers, room codes, level numbers, transaction references |

Use tabular numerals for scores and timers so the layout does not jump as values change. Use sentence case for instructions and error messages. Reserve all-caps and wide tracking for short decorative eyebrows only.

## 4.4 Spacing and sizing scale (proposed)

Use a consistent 4 px base rhythm. These are recommended design tokens to formalise in the existing CSS layer, not values confirmed as globally implemented today.

| Token | Value | Typical use |
|---|---:|---|
| `space-1` | 4 px | Icon / label gap |
| `space-2` | 8 px | Tight component spacing |
| `space-3` | 12 px | Control groups |
| `space-4` | 16 px | Card padding on compact screens |
| `space-5` | 20 px | Card padding / section gap |
| `space-6` | 24 px | Main section separation |
| `space-8` | 32 px | Screen regions |
| `space-10` | 40 px | Large desktop separation |
| `space-12` | 48 px | Hero and chapter separation |

## 4.5 Shape, border, elevation

- Use rounded, machined panels rather than soft, generic pill-card layouts everywhere.
- Use large radii for hero and modal surfaces; medium radii for settings cards; full pills only for compact status chips and badges.
- Keep a restrained top-edge specular highlight where it supports the material language.
- Use one clear elevation step between background, card and modal.
- Avoid heavy blur behind dense text or board content.
- Avoid stacking glow, shadow, gradient and border effects on every component.

## 4.6 Iconography and labels

Use one coherent icon family. Icons that represent states must have accompanying text or an accessible name. Emoji may remain as personality details in selected contexts, but should not be the only indicator for mines, achievements, connection state, or payment status.

---

# 5. Global screen frame and navigation blueprint

## 5.1 App shell

The application should feel like one continuous game world, but each screen must have a predictable content boundary.

```text
┌──────────────────────────────────────────────────────────────┐
│ GLOBAL SCREEN                                                 │
│                                                              │
│  Screen-specific header / back / theme / settings            │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ Main content area                                      │  │
│  │                                                        │  │
│  │ Screen-specific content                                │  │
│  │                                                        │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
│  Screen-specific footer / persistent primary action         │
└──────────────────────────────────────────────────────────────┘
```

## 5.2 Navigation rules

- Provide a clear route back to the menu on every non-match screen.
- On an active match, Exit must be visually distinct from ordinary navigation and must use an appropriate confirmation when abandoning an unsaved local match.
- The active theme toggle is available on the main menu. Decide whether it should also be available in Settings or match options; avoid adding duplicate toggles to every panel.
- The home pager's side pages must remain discoverable without relying exclusively on swipe gestures.
- The current screen should have a clear heading and meaningful document title / accessible name.
- Avoid nested modal-on-modal flows.

## 5.3 Persistent vs transient controls

| Control | Recommended visibility |
|---|---|
| Current screen title / heading | Persistent |
| Primary screen action | Persistent |
| Current player and score | Persistent during match |
| Turn timer | Persistent when enabled |
| Connection status | Persistent while online and during recovery |
| Undo / redo / save / replay | Match controls; grouped in footer or drawer |
| Achievements list | Expandable panel |
| Tutorial guidance | Only while tutorial is active |
| Donation prompt | Occasional, dismissible, never blocks core flow |

---

# 6. Detailed screen blueprints

The following wireframes describe responsive hierarchy and component placement. They are not final pixel-perfect Figma frames. Exact dimensions must be tuned against the repository screenshots and actual viewport captures.

## 6.1 Screen A — Home / central menu

**Primary job:** communicate the brand and make the first game mode choice immediate.

### Existing elements to retain

- `#welcomeCanvas` atmospheric / welcome canvas.
- Existing brand plate and ShapeKeeper wordmark.
- Main action “LET'S GO!”.
- “CREATE LOBBY” and “JOIN LOBBY”.
- “LOCAL PLAY · 2P & TUTORIAL”.
- Theme toggle.
- Three-position home pager dots.

### Desktop layout (900 px and wider)

```text
┌──────────────────────────────────────────────────────────────────────┐
│                                                        [THEME TOGGLE] │
│                                                                      │
│  ┌───────────────────────────────┐   ┌────────────────────────────┐  │
│  │                               │   │ ◆ CHOOSE YOUR PATH         │  │
│  │       BRAND PLATE / ART       │   │                            │  │
│  │                               │   │ [ LET'S GO! ]              │  │
│  └───────────────────────────────┘   │ Campaign · 100 levels      │  │
│                                      │                            │  │
│  SHAPEKEEPER                         │ [ CREATE LOBBY ]            │  │
│  Created by Teacher Evan             │ Play with friends           │  │
│                                      │                            │  │
│                                      │ [ JOIN LOBBY ]              │  │
│                                      │ Find an open room           │  │
│                                      │                            │  │
│                                      │ [ LOCAL PLAY · 2P & TUTORIAL]│ │
│                                      └────────────────────────────┘  │
│                                                                      │
│                 [ PLAYGROUND ]  ● ━ ●                               │
└──────────────────────────────────────────────────────────────────────┘
```

### Mobile layout (below 900 px)

```text
┌───────────────────────────────┐
│                    [THEME]    │
│                               │
│      BRAND PLATE / ART        │
│                               │
│        SHAPEKEEPER            │
│    Created by Teacher Evan    │
│                               │
│       [ LET'S GO! ]           │
│       [ CREATE LOBBY ]        │
│       [ JOIN LOBBY ]          │
│                               │
│ [ LOCAL PLAY · 2P & TUTORIAL ]│
│                               │
│    ✦ PLAYGROUND · swipe ✦     │
│           ● ━ ○               │
└───────────────────────────────┘
```

### Design direction

- Preserve the existing editorial split on desktop and centred hero stack on mobile.
- Keep the brand plate visually dominant without allowing it to push the primary action below the first viewport on common phones.
- Maintain the existing order and exact accessible labels for the three main CTA buttons.
- Use secondary helper text to explain destination, not to rename the buttons.
- Place local play visibly but make it a tertiary path, consistent with current hierarchy.
- Keep the theme toggle clear of the artwork and browser safe areas.
- On small landscape screens, reduce or hide decorative hero art before hiding game actions.

### Home screen states

| State | Visual behaviour | Required feedback |
|---|---|---|
| Initial load | Stable hero and CTA skeleton or content; avoid layout jump | No blank page while canvas warms up |
| Theme toggle | Palette transitions with no content reflow | Accessible name states destination theme |
| CTA press | Brief tactile response | Correct screen opens; loading only if required |
| Sprite side page active | Side-page indicator and return affordance visible | Hint explains drag / tap interactions |
| Reduced motion | Static or low-motion background | No continuous decorative movement |

### Acceptance criteria

- A first-time user can find Campaign, Create Lobby, Join Lobby and Local Play quickly.
- No CTA overlaps the theme toggle, pager or brand plate at 320–430 px widths.
- Pager controls remain at least 44×44 CSS px.
- Main CTA names and existing test selectors remain unchanged.

## 6.2 Screen B — Home sprite playgrounds (left and right pages)

**Primary job:** provide an optional playful discovery space without obscuring the main route into the game.

The repository describes exact 3D luminous mini-sphere collectibles, flocking / boids movement, filaments, tap ripples, grab-and-fling interaction, hold-to-singularity blooms, and level-100 fireworks.

### Layout concept

```text
┌────────────────────────────────────────────────────────────┐
│ [RETURN TO MENU]                                  [THEME]   │
│                                                            │
│                 SPRITE PLAYGROUND                          │
│                                                            │
│            ·  ○       ✧       ○  ·                          │
│       ○          ○         ○          ○                    │
│              ○       ✦       ○                              │
│       ○          ○         ○          ○                    │
│                                                            │
│      SPRITES COLLECTED: 024 / 300                           │
│                                                            │
│       Drag to move · Tap to ripple · Hold to gather         │
│                                                            │
│                  ○ ━ ● ━ ○                                  │
└────────────────────────────────────────────────────────────┘
```

### Interaction model

- Side-page entry must be available by swipe and visible pager buttons.
- Dragging a sprite should have a responsive, bounded movement / fling response.
- Tapping empty space may trigger a ripple, but must not interfere with navigation.
- Hold-to-singularity needs a clear visual affordance or short contextual instruction.
- The player can return to the central menu with a visible button and the centre pager dot.
- Show sprite count in a stable location; do not put text over the busiest portion of the animation.

### Behaviour and performance requirements

- Stop or substantially pause animation loops when a side page is inactive, the tab is hidden, or reduced motion is enabled.
- Cap particle / sprite count and use deterministic or bounded physics where appropriate.
- Avoid running a full animation engine behind screens where it cannot be seen.
- Re-tint sprite effects when the theme changes; do not leave dark-theme sprite colours on a light backdrop.
- Keep all navigation controls above the canvas and ensure the canvas never intercepts clicks intended for controls.

### Acceptance criteria

- Side pages have a visible purpose and are not perceived as blank screens.
- All playground functions have pointer and touch behaviour that does not block navigation.
- The reduced-motion experience remains understandable and usable.
- The page does not continue expensive animation while off-screen.

## 6.3 Screen C — Campaign / 100-level selection

**Primary job:** show progress, explain the progression structure, and help the player choose the next challenge.

### Existing campaign data to reflect

| Tier | Levels | Board progression | Design identity |
|---|---:|---|---|
| 1 | 1–25 | Warm-up boards; dimensions increase during this band | Learn core rules |
| 2 | 26–50 | 6×8 boards | Larger tactical chains |
| 3 | 51–89 | 8×8 boards | Advanced planning |
| 4 | 90–99 | 10×10 boards | High-density strategy |
| 5 | 100 | 10×15 Grand Finale | Final challenge / special celebration |

The precise board dimension shown for a selected level must come from the existing level configuration function. Do not invent per-level dimensions from the tier label.

### Campaign screen layout

```text
┌──────────────────────────────────────────────────────────────────┐
│ [← MENU]             CAMPAIGN / STAR ATLAS             [HELP]    │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ SPRITES 024     TURN TIMER 17s      PROGRESS 34 / 100      │  │
│  └────────────────────────────────────────────────────────────┘  │
│                                                                  │
│  CHAPTER 01 · FIRST CONSTELLATION                                │
│  Learn the lines. Learn the chains.                               │
│  ─────────────────────────────────────────────────────────────  │
│  [01 ★] [02 ★] [03 ★] [04 ▶] [05 ○] [06 ○]                      │
│  [07 ○] [08 ○] [09 ○] [10 ○] [11 ○] [12 ○]                      │
│                                                                  │
│  CHAPTER 02 · EXPANDING TERRITORY                                │
│  ─────────────────────────────────────────────────────────────  │
│  [26 ○] [27 ○] [28 ○] [29 ○] ...                                 │
│                                                                  │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ SELECTED LEVEL 04                                           │  │
│  │ Board: 4×4 dots     Turn limit: 13s                          │  │
│  │ Special rule: Complete a square to keep your turn           │  │
│  │                                            [ PLAY LEVEL ]    │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

The wireframe is illustrative. The existing implementation generates the levels in a scrollable grid and groups them by five tier headers; the selected-level briefing panel is a proposed enhancement, not a claim that it is currently implemented.

### Level tile anatomy

Each tile should communicate:

1. Level number.
2. Board dimensions.
3. Progress state (completed, current, available, or locked).
4. Mine count when applicable.
5. Optional achievement / perfect-clear marker when the underlying data supports it.

Example:

```text
┌──────────────────┐
│ LEVEL 015        │
│  5 × 5 DOTS      │
│  💣 2 MINES      │
│        ▶         │
└──────────────────┘
```

### State design

| State | Visual treatment | Accessible text |
|---|---|---|
| Completed | Primary-accent border / star marker | “Level 4, completed” |
| Current | Strong secondary marker / clear focus | “Level 5, current level” |
| Available | Standard interactive tile | “Level 6, available” |
| Locked | Muted surface, lock icon, disabled control | “Level 7, locked” |
| Contains mines | Mine icon + count + supporting label | “2 mines” |
| Final level | Distinct finale framing, not flashing | “Level 100, grand finale” |

Do not rely on amber vs blue vs grey alone. Use labels and icons.

### Selected-level briefing

The level briefing should show only information relevant to the selected level:

- Level number and chapter.
- Board dimensions.
- Turn timer.
- Mine count and special rule when applicable.
- Primary Start / Play action.
- Back to level list.

For levels with mines, explain the penalty before starting. For the opponent-tap mechanic, explain it only where multiplayer is active. Avoid flooding early levels with advanced rule text.

### Progress model

- Keep sprites collected, turn timer and overall progress visible in a compact summary band.
- Use exact values from the game state.
- Make progress text explicit (e.g. “34 of 100 open” or “34 of 100 completed” as appropriate; do not conflate open with completed).
- The current implementation's unlocked count may display all levels open in Donation Edition. Make sure the label says “open” rather than implying the player has completed them.
- Maintain the existing five tier sections and campaign auto-scroll, but test scrolling with keyboard and reduced motion.

### Acceptance criteria

- A player can distinguish current, completed, available and locked levels without relying on colour.
- Mine counts are visible before a mined level begins.
- Level dimensions and timer are taken from authoritative game configuration.
- The 100-level list works at 320 px widths, keyboard-only, and at 200% zoom.

## 6.4 Screen D — Local Play setup

**Primary job:** configure a local or AI match without presenting irrelevant or contradictory options.

### Recommended information grouping

1. **Opponent** — Local Player / AI Opponent.
2. **Board** — 5×5, 10×10, 20×20, 30×30 dot presets.
3. **Players** — colours and colour-blind-safe palette.
4. **Tutorial** — guided tutorial on/off.
5. **Turn timer** — Off / 10 s / 15 s / 30 s / 60 s, if that matches the supported server/game contract.
6. **AI difficulty** — Easy / Medium / Hard, only when AI is selected.
7. **Saved match** — Load Saved Game as a secondary action.

### Desktop wireframe

```text
┌──────────────────────────────────────────────────────────────────┐
│ [← BACK]                    LOCAL PLAY                            │
│ Configure a match                                                 │
│                                                                  │
│ ┌────────────────────────────┐  ┌──────────────────────────────┐  │
│ │ 1. OPPONENT                │  │ 2. BOARD                     │  │
│ │ (●) Local player           │  │ [5×5] [10×10] [20×20] [30×30]│  │
│ │ ( ) AI opponent            │  │                              │  │
│ └────────────────────────────┘  └──────────────────────────────┘  │
│                                                                  │
│ ┌────────────────────────────┐  ┌──────────────────────────────┐  │
│ │ 3. PLAYER COLOURS          │  │ 4. TUTORIAL & TIMER           │  │
│ │ Player 1  [colour swatch]  │  │ Guided tutorial [toggle]      │  │
│ │ Player 2  [colour swatch]  │  │ Turn time [15 seconds ▼]      │  │
│ │ [Colour-blind-safe palette]│  │ Timeout explanation           │  │
│ └────────────────────────────┘  └──────────────────────────────┘  │
│                                                                  │
│ ┌────────────────────────────┐                                   │
│ │ AI DIFFICULTY              │                                   │
│ │ [ Easy ▼ ]                 │  Only shown when AI opponent      │
│ └────────────────────────────┘  is selected                      │
│                                                                  │
│ [LOAD SAVED GAME]                       [START GAME →]            │
└──────────────────────────────────────────────────────────────────┘
```

### Mobile wireframe

```text
┌──────────────────────────────┐
│ [← BACK]      LOCAL PLAY      │
│                              │
│ OPPONENT                     │
│ [ LOCAL PLAYER ] [ AI ]      │
│                              │
│ BOARD                        │
│ [5×5] [10×10]                │
│ [20×20] [30×30]              │
│                              │
│ PLAYER COLOURS               │
│ P1 [●]    P2 [●]             │
│ [COLOUR-BLIND-SAFE PALETTE]  │
│                              │
│ TUTORIAL       [ON / OFF]    │
│ TURN TIME      [15s ▼]      │
│ AI DIFFICULTY  [HARD ▼]     │
│                              │
│ [LOAD SAVED GAME]            │
│ [START GAME]                 │
└──────────────────────────────┘
```

### Interaction rules

- Selecting AI reveals the AI difficulty control; selecting Local Player hides it.
- Colour swatches show both a visible colour and player number / shape cue.
- Colour-blind-safe palette is a one-action preset and should be reversible.
- The selected board size has a clear selected state and an accessible pressed/selected state.
- Timer description must say what happens when time expires: a random legal line is selected/drawn, if that remains the approved game rule.
- Loading a saved match is visually secondary to starting a new match.
- The Start Game action is unavailable only when the setup is genuinely invalid; explain the reason.

### Critical validation item: duplicated timer fields

The current HTML includes both `#localTurnTimer` (preset select) and `#localTurnDuration` (numeric seconds input). A previous repository audit recommends a single canonical preset selector and removing or deprecating the duplicate field after checking code references and tests. This blueprint therefore specifies one timer control in the final UI. Do not simply hide one field with CSS while leaving two competing values in the application state.

### Acceptance criteria

- No irrelevant AI control is presented in hot-seat mode.
- One canonical timer value is visible and saved.
- All inputs have persistent labels and helper text where needed.
- Selected options are available to keyboard and screen-reader users.
- The setup fits small mobile viewports without sideways scrolling.

## 6.5 Screen E — Create lobby / waiting room

**Primary job:** let a host configure a room and let every player understand who is connected and what must happen next.

### Existing room concepts

- Board size presets.
- Turn timer presets.
- Player list, up to six players.
- Host badge.
- Display name and player colour.
- Ready state.
- Start Game disabled until the existing server/client readiness requirements are met.
- Room code, optional passcode, and Copy Invite.
- Leave Room.

### Desktop wireframe

```text
┌──────────────────────────────────────────────────────────────────┐
│ [← MENU]                 GAME LOBBY                               │
│                                                                  │
│ ┌────────────────────────────┐  ┌──────────────────────────────┐  │
│ │ ROOM SETTINGS              │  │ PLAYERS  3 / 6               │  │
│ │ Board [10×10 ▼]            │  │                              │  │
│ │ Turn [15 seconds ▼]        │  │ ● Evan       HOST     READY  │  │
│ │                            │  │ ● Player 2           READY  │  │
│ │ YOUR IDENTITY              │  │ ● Player 3           NOT READY│ │
│ │ Name [Your name        ]   │  │                              │  │
│ │ Colour [●]                 │  │ Connection: Connected        │  │
│ └────────────────────────────┘  └──────────────────────────────┘  │
│                                                                  │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ ROOM CODE: K7Q4P2    PASSCODE: —    [COPY INVITE LINK]        │ │
│ └──────────────────────────────────────────────────────────────┘ │
│                                                                  │
│ [LEAVE ROOM]                         [READY] [START GAME]         │
└──────────────────────────────────────────────────────────────────┘
```

### Mobile layout

Stack settings, player roster, invite bar, then actions. Make `READY` and `START GAME` easy to reach. Keep `LEAVE ROOM` visually separated and lower emphasis. If sticky actions are used, they must not cover the last player row or status announcement.

### Player row anatomy

```text
[Player colour + pattern]  Display name  [HOST]  [READY]
```

- Use a 28–32 px colour marker with a secondary pattern or player number.
- Host is a separate badge from Ready.
- Not Ready and Disconnected are different states.
- Do not display a Ready indicator as proof of a live connection.

### Room state table

| State | What the user sees | Available action |
|---|---|---|
| Creating | Loading state on create action | Cancel where safe |
| Waiting for players | Roster and occupancy | Copy Invite, Ready, Leave |
| Ready | Positive status on the player's row | Unready if supported |
| Host can start | Start enabled | Start Game |
| Not enough ready players | Start disabled with reason | Wait / invite / ready |
| Starting | Clear transition and busy state | Prevent duplicate start |
| Connection degraded | Persistent connection warning | Wait / reconnect |
| Reconnecting | Reconnection status and spinner | Keep user in room context |
| Room closed / full | Plain-language explanation | Return to browser / menu |

### Invite behaviour

- Copy Invite Link copies the exact join URL, including room code.
- If a passcode is used, communicate separately how the passcode is shared; do not accidentally append secrets to public URLs unless the product explicitly approves it.
- Show “Copied” only after the clipboard promise resolves.
- Provide a selectable text fallback if clipboard permission is unavailable.

### Acceptance criteria

- Player count and maximum are accurate.
- Host, ready, and connection states are distinguishable.
- The reason Start Game is disabled is discoverable.
- Players can leave without accidentally starting or resetting a room.
- Layout supports two through six player rows without clipping.

## 6.6 Screen F — Open lobby browser / Join Lobby

**Primary job:** help players identify a suitable open room and join without needing a room code.

### Wireframe

```text
┌──────────────────────────────────────────────────────────────┐
│ [← MENU]                   OPEN LOBBIES                       │
│ Pick a room to join — no code needed                          │
│                                                              │
│ YOUR DISPLAY NAME                                            │
│ [ Enter your name                                      ]     │
│                                                              │
│ AVAILABLE ROOMS                          [↻ REFRESH]         │
│ ┌──────────────────────────────────────────────────────────┐ │
│ │ Host / Room     Players      Board      Timer      JOIN  │ │
│ │ Star Keeper     2 / 6         5×5       15s         [→]   │ │
│ │ Moon Table      4 / 6         10×10     Off         [→]   │ │
│ └──────────────────────────────────────────────────────────┘ │
│                                                              │
│ No rooms? Create a new room from the main menu.               │
└──────────────────────────────────────────────────────────────┘
```

### Required states

- Initial loading.
- Populated results.
- No open rooms.
- Refreshing.
- Room became full before join.
- Room no longer exists.
- Join failed / network interruption.
- Join successful → waiting room.

### Design rules

- Keep room details scannable: host/name, occupancy, board size, timer, join button.
- Sort order should be stable and explained if a sort control is introduced.
- Do not make the entire row an ambiguous click target if it also contains controls.
- Empty state should explain how to create a room.
- The display-name field should retain the typed name when a transient join fails.

## 6.7 Screen G — Active match / desktop HUD

**Primary job:** communicate game state without distracting from strategic thinking.

### Layout blueprint

```text
┌─────────────────────────────────────────────────────────────────────┐
│ SHAPEKEEPER                     [CONNECTION: ONLINE]      [EXIT]    │
│                                                                     │
│ ┌───────────────┐  ┌───────────────┐  ... up to 6 players           │
│ │ PLAYER 1      │  │ PLAYER 2      │                                │
│ │ SCORE  012    │  │ SCORE  009    │                                │
│ │ YOUR TURN     │  │ WAITING       │                                │
│ └───────────────┘  └───────────────┘                                │
│                                                                     │
│                    ┌──────────────────────────────┐                 │
│                    │                              │                 │
│                    │        CANVAS BOARD          │                 │
│                    │                              │                 │
│                    │ dots · lines · squares       │                 │
│                    │ mines · multipliers          │                 │
│                    │                              │                 │
│                    └──────────────────────────────┘                 │
│                                                                     │
│             [ LAVA TIMER / TURN TIME REMAINING ]                    │
│                                                                     │
│ [UNDO] [REDO] [SAVE] [◀ STEP] [STEP ▶] [REPLAY] [SOUND] [MORE]      │
│ ACHIEVEMENTS  0 / N                                                │
└─────────────────────────────────────────────────────────────────────┘
```

### HUD hierarchy

1. **Current turn:** always visible and explicit (“Your turn”, “Player 2's turn”, etc.).
2. **Scores:** large enough to scan, tabular numerals, stable width.
3. **Player identity:** name + player colour/pattern + status.
4. **Board:** largest central region.
5. **Timer:** visible when enabled; show normal / warning / critical states.
6. **Connection:** visible in online matches only; do not confuse connection with whose turn it is.
7. **Tools:** Undo, Redo, Save, Replay controls, Sound, Populate, Achievements as supported by mode.

### 2–6 player score layout

- Two players: two wide cards.
- Three or four players: compact row or two-row arrangement above the board.
- Five or six players: dense but readable roster strip; avoid forcing six large cards to consume the board's vertical space.
- Current turn receives a border plus icon/text label, not just a glow.
- Winner / leader / current player are distinct concepts; do not use the same visual marker for all three.
- Scores should update with restrained movement and no horizontal layout shift.

### Board surface visual language

Preserve the existing custom faceted relic board:

- Chamfered tabletop bezel and corner brackets.
- Recessed inner basin.
- Distinct dots / pegs with generous visual separation.
- Drawn lines as player-coloured luminous filaments.
- Claimed squares with owner medallion or equivalent visual identity.
- Carefully layered selection reticle and hover preview.
- Clear visual differentiation between ordinary and ghost/preview lines.

The board should be visually rich but mechanically exact. The hit-test geometry and canvas coordinate mapping must remain independent of glow and stroke effects.

### Board state visual specification

| State | Visual | Feedback |
|---|---|---|
| Unclaimed dot | Clear machined peg | Pointer / keyboard focus is visible |
| Focused dot | High-contrast ring / reticle | Keyboard focus is distinct from hover |
| Selected start dot | Strong, stable selection ring | “Start point selected” announcement when appropriate |
| Legal adjacent target | Subtle preview | Does not look like a completed line |
| Drawn line | Player-coloured filament | Short draw animation; no persistent pulse that distracts |
| Invalid move | Short local flash / message | Explain why if the reason is not obvious |
| Claimed square | Coloured tile with owner label/mark | Score update and bonus-turn feedback |
| Hidden mine | Not revealed before game logic reveals it | No misleading decorative clue |
| Revealed mine | Icon + text/shape + penalty explanation | Announce penalty once; don't rely on red alone |
| Multiplier unrevealed | Mystery / reveal treatment | Clear tap affordance if the player can interact |
| Multiplier revealed | Explicit multiplier value | Score change communicated clearly |
| Opponent tap window | Distinct hand / contest indicator | Explain what the tap does before first use |
| Ghost / suggested line | Dashed or translucent preview | Never confused with a committed line |

### Timer visual states

| Time state | Recommendation |
|---|---|
| Off | No empty timer placeholder; show no-limit status only in setup / rules |
| Normal | Calm numeric countdown and stable ring/gauge |
| Warning | Visual emphasis and optional sound cue |
| Critical | Stronger contrast; avoid rapid flashing |
| Expired / fallback | State what happened (“Time expired — a random legal line was drawn”) |

Do not use animation alone to indicate the timer. The numeric time must remain readable. Avoid strobing, rapid colour cycling or continuous screen shake.

### Controls grouping

The current product has a footer with undo, redo, save, replay back/forward/restart, sound, populate, and an achievements details panel. The blueprint recommends:

- Keep the most-used actions available in a compact toolbar.
- Group replay step controls together.
- Put less frequent or mode-specific actions in a More / Controls drawer if the screen becomes crowded.
- Hide or disable controls that are not valid for the current mode, and state why when confusion is likely.
- Do not move the toolbar over the board at short heights.
- Keep Achievements as a separate disclosure panel, not embedded in the same button cluster as move controls.

### Active match mobile

```text
┌──────────────────────────────┐
│ SHAPEKEEPER       [ONLINE]   │
│                        [×]   │
│                              │
│ P1 012  YOUR TURN             │
│ P2 009  WAITING               │
│                              │
│          00:12                │
│       TURN TIMER              │
│                              │
│   ┌──────────────────────┐   │
│   │                      │   │
│   │     CANVAS BOARD     │   │
│   │                      │   │
│   └──────────────────────┘   │
│                              │
│ [UNDO] [REDO] [SAVE]         │
│ [REPLAY] [SOUND] [MORE]      │
│                              │
└──────────────────────────────┘
```

### Mobile rules

- Board canvas scales to the available area while retaining the board's aspect ratio and readable dot spacing.
- Do not allow a large board to render beneath the footer or clip its final rows.
- Prefer a compact header, but never sacrifice current-turn clarity.
- Use an expandable controls drawer for less frequent actions.
- Keep the most-used actions on screen where possible.
- Provide tap-to-select / tap-to-connect as an alternative to drag.
- Use browser-safe-area insets and dynamic viewport units.
- Avoid accidentally capturing scroll gestures as board drags.
- Test large campaign boards in short landscape and portrait layouts.

### Loading and recovery states

The existing game markup includes a loading skeleton / status area and Retry Sync / Leave Match actions. Treat this as a first-class designed state:

```text
┌───────────────────────────────────────────┐
│              CONNECTING MATCH             │
│                                           │
│      Waiting for authoritative board      │
│      state from the game server.           │
│                                           │
│            [ RETRY SYNC ]                  │
│            [ LEAVE MATCH ]                 │
└───────────────────────────────────────────┘
```

- Use plain, accurate status copy.
- Do not show a spinner without an explanation.
- Do not enable move controls until the authoritative game state is ready.
- When reconnecting, preserve room context and show whether the last known state is still being restored.
- A retry button must not create duplicate subscriptions or duplicate start requests.

### Acceptance criteria

- Current turn and score remain readable for 2–6 players.
- Board hit targets remain accurate at all supported board sizes.
- Footer never overlaps the board at the tested short desktop/mobile viewports.
- Timer, connection state, and player readiness are different signals.
- Every board action remains available to keyboard users.

## 6.8 Screen H — Guided tutorial overlay

**Primary job:** teach one rule at a time without blocking the board unnecessarily.

### Overlay anatomy

```text
┌────────────────────────────────────────────────────┐
│ STEP 2 OF 4                                         │
│ COMPLETE A SQUARE                                   │
│ Draw the final side to claim this box and keep      │
│ your turn.                                          │
│                                                    │
│ [CONTINUE]      [SKIP TUTORIAL]      [EXIT TUTORIAL]│
└────────────────────────────────────────────────────┘
```

### Behaviour

- Keep tutorial copy short and action-oriented.
- Highlight the relevant board region without obscuring it.
- The primary tutorial action should be Continue only when a step is complete or the step explicitly asks the player to continue.
- Skip Tutorial and Exit Tutorial should be distinguishable: skip the lesson but continue playing; exit tutorial according to existing app behaviour.
- Announce step changes politely to screen readers.
- Maintain focus inside the overlay when it acts as a modal; restore focus to the board when it closes.

### Acceptance criteria

- Player can complete all four steps with pointer, touch and keyboard.
- Tutorial overlay never covers the only relevant board target.
- Copy matches the actual game rule for the step.

## 6.9 Screen I — Game-over splash / result

**Primary job:** explain the outcome and give the player a meaningful next step.

There are two result contexts: a time/level failure overlay during play, and the dedicated Winner Screen. Make their responsibilities consistent instead of showing two overlapping layers that repeat the same message.

### Result hierarchy

1. Outcome headline (Victory / Defeat / Draw / Level Failed / Level Complete).
2. Final score comparison for every participant.
3. Specific reason if the level failed (for example, time expired).
4. Reward / achievement details when awarded.
5. Primary next action (Next Level or Play Again, depending on mode).
6. Secondary actions (Review Match, Levels Grid, Main Menu).

### Wireframe

```text
┌──────────────────────────────────────────────────────────────┐
│                          ✦ VICTORY ✦                          │
│                                                              │
│                       PLAYER 1 WON                            │
│                                                              │
│          PLAYER 1  018          PLAYER 2  014                 │
│                                                              │
│                   SPRITE +1   [REWARD]                        │
│                 [ACHIEVEMENT CARD]                            │
│                                                              │
│                    [ PLAY AGAIN ]                             │
│                    [ REVIEW MATCH ]                            │
│                    [ LEVELS GRID ]                             │
│                    [ MAIN MENU ]                               │
└──────────────────────────────────────────────────────────────┘
```

### Result variants

- Campaign win / draw-as-win.
- Campaign failure.
- Local two-player result.
- AI result.
- Online match result with 2–6 player ranking.
- Level 100 finale.

Do not use one generic “winner” layout for all modes if the next action differs. Use shared result components with mode-specific action sets.

### Acceptance criteria

- Scores include all players in online matches.
- Draws in campaign are labelled correctly as campaign wins if the game rules still treat ties that way.
- Failure reason is specific and respectful.
- Reward is only shown when it was actually awarded.
- Result actions do not duplicate or contradict the game-over splash.

## 6.10 Screen J — Achievements and collection

**Primary job:** make long-term rewards discoverable without taking space away from the active board.

### Achievements panel

- Keep the current disclosure pattern or replace it with an accessible drawer, but preserve a clear summary count.
- Group earned and locked achievements separately.
- Each entry has a title, one-sentence description, status, and optional earned date if available.
- Do not expose achievement details that are not supported by the current data model.
- Make the empty state encouraging, not punitive.

### Sprite collection

- Show current count and collection cap (the README documents a cap of 300).
- Use stable thumbnails / sprite identifiers where available.
- Do not duplicate the expensive animated playground inside a long inventory list.
- Show which level unlocked a sprite only if the progress data supports that statement.

### Acceptance criteria

- Achievement count matches the source data.
- Keyboard and screen-reader users can open, navigate and close the panel.
- Collection does not make the in-game footer overflow.

## 6.11 Screen K — Donation prompt and support page

**Primary job:** offer a voluntary contribution without breaking the player's flow or creating a misleading payment experience.

### Current state to reflect honestly

The repository's Donation Edition states that all levels and online multiplayer are open and donations do not provide gameplay perks. The existing donation prompt is dismissible and the current support page says options are coming soon. The runtime configuration defaults `DONATION_URL` to the local `donate.html` page. This is not a working hosted payment checkout today.

### Post-level prompt wireframe

```text
┌──────────────────────────────────────────────┐
│                      ❤️                      │
│             SUPPORT SHAPEKEEPER              │
│                                              │
│  Enjoyed the level? A voluntary contribution │
│  helps support continued development.        │
│                                              │
│       [ SURE ]       [ MAYBE LATER ]          │
│                                              │
│       No unlocks. No gameplay advantages.    │
└──────────────────────────────────────────────┘
```

### Support destination wireframe (after provider is selected)

```text
┌──────────────────────────────────────────────┐
│ [← BACK TO GAME]                             │
│                                              │
│             SUPPORT SHAPEKEEPER              │
│                                              │
│  ShapeKeeper is free to play.                 │
│  Choose a voluntary contribution amount.      │
│                                              │
│  [ R20 ]   [ R50 ]   [ R100 ]                 │
│  [ Custom amount, if provider supports it ]   │
│                                              │
│  One-time contribution                       │
│  Currency: ZAR                               │
│                                              │
│        [ CONTINUE TO SECURE CHECKOUT ]        │
│                                              │
│  Payment handled by [provider name].          │
│  No gameplay unlocks or donor-only perks.     │
└──────────────────────────────────────────────┘
```

### Payment status states

| State | User-facing wording | Design treatment |
|---|---|---|
| Not started | “No payment has been started.” | Neutral |
| Redirecting | “Opening secure checkout…” | Loading |
| Pending verification | “We’re confirming your contribution.” | Informational; do not claim success |
| Confirmed | “Thank you. Your contribution is confirmed.” | Success + provider reference |
| Failed | “The payment was not completed.” | Error + retry / return |
| Cancelled | “Checkout was cancelled. No contribution was confirmed.” | Neutral |
| Verification delayed | “Confirmation is taking longer than expected. You can safely return later.” | Warning / pending |

The browser return URL alone is never proof of payment. The final success state must be based on provider verification or a trusted webhook processed server-side. Never show secrets or private credentials in client-side UI.

### Acceptance criteria

- Donation remains optional and dismissible.
- The support page never suggests that a contribution unlocks levels or provides an advantage.
- Amount, currency, one-time / recurring nature, provider identity, and fees are clear before handoff where applicable.
- Pending is not shown as Confirmed.
- A player can return to the game without losing campaign progress.

---

# 7. Component specification and state matrix

The component system should be formalised before the detailed screens are polished. Shared patterns reduce inconsistent one-off styling and make both themes easier to maintain.

## 7.1 Core components

| Component | Anatomy | Required states |
|---|---|---|
| Primary CTA | Label, optional icon, optional helper line | Default, hover, focus, pressed, loading, disabled |
| Secondary CTA | Label, optional icon | Default, hover, focus, pressed, disabled |
| Destructive action | Clear destructive label | Default, focus, confirmation, disabled |
| Icon button | Icon + accessible name | Default, hover, focus, pressed, disabled, tooltip |
| Setting card | Heading, control, helper copy | Default, selected, disabled, validation error |
| Segmented selector | Options with selected state | Default, selected, focus, disabled |
| Player card | Player marker, name, score, state | Active turn, waiting, ready, disconnected, winner |
| Score readout | Label + tabular number | Normal, changed, tied, leading |
| Timer gauge | Numeric time + visual progress | Off, normal, warning, critical, expired |
| Level tile | Number, board dimensions, mine count, status | Completed, current, available, locked, mine-bearing, finale |
| Lobby row | Host/room, occupancy, settings, join | Available, full, starting, unavailable |
| Status banner | Icon, title, description, optional action | Info, success, warning, error, pending |
| Toast | Short message | Success, info, warning, error, copied |
| Modal | Title, content, actions | Open, closing, focus-trapped, loading, error |
| Drawer | Heading, close action, scroll content | Open, closed, focus-managed |
| Board marker | Dot/line/square indicator | Idle, hovered, focused, selected, committed, claimed |
| Theme switch | State icon and label | Dawn selected, Void selected, focus, pressed |
| Payment panel | Amount, currency, provider, action | Ready, redirecting, pending, confirmed, failed |

## 7.2 Button hierarchy

**Primary:** one per card / modal / screen region. Gold primary is reserved for the next important action.

**Secondary:** useful supporting action (Create Lobby, Join Lobby, Review Match, Load Saved Game, etc.). Cobalt or outlined treatment is appropriate, depending on the screen.

**Tertiary:** low-risk navigation or information (Back, Help, Maybe Later).

**Destructive:** Leave Room, Exit Match, Delete / Reset (if present). Red treatment should be restrained and never used on routine actions.

## 7.3 Form control rules

- Always provide persistent labels; placeholders are examples, not labels.
- Associate help text with the control.
- Show validation next to the relevant field.
- Do not clear the user's input after an unrelated network error.
- Use native controls where they remain accessible and visually consistent; custom controls must reproduce keyboard and screen-reader semantics.
- Avoid numeric entry for a fixed preset list.

## 7.4 Responsive component anatomy

- Cards collapse vertically, but the primary action stays visible.
- Labels should wrap; controls must not force horizontal scrolling.
- Room codes and names should wrap or truncate with a way to inspect the full value.
- Player lists must remain readable with long names and six players.
- Modal content should scroll internally only when necessary; the close/primary actions must remain reachable.

---

# 8. Responsive layout specification

These are target design ranges. The existing CSS breakpoints should be reviewed before adding new ones; consolidate rather than accumulate nearly identical media queries.

| Viewport class | Width | Main layout | Main risks |
|---|---:|---|---|
| Small phone | 320–374 px | Single column; compact cards | CTA overlap, text wrapping, minimum targets |
| Standard phone | 375–430 px | Single column; board-first match | Footer height, safe-area, touch hit testing |
| Large phone | 431–767 px | Single column with wider setting cards | Unbalanced whitespace / overwide controls |
| Tablet portrait | 768–899 px | Hybrid; two-column settings where useful | Board vertical space |
| Small desktop | 900–1199 px | Editorial home; centred match board | Height-constrained layouts |
| Desktop | 1200–1439 px | Full panels and toolbars | Over-expansive content width |
| Wide desktop | 1440 px+ | Constrained max-width composition | Scanning distance, stretched panels |

## 8.1 Layout rules

- Use CSS Grid / Flexbox and fluid constraints (`min()`, `max()`, `clamp()`) rather than fixed pixel widths for screen composition.
- Use dynamic viewport units and safe-area insets for mobile browser chrome.
- Do not assume that a 1280 px desktop has 800 px of vertical space. Test short laptop / browser windows.
- Use `overflow-x: hidden` only when it does not conceal meaningful controls or content; fix the offending width rather than hiding it.
- On scrollable screens, preserve the heading and return action in the visible content flow.
- Ensure the home pager and its controls are not obscured by the bottom safe area.

## 8.2 Board scaling rules

- Preserve logical board coordinates separately from CSS pixels.
- Board canvas must be sized using the actual container's available width and height after accounting for header, timer and footer.
- The board's bottom edge must remain above the footer; do not compensate by drawing beneath it.
- Clamp device pixel ratio consistently with the renderer's current performance strategy.
- Avoid shrinking dot hit targets below the usable minimum just to fit a large board; use a board zoom / pan strategy only if the game design and input system support it.
- Recompute board layout on orientation / viewport changes without losing selected-dot state or current move state.

---

# 9. Interaction design and motion specification

## 9.1 Motion principles

Motion should explain a state change, direct attention to a new reward, or communicate a game event. It should not run constantly just because the page is visible.

| Event | Recommended feedback | Maximum intent |
|---|---|---|
| Button press | Small scale / surface shift | Immediate tactile confirmation |
| Line drawn | Short line-growth animation | Show the move being committed |
| Square claimed | Brief tile illumination + score update | Explain scoring / extra turn |
| Turn switch | Current-turn marker changes | Make ownership obvious |
| Timer warning | Controlled border / gauge state | Warn without panic or flashing |
| Mine revealed | Short reveal, then stable penalty marker | Explain a meaningful game event |
| Multiplier revealed | Value reveal and score delta | Make the score change legible |
| Achievement earned | Brief celebratory reveal | Reward, then return focus to play |
| Sprite collected | Short count update / reveal | Reinforce campaign progression |
| Reconnect | Status transition | Confirm recovery without blocking unnecessarily |

## 9.2 Reduced motion

Under `prefers-reduced-motion: reduce`:

- Replace long transitions and continuous particle motion with static or short opacity changes.
- Disable non-essential camera movement, parallax, pulsing, looping fireworks and background orbiting.
- Keep essential state changes visible through text, border, shape or icon changes.
- Avoid automatic smooth scroll; use immediate scroll positioning.
- Ensure the theme switch and gameplay still function normally.

## 9.3 Sound

- Sound remains optional and user-controlled.
- The mute state should persist according to current product rules.
- Do not play unexpected sounds on initial load or on passive focus changes.
- Timer alerts should have a visual equivalent.
- Catch and present audio initialisation errors without breaking the game move handler.

## 9.4 Input feedback

- Mouse, touch and keyboard should produce equivalent game-state outcomes.
- Hover is supplementary; no critical information may be hover-only.
- Focus must be visible on both HTML controls and the canvas board navigation model.
- Tap-to-select and tap-to-connect should remain reliable even near claimed squares / multiplier hit areas.
- An invalid move should give a local indication and, where possible, a brief explanation.

---

# 10. Accessibility specification

Target WCAG 2.2 AA as the minimum design and QA target.

## 10.1 Perceivable

- Text, icons, control borders and focus indicators meet contrast requirements in both themes.
- Player identity, turn status, mine status, level status and payment state never depend on colour alone.
- Text scales without clipping; the interface remains usable at 200% zoom.
- Canvas board instructions are available as accessible text.
- Important status changes are exposed through appropriate live regions.

## 10.2 Operable

- Every action is keyboard accessible.
- Focus order follows the visible reading order.
- Focus is visible and not obscured by sticky controls or overlays.
- Touch controls meet at least 44×44 CSS px where practical and satisfy applicable WCAG 2.2 target-size requirements.
- Dragging has a single-pointer alternative where the task supports it (tap start dot, tap adjacent dot).
- No essential functionality requires hover, a fine pointer, or a specific orientation.

## 10.3 Understandable

- Use consistent button labels and familiar action verbs.
- Explain unusual rules before or when the player encounters them.
- Error messages identify what happened and what the player can do next.
- Timer and multiplayer statuses use direct language, not decorative labels only.
- Preserve user input after recoverable errors.

## 10.4 Robust

- Use semantic HTML for controls and navigation.
- Preserve accessible names on icon buttons.
- Keep dialogs labelled and focus-managed.
- Do not rely on CSS-generated content for essential instructions or state.
- Keep DOM and canvas accessibility representations in sync.

## 10.5 Existing accessibility hooks to preserve

- Skip link to the game board.
- `tabindex` and accessible label on the canvas.
- Hidden instructional text describing arrow-key, Enter/Space, and Escape controls.
- `appLiveRegion` and `appAlertRegion` for announcements.
- Tutorial dialog labelling and live announcement.
- Reduced-motion and high-contrast media query support.
- Forced-colours focus styling.
- Colour-blind-safe palette action.

Do not remove or rename these hooks during visual work.

---

# 11. Visual QA and test plan

A screenshot is not a substitute for functional or accessibility testing. Use all three: visual comparison, interaction tests, and manual assistive-technology checks.

## 11.1 Screenshot matrix

Capture each core screen in both themes at these sizes:

| Device profile | Viewport | Theme coverage |
|---|---:|---|
| Small Android / iPhone SE class | 320×700 or 375×667 | Void + Dawn |
| Common phone portrait | 390×844 | Void + Dawn |
| Large phone portrait | 430×932 | Void + Dawn |
| Phone landscape | 844×390 | Void + Dawn |
| Tablet portrait | 768×1024 | Void + Dawn |
| Laptop / desktop | 1280×800 | Void + Dawn |
| Short desktop | 1280×600 | Void + Dawn |
| Wide desktop | 1440×900 | Void + Dawn |

For match screens include:
- Small and large local boards.
- Campaign 10×15 finale.
- Online two-player and six-player HUD.
- Timer on and off.
- Tutorial overlay.
- Loading / reconnect state.
- Game-over / result.
- Achievements panel open.

## 11.2 Visual checks

- [ ] Brand plate / wordmark not clipped.
- [ ] CTA hierarchy is clear.
- [ ] Pager affordance is visible.
- [ ] No text sits on top of busy sprite animation.
- [ ] Five campaign tiers have clear separation.
- [ ] Current level is not mistaken for a completed level.
- [ ] Mine count is visible before mined levels.
- [ ] Local setup has one canonical timer control.
- [ ] Room roster supports six players.
- [ ] Online connection status is visible and distinct from readiness.
- [ ] Board remains the focal point.
- [ ] Large board never overlaps the footer.
- [ ] Game footer controls fit / collapse predictably.
- [ ] Result state lists all players where applicable.
- [ ] Donation prompt remains clearly optional.
- [ ] Theme switch changes all relevant surfaces and canvas colours.

## 11.3 Functional checks

- [ ] All home actions navigate to the correct screen.
- [ ] Home pager works with swipe, mouse and buttons.
- [ ] Sprite interactions do not block navigation.
- [ ] Theme preference persists after reload.
- [ ] Campaign level selection starts the correct level and board dimensions.
- [ ] Level 15+ mine information is accurate.
- [ ] Local opponent selection reveals only relevant AI options.
- [ ] Timer value maps to a supported game setting.
- [ ] Create / join / ready / start / leave flows work.
- [ ] Invite link copies correctly and has a fallback.
- [ ] Reconnect preserves the correct room and match state.
- [ ] 2–6 player score updates and turn indicators remain correct.
- [ ] Undo, redo, save, load and replay still work.
- [ ] Sound toggle persists and audio errors do not interrupt play.
- [ ] Result actions match the active mode.
- [ ] Donation “Sure” opens the configured destination; “Maybe later” dismisses it.
- [ ] Payment confirmation is shown only after server-side verification.

## 11.4 Accessibility checks

- [ ] Keyboard-only walkthrough for every screen.
- [ ] Canvas dot navigation and visible focus.
- [ ] Screen-reader labels for controls and player statuses.
- [ ] Announcements for turn change, score change, timer expiry and connection recovery.
- [ ] Reduced-motion mode.
- [ ] High-contrast mode.
- [ ] Forced-colours mode.
- [ ] Colour-blind-safe player colours.
- [ ] 200% zoom and text enlargement.
- [ ] Touch target size and spacing.

## 11.5 Regression gates

Run the repository's existing checks as applicable:

```bash
npm run lint
npx convex typecheck
npx vitest run
npm run test:e2e:smoke
npm run test:e2e
```

Also run targeted Playwright coverage for:

- Main menu exact labels / layout.
- Brand identity and theme variants.
- Mobile layout overlap.
- Campaign level state classes.
- Local setup and timer behaviour.
- Lobby creation / join / invite / passcode states.
- Multiplayer startup / reconnect / 2–6 player score display.
- Game controls panel.
- Winner / result screen.
- Reduced motion and focus visibility.

Do not mark a visual ticket complete based on `npm run build` alone; the README notes that the current build command is a no-op parity check.

---

# 12. Implementation sequencing and ownership

## Phase 0 — Establish the baseline

**Work**
- Capture the current live and local UI at the viewports above.
- Identify which existing `menu-redesign.css` changes are already deployed.
- Confirm current default branch commit and test state.
- Map every screen element to its owner/controller and stable ID.
- Re-run the timer, layout, multiplayer, and accessibility regression tests.

**Deliverables**
- Screenshot baseline.
- Screen/component inventory.
- Current test status.
- Agreed list of locked contracts.

## Phase 1 — Design tokens and shared components

**Work**
- Formalise the existing theme tokens and spacing scale.
- Standardise buttons, panels, status banners, player cards, level tiles and form controls.
- Define Void and Dawn variants.
- Produce a state sheet for all shared controls.

**Deliverables**
- Design token reference.
- Component specification.
- Component state mockups.

## Phase 2 — Home and progression

**Work**
- Validate the current editorial home layout.
- Make the sprite playground side pages discoverable and accessible.
- Refine campaign tier rhythm, tile states and level briefing.
- Improve campaign empty / progress states without changing progression logic.

**Deliverables**
- Home / playground desktop and mobile designs.
- Campaign desktop and mobile designs.
- Level briefing state sheet.

## Phase 3 — Setup and multiplayer entry

**Work**
- Consolidate local setup controls, especially the timer setting.
- Make AI-only settings conditional.
- Refine room creation, browser, invite, passcode and waiting-room states.
- Specify 2–6 player roster behaviour.

**Deliverables**
- Local setup flow.
- Lobby browser and waiting-room mockups.
- Multiplayer state and error matrix.

## Phase 4 — In-game HUD, board and controls

**Work**
- Refine player scorecards and turn status.
- Specify timer states.
- Align board overlays with the canvas renderer.
- Reorganise controls for desktop and mobile.
- Resolve large-board / short-viewport geometry.

**Deliverables**
- Active match screens for desktop, mobile and six-player layout.
- Board state sheet.
- Controls toolbar / drawer design.

## Phase 5 — Results, collection and support

**Work**
- Consolidate game-over and winner presentation.
- Improve rewards and collection presentation.
- Design the support page after the payment provider and flow are approved.
- Add pending / confirmed / failed payment states, backed by verified payment status.

**Deliverables**
- Result state library.
- Achievement / sprite collection screens.
- Donation and payment-return mockups.

## Phase 6 — Visual implementation and controlled release

**Work**
- Implement incrementally, reusing existing components.
- Keep DOM hooks and engine contracts stable.
- Add screenshot-based visual regression for important breakpoints.
- Run functional, accessibility and performance checks.
- Release in small, reversible increments.

**Deliverables**
- Reviewed implementation PRs.
- Visual regression evidence.
- Test report.
- Release note and rollback plan.

---

# 13. Developer handoff standards

Each implementation ticket should include:

1. **Problem statement:** what is hard for the player today?
2. **Evidence:** current screenshot, test, or user observation.
3. **Target screen / viewport:** exact screen and dimensions.
4. **Before / after:** annotated screenshot or wireframe.
5. **Behaviour:** pointer, touch, keyboard and screen-reader behaviour.
6. **States:** default, hover, focus, pressed, loading, disabled, error, success as relevant.
7. **Constraints:** IDs, `data-testid`s, game logic and backend contracts to preserve.
8. **Acceptance criteria:** observable and testable.
9. **Regression tests:** which existing tests must pass and which new tests are required.
10. **Rollback:** how the visual change can be reverted independently if it causes an issue.

### CSS implementation rules

- Use the existing CSS modules and `cosmic-identity.css` tokens.
- Do not add raw hex values for existing tokenised roles unless adding a genuinely new token.
- Avoid global element selectors for screen-specific styling.
- Prefer component classes and data-state attributes over brittle `nth-child` selectors.
- Use `:focus-visible` and preserve visible focus styling.
- Guard animations with reduced-motion media queries and page lifecycle state.
- Avoid large blur/shadow loops on every canvas particle.
- Consolidate overlapping media queries rather than appending another stylesheet for each tweak.

### HTML / JavaScript implementation rules

- Keep the game board renderer and game state independent of presentation-only UI.
- Prefer native buttons, labels, inputs and details/disclosure patterns where suitable.
- Keep accessible labels in real DOM text or attributes; do not rely on pseudo-element text for essential information.
- Preserve stable IDs and test hooks.
- Do not read or write game state from CSS.
- Do not mark a room as ready or a payment as completed based only on a client-side visual callback.

---

# 14. Design risks and explicit non-goals

| Risk | Why it matters | Mitigation |
|---|---|---|
| Redesign duplicates existing v5 work | Wastes effort and can reverse good changes | Baseline current branch; label already-implemented items |
| Visual glow obscures hit targets | Game becomes less playable | Keep hit-test and render geometry separate; test canvas interaction |
| Six-player HUD is designed like two-player | Scores / turn status disappear | Dedicated 2, 3–4 and 5–6 player layouts |
| Large boards overlap controls | Player cannot see / interact with final rows | Height-aware board sizing and 10×15 short-viewport tests |
| Timer controls diverge | Wrong timer or rejected settings | One canonical value and supported preset contract |
| Decorative animation keeps running off-screen | Battery and frame-budget waste | Lifecycle pause and reduced-motion handling |
| Dawn theme is treated as simple inversion | Contrast and game-marker readability suffer | Theme-specific token audit and screenshots |
| Donation page implies a working payment | Trust and support conversion are harmed | Honest provider handoff and server-verified statuses |
| CSS changes break E2E selectors | Behaviour contracts regress | Preserve IDs, labels and `data-testid`s |

### Explicit non-goals for this visual phase

- No change to scoring, bonus-turn, mine, multiplier or victory rules.
- No new paid gameplay entitlements.
- No new account/profile system unless separately scoped.
- No migration from Canvas to a DOM grid.
- No new multiplayer backend protocol.
- No broad CSS framework migration.
- No new animation library unless a measured need is established.
- No forced tutorial or blocking donation funnel.

---

# 15. Decision register

Resolve these before high-fidelity production:

| ID | Decision | Recommended default | Owner / status |
|---|---|---|---|
| D-01 | Primary theme on first visit | Cosmic Void; Dawn remains one-click alternative | Team approval |
| D-02 | Home CTA hierarchy | Preserve current order and labels; Campaign primary | Preserve / verify |
| D-03 | Playground discoverability | Keep three-position pager and add explicit side-page hint | Design approval |
| D-04 | Campaign selected-level briefing | Add a compact briefing panel or drawer | Product approval |
| D-05 | Timer selector | One canonical set of supported presets | Engineering verification |
| D-06 | Mobile active-match orientation | Support portrait and landscape unless device tests show a concrete limitation | Product + QA |
| D-07 | Controls on mobile | Three primary actions visible; remaining actions in More drawer | Design approval |
| D-08 | 6-player HUD | Compact roster strip with current-turn emphasis | Design approval |
| D-09 | Donation cadence | Keep existing occasional, dismissible prompt; no extra interruption | Product approval |
| D-10 | Payment support page | Implement after merchant/provider is approved and verified | Payment owner |
| D-11 | Level briefing for mines | Show mine count and penalty before starting | Product approval |
| D-12 | Result screen / splash | One canonical result experience per game mode | Engineering + design |

---

# 16. Definition of done

The expanded visual blueprint is ready for implementation when:

- [ ] The team agrees on the preserved brand identity and theme tokens.
- [ ] Every existing screen and major overlay is represented.
- [ ] The home pager and sprite playgrounds are included.
- [ ] The 100-level campaign reflects the five real progression tiers.
- [ ] Mines, multipliers, timer and timeout behaviour are represented accurately.
- [ ] Local setup has one unambiguous timer setting.
- [ ] Create room, browse rooms, join by invite, passcode and ready states are specified.
- [ ] Active match designs work for 2–6 players.
- [ ] Canvas board state and accessibility behaviour are specified.
- [ ] Desktop, mobile, tablet and short-height layouts are covered.
- [ ] Cosmic Void and Dawn have component variants.
- [ ] Results, rewards, achievements and donation states are covered.
- [ ] Acceptance criteria and regression tests are attached to the work.
- [ ] No visual ticket silently modifies game rules, multiplayer contracts or payment verification.

---

# 17. Recommended production artefacts

Produce and maintain the following alongside this Markdown specification:

1. **Figma page — Foundations:** colour tokens, typography, spacing, surface, elevation, motion and accessibility reference.
2. **Figma page — Components:** buttons, cards, status chips, scorecards, timers, level tiles, lobby rows, dialogs and drawers, including every state.
3. **Figma page — Screens:** Home, Playground, Campaign, Local Setup, Lobby Browser, Waiting Room, Active Match, Tutorial, Results, Achievements and Support.
4. **Figma page — Responsive:** desktop, tablet, phone portrait, phone landscape and short-height variants.
5. **Visual QA folder:** paired before/after screenshots for Cosmic Void and Dawn at the approved viewport matrix.
6. **Implementation checklist:** one task per screen or component, linked to tests and the relevant source files.
7. **Decision log:** record any deviation from this blueprint and why it was necessary.

---

# 18. Final recommendation

ShapeKeeper already has a distinctive identity and a wider set of game systems than a conventional Dots-and-Boxes clone. The visual work should therefore focus on coherence, discoverability, and reliable state communication—not on adding more effects or replacing the brand.

The most valuable order of work is:

1. Validate the current deployed baseline and the 27 November audit findings.
2. Standardise the existing Cosmic Void / Dawn component system.
3. Refine home, sprite playground discovery and campaign progression.
4. Resolve setup and timer ambiguity.
5. Design the lobby and six-player experience as a complete state system.
6. Make the canvas HUD and mobile board layout reliable at large sizes and short heights.
7. Consolidate results, achievements and support experiences.
8. Release incrementally with screenshot, functional, accessibility and performance evidence.

**Final design principle:** make the world atmospheric, the board precise, the next action obvious, and every status trustworthy.

---

# References and source map

These are the primary project sources used to ground this specification. Review the current default branch before implementation because code and audit findings can change.

- Live application: https://shape-keeper.vercel.app/
- Repository: https://github.com/TeacherEvan/ShapeKeeper
- Product overview and feature matrix: https://github.com/TeacherEvan/ShapeKeeper/blob/main/README.md
- HTML screen structure and stable hooks: https://github.com/TeacherEvan/ShapeKeeper/blob/main/index.html
- Runtime feature / donation configuration: https://github.com/TeacherEvan/ShapeKeeper/blob/main/config.js
- Main stylesheet import order: https://github.com/TeacherEvan/ShapeKeeper/blob/main/styles.css
- Brand theme tokens: https://github.com/TeacherEvan/ShapeKeeper/blob/main/styles/cosmic-identity.css
- Menu / campaign redesign layer: https://github.com/TeacherEvan/ShapeKeeper/blob/main/styles/menu-redesign.css
- Lobby styling: https://github.com/TeacherEvan/ShapeKeeper/blob/main/styles/lobby.css
- Game HUD styling: https://github.com/TeacherEvan/ShapeKeeper/blob/main/styles/game.css
- Donation prompt styling: https://github.com/TeacherEvan/ShapeKeeper/blob/main/styles/donation.css
- Campaign level generation: https://github.com/TeacherEvan/ShapeKeeper/blob/main/src/ui/LevelsScreen.js
- Lobby rendering: https://github.com/TeacherEvan/ShapeKeeper/blob/main/src/ui/menu/lobbyView.js
- Local setup events: https://github.com/TeacherEvan/ShapeKeeper/blob/main/src/ui/menu/localSetupEvents.js
- Existing menu / level visual blueprint (v5): https://github.com/TeacherEvan/ShapeKeeper/blob/main/docs/plans/2026-11-27-plastic-surgery-v5-blueprint.md
- Dated codebase audit and validation findings: https://github.com/TeacherEvan/ShapeKeeper/blob/main/docs/audits/shapekeeper-surgical-audit-2026-11-27-r2.md
- Existing audit remediation plan: https://github.com/TeacherEvan/ShapeKeeper/blob/main/docs/plans/2026-11-27-surgical-audit-remediation-plan-r2.md

**Document owner:** ShapeKeeper Development Team  
**Version:** 3.0  
**Status:** Proposed; requires product and engineering sign-off
