---
name: windows-fluent-ui
description: UI/UX design guidelines for a super-lite, high-density Windows 11 desktop database client inspired by TablePlus, HeidiSQL, and Windows Fluent Design. Use when designing layouts, components, themes, or keyboard shortcuts.
---
# Windows Fluent High-Density UI/UX

## Design Philosophy
- **Speed & Clarity over Chrome**: No Eclipse-style nested toolbars, no 50-icon ribbons, no cluttered perspectives.
- **High Information Density**: Compact row heights (24–28px in data grid, 26px in sidebar tree), crisp `1px` borders, tabular monospace numbers (`tabular-nums`) for IDs, counts, and timings.
- **Windows-Native Feel**: System font (`Segoe UI Variable` / `Inter`) for UI chrome, `Cascadia Mono` / `JetBrains Mono` for SQL and grid data, automatic Dark/Light mode following Windows system preference.

## 3-Pane Workspace Layout
1. **Left Sidebar (Collapsible, 240–280px)**:
   - Connection switcher + Environment badge (e.g., `PROD` red border/pill warning, `DEV` green).
   - Lazy-loaded Schema Tree (Databases → Schemas → Tables / Views / Functions).
   - Quick filter input at top of tree (`Ctrl+P` / `/`).
2. **Main Workspace (Tabbed)**:
   - Each tab is either a **Table Data View** (filter bar + virtualized grid + pagination) or a **SQL Query Tab** (split pane: CodeMirror 6 editor on top, Result Grid / Messages / Execution Plan on bottom).
   - **Right Inspector Drawer (Toggleable)**: Row/Cell JSON viewer or Table Structure (Columns, Indexes, Foreign Keys).
3. **Bottom Status Bar (24px)**:
   - Active connection & database, transaction state (`Auto-commit` vs `Manual`), row count, execution time (`14.2 ms`), and app memory footprint indicator.

## Essential Keyboard Shortcuts (Windows)
- `Ctrl+K`: Command Palette (switch connection, jump to table, open saved query, toggle theme).
- `Ctrl+T`: New SQL Query Tab.
- `Ctrl+W`: Close current tab.
- `Ctrl+Enter`: Run query at cursor / selection.
- `Ctrl+S`: Commit pending inline edits (or save SQL file).
- `Ctrl+B`: Toggle left sidebar.
- `F5`: Refresh active table / schema tree.
