# docier

A DOCX editor for the browser, written in TypeScript.

`docier` opens a `.docx`, lets a person edit it, and writes a valid `.docx` back. It is a library
rather than an application: you mount it into an element, configure it with one object, drive it
through commands and observe it through events. It is framework-agnostic, has one runtime dependency,
and ships an optional module for document templates.

[![CI](https://github.com/pistonpunk/docier/actions/workflows/ci.yml/badge.svg)](https://github.com/pistonpunk/docier/actions/workflows/ci.yml)

## The problem it solves

Most browser editing is HTML editing. You type into a `contenteditable`, the browser decides where the
text goes, and a converter guesses at a `.docx` afterwards. That works until the document matters: the
line breaks are not the ones that print, the page breaks are not the ones Word would choose, and each
conversion loses something.

`docier` treats the `.docx` as the document and computes the layout itself. Text is positioned from a
computed layout rather than from what the browser happened to do, so the page you see and the page that
prints are the same page. Documents from Word keep their markup, including the parts `docier` does not
understand, so re-saving a contract does not quietly remove things.

## Install

```
npm install docier-web
```

## Quick start

```ts
import { createBlankDocument, createEditor, createFontLibrary } from 'docier-web'
import { mountInterface } from 'docier-web/ui'

const fonts = createFontLibrary({ base: '/fonts/' })
const editor = createEditor('#editor', { layout: { fonts } })
const ui = mountInterface(editor, { mode: 'document', language: 'en' })

await editor.load(createBlankDocument())

const bytes = await editor.document.save()
```

`createEditor(target, config, options)` takes an element or a selector. Every key of `config` has a
default, and each one does something; an unknown key is reported as a warning. `load` accepts a
`Uint8Array`, `ArrayBuffer`, `Blob`, or an already parsed package or model. A file that cannot be read is
rejected with a clear error, and the document that was open stays open.

Mounting twice on the same element returns the first handle. `destroy()` can be called more than once.

## The interface

`mountInterface(editor, options)` adds the menus, toolbar, rulers, panels and status bar.

| Option | What it does |
|---|---|
| `mode` | `document`, `template` (with placeholders), `fill` (only fill the fields) or `view` |
| `language` | `en`, `ro` or `ru` |
| `theme` | `light`, `dark` or `auto` |
| `unit` | `cm`, `mm` or `in` |
| `file` | your own open, save, download and print actions |
| `menubar` | hide the menu bar when your page has its own |
| `fillable` | offer the fill form while editing a template |
| `onData` | called when somebody changes a value in the fill form |

Colours, radius and fonts are CSS variables that start with `--dx-`, so the editor can take the look of the
page around it. You can also leave the interface out and drive the editor with commands.

## Commands and events

Everything a person can do is one command, whichever button, menu or key starts it.

```ts
await editor.commands.execute('docier.command.format.bold')
await editor.commands.execute('docier.command.insert.table', { rows: 3, columns: 4 })

editor.commands.describe('docier.command.table.deleteRow')
editor.commands.shortcutOf('docier.command.format.bold')
editor.commands.list()
```

`describe` tells you whether a command can run, and why not. Running a blocked command returns the same
reason. Shortcuts can be changed or switched off:

```ts
editor.updateConfig({ keyboard: { bindings: { 'Ctrl+M': 'format.bold', 'Ctrl+B': '' } } })
```

`editor.changed` is true while there are unsaved edits. When you save, take a checkpoint first and call it once
the file is stored, so anything typed in between still counts as unsaved:

```ts
const stored = editor.checkpoint()
await upload(await editor.document.save())
stored()
```

Events are named `docier:<area>:<what happened>`:

```ts
editor.events.on('docier:doc:change', () => scheduleSave())
editor.events.on('docier:selection:change', () => showState(editor.look()))
editor.events.on('docier:doc:beforechange', (event) => {
  if (locked) event.preventDefault()
})
```

## Exporting

PDF export is a separate entry point, so an application that never exports never loads it.

```ts
import { exportPdf } from 'docier-web/pdf'

const { bytes, losses } = await exportPdf(editor.layout, { pdfa: 'a-2b' })
```

To turn a `.docx` file into a PDF without opening an editor, give it the bytes and a font library:

```ts
import { docxToPdf } from 'docier-web/pdf'

const { bytes, pages, losses } = await docxToPdf(docx, { fonts })
```

The exporter renders the same computed layout the screen renders. It does not re-run layout, re-measure
text, or consult the document for any position. That is what makes the screen and the printed page agree
rather than approximately agree. Glyph advances come from the same font measurement the layout used, and
a font whose metrics disagree is reported rather than substituted.

Output is deterministic: the same document produces byte-identical bytes, verified across separate
processes. Missing fonts and missing images are reported as losses rather than silently omitted.

Printing is available too, with page ranges shared by the print and PDF paths.

### A picture of one page

```ts
import { renderPagePreview } from 'docier-web'

await renderPagePreview(element, docxBytes, { fonts, width: 220 })
```

Draws the first page (or `page`) at the given width, for lists and galleries, without starting an editor.

## Document templates

A placeholder is a Word **content control** whose tag is `docier:field:<key>`. The other kinds are `image`,
`loop` (repeat for each row) and `if` (show only when). Templates stay ordinary `.docx` files that open in
Word. Old `{{key}}` text becomes a real placeholder when a template is opened.

```ts
const editor = createEditor('#editor', { layout: { fonts }, tokenization: { enabled: true } })
mountInterface(editor, { mode: 'template', fillable: true })
editor.placeholders.update({ catalogue })
```

People insert placeholders by typing `{{` or `/`, or from the side panel. Each one can have a format, which
is saved in its tag after a `|`: dates (`short`, `long`, `month`, `year`, `iso`), numbers (`number`,
`number2`, `plain`), letter case (`upper`, `lower`, `title`, `sentence`) and picture width (`w40` is 40 mm).
A date given as `2026-03-08` is written `08.03.2026` unless the placeholder asks for another format.

`editor.placeholders.update({ mode, data })` chooses what the page shows: `names`, `samples`, or `data`.

Filling needs no browser and no network:

```ts
import { fillTemplate } from 'docier-web/tokens'

const { bytes, filled, missing, failedImages } = await fillTemplate({ template, catalogue, data, locale: 'ro-RO' })
```

In the fill form, a catalogue entry with `readOnly: true` is shown but cannot be changed, for values your own
system adds later.

A missing value is left empty in the file and listed in `missing`, so you can stop before printing.

## What it handles

- **Text:** fonts, sizes, colours, highlight, styles, spacing, indents, tabs, borders, shading, links,
  symbols, find and replace.
- **Tables:** resize, merge, split, nest, sort, style, repeat the header row, split rows over pages.
- **Lists:** bullets, numbers, multilevel lists, own formats and start values.
- **Pictures:** paste, drop, resize, align, wrap, move, replace.
- **Pages:** size, orientation, margins, columns, sections, page colour, borders, watermark, headers and
  footers with first, odd and even pages, and page numbers.
- **Files:** what docier does not know is kept as it was. The same edits always give the same file.

There are no comments, reviews or spelling tools. A document that has change tracking switched on can be
opened and edited, but new edits are **not** recorded as tracked changes.

## Fonts

Fonts are not in the package. `createFontLibrary({ base })` reads them from a folder you serve and uses the
same files to measure, to draw on screen and to put in the PDF, so all three agree.

By default it expects these free fonts, which have the same letter widths as the Office ones:

| Files | Stand in for |
|---|---|
| `Carlito-*.ttf` | Calibri |
| `Caladea-*.ttf` | Cambria |
| `LiberationSans-*.ttf`, `LiberationSerif-*.ttf`, `LiberationMono-*.ttf` | Arial, Times New Roman, Courier New |
| `DejaVuSans*.ttf`, `DejaVuSerif*.ttf`, `DejaVuSansMono*.ttf` | Verdana, and letters the others lack |

Pass `families` to serve your own. A family is loaded only when a document uses it.

## Requirements

Chrome and Edge 120+, Firefox 121+, Safari 17.4+. There are no polyfills for older browsers.

## Working on docier

```
npm install
npm run build
npm test
npm run test:browser
```

`test:browser` drives a real Chromium with mouse and keyboard, including a run of random edits that checks
the caret, undo and saving after each step. `SOAK_RUNS=40 SOAK_STEPS=300 npx playwright test soak` makes it
longer.

## Architecture

For contributors, and for anyone who wants to know why the page you see is the page that prints.

There is one layout engine and two renderers. The engine produces an immutable layout result in
millipoints; the screen renderer paints it into the DOM and the PDF exporter paints it into a file. No CSS
takes part in layout, the point-to-pixel conversion happens in exactly one place, and zoom is a paint
scale that never triggers a re-layout. The constraint is enforced by a test that fails if the renderer
imports the layout layer, so the two cannot drift apart through inattention.

The document model is a typed view over the parsed XML rather than a structure rebuilt from it. That is
what lets unmodelled markup survive an edit, and it is why an unknown element in a contract is still
there after a save.

## Licence

Dual-licensed: **AGPL-3.0-only** for open source, or a **commercial licence** for proprietary use.

The AGPL covers use over a network, so it applies to a hosted product as well as a distributed one. If
that does not suit your project, a commercial licence is available. See `LICENSE` and `COMMERCIAL.md`.
