import type { Editor } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

// Images, stored as plain markdown: ![alt](assets/photo.png)
//
// The editor itself only knows how to show them. Where an image file goes when
// it is dropped, pasted or picked from the toolbar is up to the host (the VS
// Code extension copies it into an `assets` folder next to the note), so each
// host passes an ImageHost to createEditor. Without one, images still render
// but can't be added.

export interface InsertedImage {
  /** Stored in the markdown, usually a path relative to the note. */
  src: string;
  alt?: string;
}

export interface ImageHost {
  /** Turns a stored src (e.g. a relative path) into a URL the page can load. */
  resolveSrc?(src: string): string;
  /** Stores image files dropped or pasted into the editor. */
  saveFiles?(files: File[]): Promise<InsertedImage[]>;
  /** Images dragged from somewhere that only gives their location (VS Code's explorer). */
  linkUris?(uris: string[]): Promise<InsertedImage[]>;
  /** Shows a file picker for the toolbar's Image button. Falls back to <input type="file">. */
  pickImages?(): Promise<InsertedImage[]>;
}

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXTENSIONS.test(file.name);
}

function imageUris(data: DataTransfer): string[] {
  return (data.getData('text/uri-list') || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && IMAGE_EXTENSIONS.test(line.split(/[?#]/)[0]));
}

/** Inserts images at `pos` (or the selection), each followed by the cursor. */
export function insertImages(editor: Editor, images: InsertedImage[], pos?: number): void {
  if (images.length === 0) {
    return;
  }
  const content = images.map(({ src, alt }) => ({ type: 'image', attrs: { src, alt: alt ?? null } }));
  const chain = editor.chain().focus();
  if (pos === undefined) {
    chain.insertContent(content).run();
  } else {
    chain.insertContentAt(Math.min(pos, editor.state.doc.content.size), content).run();
  }
}

function getHost(editor: Editor): ImageHost {
  return (editor.extensionManager.extensions.find((e) => e.name === 'image')?.options.host ?? {}) as ImageHost;
}

/** Whether the host lets the user add images (shows the toolbar button). */
export function canAddImages(editor: Editor): boolean {
  const host = getHost(editor);
  return Boolean(host.pickImages || host.saveFiles);
}

/** The toolbar's Image button. */
export async function pickAndInsertImages(editor: Editor): Promise<void> {
  const host = getHost(editor);
  const pos = editor.state.selection.from;
  let images: InsertedImage[] = [];
  if (host.pickImages) {
    images = await host.pickImages();
  } else if (host.saveFiles) {
    const files = await chooseFiles();
    images = files.length ? await host.saveFiles(files) : [];
  }
  insertImages(editor, images, pos);
}

function chooseFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.addEventListener('change', () => resolve([...(input.files ?? [])].filter(isImageFile)));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

function resolveWith(host: ImageHost, src: string | null): string {
  if (!src) {
    return '';
  }
  return host.resolveSrc ? host.resolveSrc(src) : src;
}

export const Images = Image.extend<{ host: ImageHost } & Record<string, any>>({
  addOptions() {
    return {
      ...this.parent?.(),
      // Inline, like markdown images, so text around an image round-trips.
      inline: true,
      // Show existing ![](data:…) images instead of dropping them.
      allowBase64: true,
      host: {},
    };
  },

  addNodeView() {
    const host: ImageHost = this.options.host;
    return ({ node }) => {
      const img = document.createElement('img');
      const apply = (attrs: Record<string, any>) => {
        img.src = resolveWith(host, attrs.src);
        img.alt = attrs.alt ?? '';
        if (attrs.title) {
          img.title = attrs.title;
        } else {
          img.removeAttribute('title');
        }
        // The stored src, for tests and for anyone inspecting the page.
        img.dataset.src = attrs.src ?? '';
      };
      apply(node.attrs);
      return {
        dom: img,
        update: (updated) => {
          if (updated.type !== node.type) {
            return false;
          }
          apply(updated.attrs);
          return true;
        },
      };
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const host: ImageHost = this.options.host;
    const failed = (error: unknown) => console.error('Could not add image', error);

    const handleFiles = (view: EditorView, files: File[], pos?: number): boolean => {
      if (!host.saveFiles || files.length === 0) {
        return false;
      }
      host.saveFiles(files).then((images) => insertImages(editor, images, pos), failed);
      return true;
    };

    return [
      new Plugin({
        key: new PluginKey('imageDrop'),
        props: {
          handleDrop(view, event, _slice, moved) {
            const data = event.dataTransfer;
            if (moved || !data) {
              return false;
            }
            const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            const files = [...data.files].filter(isImageFile);
            if (files.length) {
              event.preventDefault();
              return handleFiles(view, files, pos);
            }
            const uris = imageUris(data);
            if (uris.length && host.linkUris) {
              event.preventDefault();
              host.linkUris(uris).then((images) => insertImages(editor, images, pos), failed);
              return true;
            }
            return false;
          },
          handlePaste(view, event) {
            const files = [...(event.clipboardData?.files ?? [])].filter(isImageFile);
            if (!files.length) {
              return false;
            }
            event.preventDefault();
            return handleFiles(view, files);
          },
        },
      }),
    ];
  },
});
