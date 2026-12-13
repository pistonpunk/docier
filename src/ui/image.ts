import type { Ui } from './context.js';

const TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/bmp';

const pickFile = (accept: string): Promise<File | undefined> =>
  new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? undefined));
    input.addEventListener('cancel', () => resolve(undefined));
    input.click();
  });

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
};

const asPng = async (file: File): Promise<Blob> => {
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.naturalWidth || 800;
    canvas.height = picture.naturalHeight || 600;
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob === null ? reject(new Error('no image')) : resolve(blob)), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
};

export const readImage = async (
  ui: Ui,
): Promise<{ bytes: Uint8Array; contentType: string; extension: string; name: string } | undefined> => {
  const file = await pickFile(TYPES);
  if (file === undefined) return undefined;
  try {
    const blob = file.type in EXTENSIONS ? file : await asPng(file);
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      contentType: blob.type,
      extension: EXTENSIONS[blob.type] ?? 'png',
      name: file.name.replace(/\.[^.]+$/, ''),
    };
  } catch {
    ui.notify(ui.t('badImage'));
    return undefined;
  }
};

export const chooseImage = async (ui: Ui): Promise<void> => {
  const image = await readImage(ui);
  if (image === undefined) ui.focus();
  else if (!(await ui.run('object.insertImage', image))) ui.notify(ui.t('badImage'));
};

export const replaceImage = async (ui: Ui): Promise<void> => {
  const image = await readImage(ui);
  if (image === undefined) ui.focus();
  else if (!(await ui.run('object.changeImage', image))) ui.notify(ui.t('badImage'));
};
