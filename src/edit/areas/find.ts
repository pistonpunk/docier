import type { CommandDefinition } from '../../api/types.js';
import { docPos } from '../../layout/index.js';
import { findAll } from '../find.js';
import type { FindQuery } from '../find.js';
import { deleteRangeIn, insertTextAt } from '../mutation.js';
import { caretSelection } from '../selection.js';
import { areaCommand, writingAt } from './support.js';
import type { AreaHost, AreaSpec } from './support.js';

export interface ReplaceArgs extends FindQuery {
  readonly by: string;
  readonly index?: number | undefined;
}

const replaceSpec: AreaSpec<ReplaceArgs> = {
  id: 'docier.command.edit.replace',
  label: 'Replace',
  category: 'edit',
  permissions: ['edit'],
  enabledIn: (host, args) => args !== undefined && findAll(host.session, args).length > 0,
  reason: () => 'Nothing to replace',
  run: (host, args) => {
    const { session } = host;
    const all = findAll(session, args);
    const wanted = args.index === undefined ? all : all.slice(args.index, args.index + 1);
    const [first] = wanted;
    if (first === undefined) return false;
    return writingAt(host, () => {
      for (const range of [...wanted].reverse()) {
        const target = session.resolve(range.start);
        if (target === undefined) continue;
        const { element } = target.slot;
        const length = range.end - range.start;
        insertTextAt(session.model, element, target.offset + 1, args.by);
        deleteRangeIn(
          session.model,
          element,
          target.offset + 1 + args.by.length,
          target.offset + length + args.by.length,
        );
        deleteRangeIn(session.model, element, target.offset, target.offset + 1);
      }
      const at = docPos(first.start + args.by.length);
      host.setSelection(caretSelection(at, 'downstream', host.selection.page), 'input');
      return true;
    });
  },
};

export const findCommands = (host: AreaHost): readonly CommandDefinition<never, void>[] => [
  areaCommand<ReplaceArgs>(host, replaceSpec),
];
