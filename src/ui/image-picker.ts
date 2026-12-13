import { createDisposableStore } from './dom.js';
import { dialogText } from './dialog.js';
import type { ChromeContext } from './types.js';

import { PICTURE_DIALOG_NAME } from './dialog-names.js';
export { PICTURE_DIALOG_NAME };

import type { InsertImageArgs } from '../edit/areas/picture.js';
import { IMAGE_ACCEPT, imageArgsOf } from '../edit/image-file.js';

export interface ImagePickerOptions {
  readonly context: ChromeContext;
  readonly insert: (request: InsertImageArgs) => void;
  readonly pick?: ((accept: string) => Promise<File | undefined>) | undefined;
}

export interface ImagePickerHandle {
  readonly element: HTMLInputElement;
  open(): void;
  dispose(): void;
}

export const createImagePicker = (options: ImagePickerOptions): ImagePickerHandle => {
  const { context } = options;
  const doc = context.host.ownerDocument;
  const store = createDisposableStore();
  let busy = false;

  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_ACCEPT;
  input.setAttribute('data-docier-part', 'picture-input');
  input.hidden = true;
  input.style.position = 'fixed';
  input.style.left = '-10000px';
  (options.pick === undefined ? (doc.querySelector('[data-docier-portal]') ?? doc.body) : doc.body).appendChild(input);

  const announce = (message: string): void => {
    context.run('flushMessage', { message });
  };

  const accept = async (file: File): Promise<void> => {
    const args = await imageArgsOf(file).catch(() => undefined);
    if (args === undefined) {
      announce(dialogText(context, 'ui.picture.unsupported', `${file.name} cannot be read as a picture`));
      return;
    }
    options.insert(args);
  };

  store.listen(input, 'change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file === undefined) return;
    void accept(file);
  });

  const open = (): void => {
    if (busy) return;
    if (options.pick === undefined) {
      input.click();
      return;
    }
    busy = true;
    void options.pick(input.accept)
      .then((file) => {
        busy = false;
        if (file !== undefined) return accept(file);
        return undefined;
      })
      .catch(() => {
        busy = false;
      });
  };

  return {
    element: input,
    open,
    dispose: () => {
      store.dispose();
      if (input.parentNode !== null) input.parentNode.removeChild(input);
    },
  };
};
