import * as vscode from 'vscode';

/**
 * Where images added in the WYSIWYG editor are stored.
 *
 * A dropped, pasted or picked image file is copied into an `assets` folder next
 * to the note and linked with a relative path, `![photo](assets/photo.png)`, so
 * the note and its images can be moved or committed together. An image that is
 * already inside the note's folder (e.g. dragged from the explorer) is linked
 * where it is, without a copy.
 */

export const ASSETS_FOLDER = 'assets';

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'];

export interface InsertedImage {
  src: string;
  alt: string;
}

export interface ImageFile {
  name: string;
  type: string;
  data: Uint8Array;
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/avif': 'avif',
};

/** The folder holding the note, or undefined for an unsaved (untitled) note. */
export function documentFolder(document: vscode.TextDocument): vscode.Uri | undefined {
  return document.isUntitled ? undefined : vscode.Uri.joinPath(document.uri, '..');
}

/** Copies image files sent by the webview (drop or paste) into the assets folder. */
export async function saveImageFiles(document: vscode.TextDocument, files: ImageFile[]): Promise<InsertedImage[]> {
  const folder = requireFolder(document);
  if (!folder) {
    return [];
  }
  const images: InsertedImage[] = [];
  for (const file of files) {
    const target = await writeAsset(folder, fileName(file.name, file.type), toBytes(file.data));
    images.push(imageFor(folder, target));
  }
  return images;
}

/** Links images by location: in place when inside the note's folder, otherwise copied into assets. */
export async function linkImageUris(document: vscode.TextDocument, uris: vscode.Uri[]): Promise<InsertedImage[]> {
  const folder = requireFolder(document);
  if (!folder) {
    return [];
  }
  const images: InsertedImage[] = [];
  for (const uri of uris) {
    if (isInside(folder, uri)) {
      images.push(imageFor(folder, uri));
      continue;
    }
    const name = uri.path.split('/').pop() ?? 'image';
    const target = await writeAsset(folder, fileName(name, ''), await vscode.workspace.fs.readFile(uri));
    images.push(imageFor(folder, target));
  }
  return images;
}

/** The toolbar's Image button: a native file picker, starting in the note's folder. */
export async function pickImages(document: vscode.TextDocument): Promise<InsertedImage[]> {
  const folder = requireFolder(document);
  if (!folder) {
    return [];
  }
  const uris = await vscode.window.showOpenDialog({
    canSelectMany: true,
    defaultUri: folder,
    openLabel: 'Insert',
    title: 'Insert image',
    filters: { Images: IMAGE_EXTENSIONS },
  });
  return uris ? linkImageUris(document, uris) : [];
}

function requireFolder(document: vscode.TextDocument): vscode.Uri | undefined {
  const folder = documentFolder(document);
  if (!folder) {
    void vscode.window.showWarningMessage('Save the note first, so its images can be stored next to it.');
  }
  return folder;
}

/** Writes into assets/ under a free name; an identical file already there is reused. */
async function writeAsset(folder: vscode.Uri, name: string, data: Uint8Array): Promise<vscode.Uri> {
  const assets = vscode.Uri.joinPath(folder, ASSETS_FOLDER);
  await vscode.workspace.fs.createDirectory(assets);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 0; ; n++) {
    const target = vscode.Uri.joinPath(assets, n === 0 ? name : `${stem}-${n}${ext}`);
    let existing: Uint8Array;
    try {
      existing = await vscode.workspace.fs.readFile(target);
    } catch {
      await vscode.workspace.fs.writeFile(target, data);
      return target;
    }
    if (sameBytes(existing, data)) {
      return target;
    }
  }
}

/** A file name that needs no escaping in markdown: no spaces or brackets. */
export function fileName(original: string, mimeType: string): string {
  const base = original.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  let stem = (dot > 0 ? base.slice(0, dot) : base)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|-+$/g, '');
  let ext = dot > 0 ? base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  if (!ext) {
    ext = MIME_EXTENSIONS[mimeType] ?? 'png';
  }
  // Pasted screenshots usually arrive as "image.png".
  if (!stem || stem.toLowerCase() === 'image') {
    stem = `image-${timestamp()}`;
  }
  return `${stem}.${ext}`;
}

function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function imageFor(folder: vscode.Uri, uri: vscode.Uri): InsertedImage {
  const relative = uri.path.slice(folder.path.replace(/\/$/, '').length + 1);
  const name = relative.split('/').pop() ?? '';
  return {
    src: relative.split('/').map(encodeURIComponent).join('/'),
    alt: name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim(),
  };
}

function isInside(folder: vscode.Uri, uri: vscode.Uri): boolean {
  const prefix = folder.path.replace(/\/$/, '') + '/';
  return uri.scheme === folder.scheme && uri.authority === folder.authority && uri.path.startsWith(prefix);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** Webview messages may deliver typed arrays as plain objects or arrays, depending on the VS Code version. */
function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (Array.isArray(data)) {
    return Uint8Array.from(data);
  }
  if (data && typeof data === 'object') {
    return Uint8Array.from(Object.values(data as Record<string, number>));
  }
  return new Uint8Array();
}
