# docier editor rebuild: plan and tracker

Started 2026-12-13. This file is the source of truth for the rebuild. Every item has an id, and is
ticked only after it was driven in a real browser with real mouse and keyboard input.

**Goal.** docier becomes the only editor in HR Portal and feels like Google Docs: a caret that never
dies, selection that does what the hand meant, tables, lists, images, headers, footers and multi-page
templates that work, placeholders that are easy to insert and fill, and a clean, readable toolbar.

**Decisions**

- SuperDoc is removed from docier and from HR Portal. No vendor editor replaces it.
- Template styling only. No comments, reviews, tracked-changes UI, proofing or spell-check UI.
- Scope is everything a template editor needs, plus the app screens around it, not only what was reported.

Legend: `[ ]` open · `[~]` in progress · `[x]` done and driven in a browser.
Evidence: **seen** = reproduced in the browser on 2026-12-13 · **code** = read in the source, not yet driven ·
**check** = suspected, must be probed first.

---

## 1. What stays and what is rewritten

| Layer | Verdict | Why |
|---|---|---|
| `ooxml/`, `model/` | keep, extend | opens, preserves and saves real Word files |
| `layout/`, `measure/` | keep, make incremental | pages look right; recomputes everything on every key |
| `pdf/` | keep | prints from the same layout the screen shows |
| `tokens/` | keep engine, new UI | fill works; inserting and filling by hand is painful |
| `render/` | rewrite the update path | destroys and rebuilds every page on every change |
| `edit/session`, history | rewrite the snapshot path | clones the whole body twice per keystroke |
| `edit/input`, `selection`, `caret` | **rewrite** | most of the reported pain lives here |
| `ui/` (ribbon, compact bar, dialogs) | **replace** | cryptic, shows no state, loses focus |
| `superdoc/` | **delete** | decision above |

Rules for the new code: one owner for focus, one owner for the pointer, no timers that "repair" state,
no control that is visible but cannot work, and no comments in code.

## 2. Budgets

Measured on 2026-12-13 as the median time of one typed character (command call until it returns; browser
painting is extra).

| Document | Before | Target |
|---|---|---|
| 1 page | 13.6 ms | ≤ 4 ms |
| 15 pages | 61.6 ms | ≤ 8 ms |
| 43 pages | 168.6 ms | ≤ 12 ms |
| 98 pages | 383.2 ms | ≤ 16 ms |

Also: no dropped keys at 15 keys/second on 43 pages, and no page flicker or scroll jump while typing.

---

## 3. Work items

### P · Speed

- [x] P1 **code** Reuse paragraph layout for unchanged paragraphs
- [ ] P2 **code** Reuse table layout for unchanged tables
- [x] P3 **code** Repaint only pages that changed; keep the DOM of the rest
- [x] P4 **code** History stores only changed blocks instead of two full body clones per key
- [x] P5 **code** `docier:doc:change` stops diffing the whole body on every key
- [x] P6 **code** Position index and slots update without rebuilding the document
- [ ] P7 Only paint pages near the viewport in long documents
- [ ] P8 Toolbar and status bar refresh at most once per frame
- [ ] P9 Undo and redo on a 43-page document under 50 ms

### C · Caret and focus

- [ ] C1 **seen** Clicking the grey area around the page kills typing while the caret stays visible
- [ ] C2 **seen** Closing a menu with Esc leaves focus on the button; typing goes nowhere
- [ ] C3 **code** A 250 ms watchdog timer "repairs" the caret; replace with correct ownership
- [ ] C4 **seen** Caret looks the same focused and unfocused; it must hide or dim on blur
- [ ] C5 Caret stays solid while typing or moving and blinks only when idle
- [ ] C6 **code** Caret disappears if its page is not painted yet; it must always resolve
- [ ] C7 Caret height and slant follow the text at that point, including empty paragraphs and mixed sizes
- [x] C8 **seen** After paste the caret sits inside the pasted text instead of after it
- [ ] C9 **code** Composition (IME, dead keys, ă â î ș ț, Cyrillic) is invisible until committed
- [ ] C10 Every toolbar action, menu, dialog and panel returns focus and the same selection
- [ ] C11 Scroll follows the caret with a margin, with no jump when it is already visible
- [ ] C12 Arrow keys cross pages, tables, images, placeholders and wrapped lines correctly
- [ ] C13 Up/Down keep the goal column, including through tables
- [ ] C14 Caret can be placed before and after a table or image at the document start and end

### S · Selection and mouse

- [ ] S1 **seen** Double-click does not select a word (click count is read from `pointerdown`, where it is 0)
- [ ] S2 **code** Triple-click does not select a paragraph, same cause
- [ ] S3 Drag after double-click extends by word, after triple-click by paragraph
- [ ] S4 **seen** Drag-scroll moves only with the mouse and stalls when held at the edge
- [ ] S5 **code** Dragging over margins, page gaps or grey stops updating; clamp to the nearest text
- [ ] S6 Shift+click extends from the anchor everywhere, including across pages
- [ ] S7 Selection highlight is continuous: line ends, empty paragraphs, justified lines, across pages
- [ ] S8 **code** Drag-moving text shows no drop caret; needs one, plus copy with Ctrl
- [ ] S9 **code** Right-click outside the selection moves the caret there; inside keeps the selection
- [ ] S10 Clicking a line's left margin selects the line; dragging there selects lines
- [ ] S11 Typing, Delete, Enter or paste over any selection replaces it, including across tables
- [ ] S12 Selection survives format changes, font changes and undo

### T · Typing and paragraphs

- [ ] T1 Bold, size, colour with no selection apply to what is typed next
- [ ] T2 Undo groups typing by word or pause, not the whole burst and not each letter
- [ ] T3 Enter at the end of a heading continues as Normal text
- [ ] T4 Backspace at paragraph start removes list, then indent, then joins
- [ ] T5 Tab inserts a tab or indents depending on position; Shift+Tab outdents
- [ ] T6 Line break, page break, column break, non-breaking space and hyphen
- [ ] T7 Standard shortcuts, Windows and Mac: styles, alignment, lists, indent, link, size up/down, find, save
- [ ] T8 Find and replace with highlights, count, match case, whole word, replace all

### L · Lists

- [x] L1 **seen** Enter on an empty item adds another bullet instead of leaving the list
- [x] L2 **seen** Backspace at the start of an item glues it to the item above
- [x] L3 `- `, `* `, `1. `, `a) ` at line start create a list; undo gives the characters back
- [x] L4 Bullet button and number button are separate, each toggles on and off and shows state
- [x] L5 Choose bullet symbol and number format (1. 1) a) A. i. I.) and multilevel legal numbering 1.1.1
- [x] L6 Tab and Shift+Tab change level for one item or the whole selection
- [x] L7 Restart at 1, continue previous, start at N
- [x] L8 Numbers align and renumber live through edits, splits, tables and pages
- [x] L9 **seen** Pasted lists lose their bullets

### B · Tables

- [ ] B1 Insert with a hover size grid, caret lands in the first cell, usable paragraph after the table
- [x] B2 **seen** Dragging across cells makes a linear text selection; needs a real cell rectangle
- [x] B3 **seen** Delete on selected cells does nothing; must clear them
- [x] B4 **seen** Merging a block of rows and columns is refused; must merge any rectangle
- [x] B5 Split a merged cell; split any cell into rows and columns
- [ ] B6 Select a row, a column or the table from edge handles
- [ ] B7 `+` controls between rows and columns add in place
- [x] B8 Insert or delete row and column from toolbar, right-click and keyboard, next to merged cells too
- [x] B9 **check** Column resize: neighbours share the change, live preview, does not break the table width
- [x] B10 Row height drag; table width drag; distribute rows and columns; autofit to content or page
- [x] B11 Tab and Shift+Tab move between cells; Tab in the last cell adds a row; arrows leave the table
- [x] B12 Cell background, border colour, width, style, per edge, all, none, outside, inside
- [x] B13 Cell vertical alignment and cell padding; **seen** default cells have text glued to the top border
- [x] B14 Table alignment, indent, header row repeated on each page, row may or may not split
- [x] B15 Ready-made looks: plain grid, header band, striped, borderless (signature blocks)
- [x] B16 Copy and paste cells, rows, columns and whole tables, also to and from Excel, Word and Docs
- [ ] B17 Nested tables: type, select, resize
- [ ] B18 **seen** The floating toolbar covers the table being edited
- [x] B19 Tables across pages: caret, selection, resizing and cell split all correct on each page
- [x] B20 Delete table; Backspace after a table selects it first

### M · Images

- [x] M1 Insert from file, paste, and drop, with a visible drop position
- [x] M2 Resize from corners with proportions kept, live preview, size label
- [x] M3 Alignment and wrap: inline, left, right, centred, behind text, in front of text
- [x] M4 Move by drag, inline and floating
- [ ] M5 Exact size, replace image, alt text, reset size, delete, rotate
- [x] M6 Undo and redo restore the image itself
- [x] M7 Large photos are scaled down to fit the text area
- [ ] M8 Image placeholder (logo, photo, signature) with a fixed frame that fills on generation

### G · Pages, sections, paper

- [ ] G1 One Page setup dialog: size, orientation, margins, with live preview and cm / mm / in
- [x] G2 **code** Only Letter, Legal and A4 exist; add A3, A5, B5, Executive, custom
- [ ] G3 Margin presets: normal, narrow, moderate, wide, custom
- [ ] G4 Drag margins on both rulers with a guide line and value
- [ ] G5 Drag first-line, hanging, left and right indents and tab stops on the ruler
- [x] G6 Apply page setup to the whole document or from this point on
- [x] G7 Section breaks: next page, continuous; portrait and landscape mixed in one template
- [x] G8 **check** Automatic paging while typing: text flows forward and back immediately
- [x] G9 Keep with next, keep lines together, page break before, widow and orphan control
- [x] G10 Page colour, page border, watermark
- [x] G11 Columns: 1, 2, 3
- [x] G12 Page breaks visible when formatting marks are on, and deletable

### H · Headers and footers

- [x] H1 **seen** Double-clicking the top or bottom margin types into the body; must open the header or footer
- [x] H2 **code** An empty header or footer cannot be entered ("cannot add the first paragraph")
- [x] H3 **code** Documents with more than one section cannot get a header or footer
- [x] H4 Body dims while editing a header; Esc or double-clicking the body returns to the old place
- [ ] H5 Different first page; different odd and even pages
- [ ] H6 Link to previous section, or unlink
- [ ] H7 Page number, page count, "Page X of Y", start at N, left, centre, right
- [x] H8 Images (logo), tables and placeholders work in headers and footers
- [x] H9 Header and footer distance from the page edge; a tall header pushes the body down
- [x] H10 Remove header or footer

### F · Character and paragraph styling

- [ ] F1 **seen** Toolbar never shows current font, size or style; must be live and show mixed as empty
- [ ] F2 Font list previews each font, searchable, only fonts that really render and print
- [ ] F3 Size with − and +, typed values, half points
- [ ] F4 Bold, italic, underline, strike, sub, super, caps, small caps
- [ ] F5 Text and highlight colour: palette, recent, custom, none; button repeats the last colour
- [ ] F6 Alignment as direct buttons with state
- [ ] F7 Line spacing and space before and after, with presets and custom
- [ ] F8 Style menu previews real styles; update a style to match the selection; create a style
- [ ] F9 Paragraph borders and shading, horizontal line
- [ ] F10 Paint format (single and repeated), clear formatting
- [ ] F11 Links: insert, edit, open, remove, from a small card at the link
- [ ] F12 Symbols and special characters
- [ ] F13 Calibri renders as DejaVu Sans, which is far wider; use Carlito, and Caladea for Cambria

### K · Placeholders

- [ ] K1 Insert by typing `{{` or `/`, with a searchable list at the caret, arrow keys and Enter
- [ ] K2 Insert from a side panel: search, groups, click or drag onto the page
- [ ] K3 A placeholder looks like a chip with its readable name and behaves as one unit
- [ ] K4 One Backspace selects it, the next deletes it; arrows step over it
- [ ] K5 Typing beside a chip never lands inside it; caret is visible on both sides
- [ ] K6 Formatting applies to chips and survives filling
- [ ] K7 Clicking a chip shows a card: name, sample value, replace with another, go to next, remove
- [ ] K8 Copy, paste, drag and undo keep chips intact
- [ ] K9 Unknown or removed fields are clearly flagged, with a fix
- [ ] K10 Legacy `{{key}}` text becomes chips on open, also in headers, footers, tables and split runs
- [ ] K11 Fill mode: a form beside the page, Tab goes to the next field, the page updates live
- [ ] K12 Fill mode shows what is missing, jumps to it, and highlights filled and empty values
- [ ] K13 Show names, sample data, or a chosen employee's data
- [ ] K14 Repeating rows and conditional blocks: create, see their bounds, edit, remove
- [ ] K15 Date, number and case format per placeholder
- [ ] K16 Filled output in docier matches the output of the backend fill

### V · Clipboard

- [x] V1 **seen** Copy puts only plain text on the clipboard; add HTML and docier's own format
- [x] V2 **seen** Paste drops the space between differently formatted words
- [x] V3 Paste from Word, Google Docs, Excel and web pages keeps structure and sane styling
- [x] V4 Paste without formatting; paste in a cell; paste a table into a table
- [x] V5 Cut, copy and paste from the menu work, not only from the keyboard

### U · Interface

- [ ] U1 New toolbar: readable, grouped, live state, real tooltips with shortcuts
- [ ] U2 Menu bar: File, Edit, View, Insert, Format, Table, in plain words
- [ ] U3 Toolbar collapses into a "more" menu by width, usable from 360 px to 2560 px
- [ ] U4 Context toolbars for table and image appear beside the object, never over it
- [ ] U5 Selection bubble is small, above the selection, and never covers it
- [ ] U6 **seen** Right-click menu ignores Esc and stays open; must close on Esc, click away and scroll
- [ ] U7 Right-click menus are short and match what was clicked
- [ ] U8 Remove every entry that only says "not implemented" or "unavailable"
- [ ] U9 Dialogs: same look, Enter applies, Esc cancels, live preview, focus returns
- [ ] U10 Zoom: fit width, presets, Ctrl+wheel, pinch, keeps the point under the cursor
- [ ] U11 Ruler, status bar and page indicator quiet and correct; outline of headings
- [ ] U12 English, Romanian and Russian for every word
- [ ] U13 Themed through CSS variables; light and dark; looks native inside HR Portal
- [ ] U14 Keyboard operable, labelled for screen readers, respects reduced motion
- [ ] U15 Touch: tap, long-press selection, on-screen keyboard
- [ ] U16 Read-only and fill-only modes hide what cannot be used
- [ ] U17 Hover never shifts layout; popovers stay on screen

### W · Dialogs and settings popups

All existing dialogs are thrown away. They use raw browser selects, open with blank or "Leave unchanged"
values, grey out the page they change, and refuse with red text. Everyday settings move to popovers and
side controls next to the thing being edited; a dialog is used only where several values belong together.

- [ ] W1 One dialog and one popover component: same header, spacing, buttons, motion, focus handling
- [ ] W2 **seen** Every field opens with the real current value; mixed values are marked as mixed
- [ ] W3 **seen** The page stays visible and updates live while a value changes; Cancel restores it exactly
- [ ] W4 **seen** Never opens in a state where it cannot apply ("Place the caret inside a table")
- [ ] W5 Own select, number, unit, colour and toggle controls; numbers step with arrows and accept "2,5 cm"
- [ ] W6 Draggable, stays on screen, scrolls inside on small screens, one undo step per Apply
- [ ] W7 **seen** Page setup does not exist; build it (G1 to G6)
- [ ] W8 Paragraph: alignment, indents, spacing, line height, pagination rules, **seen** fields open blank
- [ ] W9 Font: family, size, style, effects, colour, letter spacing, position, with a preview of the selected text
- [ ] W10 Table: size, alignment, wrap, row, column and cell settings, with current values
- [ ] W11 Borders and shading: click edges on a small picture of the cells, not a list of words
- [ ] W12 Image: size, crop to frame, alignment, wrap, alt text
- [ ] W13 **check** Link and symbol: did not open in the audit; rebuild as small popovers
- [ ] W14 List: bullet, number format, level indents, start value
- [ ] W15 Header and footer options: first page, odd and even, distance, page number format
- [ ] W16 Style: name, based on, next style, font and paragraph settings
- [ ] W17 Placeholder: name, format, sample, required, fallback text
- [ ] W18 Colour popup: fewer, better organised swatches, recent colours, hex, works from the keyboard
- [ ] W19 **seen** Word count with OK and Cancel is replaced by a status bar popover
- [ ] W20 HR Portal dialogs around templates (create, upload, versions, generate, preview) match these rules

### D · Documents: open, save, export

- [ ] D1 Everything above saves to `.docx` and reopens identically in docier
- [ ] D2 The saved file opens in LibreOffice with matching pages
- [ ] D3 PDF matches the screen page for page
- [ ] D4 Print
- [ ] D5 A new blank template starts with sensible styles, A4 and normal margins
- [ ] D6 Bad or unsupported files give a clear message

### A · HR Portal

- [ ] A1 Template editor runs on docier; delete `src/components/docx`, `src/lib/superdoc`, the `superdoc` dependency
- [ ] A2 Editor screen: name editable in place, save state, autosaved draft, one primary action
- [ ] A3 Preview with a chosen employee inside the editor, replacing the separate debug page detour
- [ ] A4 Fill and export screen rebuilt around fill mode, with clear missing values
- [ ] A5 Generate document dialog uses the same fill form and the same preview
- [ ] A6 Template catalogue: real thumbnails, create, duplicate, rename, language, versions
- [ ] A7 Template detail page: preview, used placeholders, where it is used, version restore
- [ ] A8 Offer letter preview and filed-document preview use the same viewer
- [ ] A9 PDF and document viewer: zoom, page navigation, download, print
- [ ] A10 Unsaved changes are never lost: reload, navigation, failed save
- [ ] A11 Loading, empty, error and no-permission states on each screen
- [ ] A12 English, Romanian and Russian strings complete
- [ ] A13 Docs that mention SuperDoc corrected in both repositories
- [ ] A14 Walk scripts updated from SuperDoc to docier

### R · Cleanup in docier

- [ ] R1 Delete `src/superdoc`, its export, demo page, peer and dev dependency
- [ ] R2 Delete the old ribbon, backstage, compact bar and dead commands
- [ ] R3 Demo site uses the new interface without the diagnostics panel in the way
- [ ] R4 README describes what exists

---

## 4. Order of work

1. **Foundation:** P1 to P6, then the new view layer: C, S, T. Nothing else feels right until this does.
2. **Structure:** L, B, M, V.
3. **Pages:** G, H.
4. **Placeholders:** K.
5. **Interface:** U, F, W, built on the finished behaviour. A first working toolbar lands with step 1.
6. **HR Portal:** A, then R, D and the release.

Each step ends with the browser suite green, a commit, and this file updated.

## 5. How it is tested

`e2e/` in this repository drives a real Chromium against the demo. It acts only through mouse, keyboard
and clipboard, and asserts on what a person sees (caret on screen, focus, selected text, painted text,
page count) and on the saved `.docx`.

- One spec per area above, named by item id.
- A soak run: thousands of random but realistic actions, asserting after each one that the caret is
  visible, typing works, undo returns the original document, and the file still opens.
- A speed run that fails when a budget in section 2 is missed.
- The same documents opened in LibreOffice and compared page by page.
- Screenshots of every screen at phone, laptop and wide widths, looked at by eye.
- The existing unit suite stays green, because the npm release runs it.
- HR Portal has no test files by project rule; it is driven with its `scripts/walk-*.mjs` scripts.

## 6. Release

1. Merge docier to `main`, tag, wait for npm.
2. Move `docier-web` in HR Portal to that version and push to `main`.
3. Remove the goal worktrees.

Asked on 2026-12-13, in this order once everything above is done: publish docier to npm, then move the
HR Portal editor to that version and deploy dev. The working copies of the HR Portal `Jenkinsfile`s hold an
uncommitted change that builds only from git tags, so check which trigger dev uses before pushing.

## 7. Log

- 2026-12-13 Audit done in the browser and in the source. Plan written.
- 2026-12-13 Every existing dialog opened and judged; section W added.
- 2026-12-13 — Pictures rewritten (`edit/picture/*`, `edit/areas/picture.ts`). Driven in Chromium: paste, live
  resize with a size label, five wrap modes, free drag with snap guides, align, replace, undo and redo, delete,
  a logo in the header. Left: M1 file drop, M4 inline drag, M5 rotate button and exact-size panel, M8.
- **Clipboard rebuilt.** Copy writes docier's own format, HTML and plain text; tables, cells, lists, links, pictures and styles survive, also between documents. Paste reads Word, Google Docs, Excel and web HTML, fills table cells, replaces the selection and leaves the caret after the content. Menu copy and paste work. Driven in Chromium with the real system clipboard.
- **Tables re-checked after Daniel's note on wrapping, page growth and sizing.** New tables have fixed columns, so a long word wraps instead of squeezing the neighbours. A table grown to 62 rows and a cell taller than a page both flow with nothing outside the page; columns added, removed and dragged on page two keep every page in step. Lines land on whole pixels.
- Found on the way: Ctrl+End did nothing after select all; arrows, Home and End only collapsed a selection; Ctrl+A stopped at the cell; lists ignored "no space between paragraphs of the same style".
- Pages, sections, headers and footers done in the engine: page setup by section, range or document; section breaks with mixed orientation; first, odd/even and linked headers; page numbers with start and format; page colour, borders and watermark drawn on screen and in the PDF. Found by comparing with LibreOffice and fixed: list markers missing from PDFs, style tabs/borders/shading ignored, header tables drawn out of place, `w:id` written instead of `r:id` on header references. G1, G3–G5, H5–H7 wait for their interface.
- 2026-12-13 · Review features removed on purpose. Documents that have change tracking switched on can
  still be opened and edited, but new edits are **not** recorded as tracked changes. README must say so (R4).
