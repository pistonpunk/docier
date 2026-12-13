import type { CommandDefinition, CommandRegistry, Disposable } from '../../api/types.js';
import { decorationCommands } from './decoration.js';
import { documentCommands } from './document.js';
import type { DocumentAreaHost } from './document.js';
import { findCommands } from './find.js';
import { insertCommands } from './insert.js';
import { linkCommands } from './link.js';
import { numberingCommands } from './numbering.js';
import { pictureCommands } from './picture.js';
import { pageCommands } from './page.js';
import { paragraphCommands } from './paragraph.js';
import { placeholderCommands } from './placeholder.js';
import { regionCommands } from './region.js';
import { styleCommands } from './style.js';
import { installAll } from './support.js';
import { tableCommands } from './table.js';
import { themeCommands } from './theme.js';
import type { AreaHost } from './support.js';

export type { AreaHost } from './support.js';
export type { DocumentAreaHost, DocumentIo } from './document.js';
export { documentCommands } from './document.js';
export { pageCommands } from './page.js';
export { paragraphCommands } from './paragraph.js';
export { styleCommands } from './style.js';
export { regionCommands } from './region.js';
export { insertCommands } from './insert.js';
export { numberingCommands } from './numbering.js';
export { pictureCommands } from './picture.js';
export { tableCommands } from './table.js';
export { themeCommands } from './theme.js';

export const areaCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  ...documentCommands(host as DocumentAreaHost),
  ...pageCommands(host),
  ...paragraphCommands(host),
  ...styleCommands(host),
  ...decorationCommands(host),
  ...findCommands(host),
  ...insertCommands(host),
  ...linkCommands(host),
  ...placeholderCommands(host),
  ...numberingCommands(host),
  ...tableCommands(host),
  ...pictureCommands(host),
  ...regionCommands(host),
  ...themeCommands(host),
];

export const installAreaCommands = (
  registry: CommandRegistry,
  host: AreaHost,
): readonly Disposable[] => installAll(registry, areaCommands(host));
