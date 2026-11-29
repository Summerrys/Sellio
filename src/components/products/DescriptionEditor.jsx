import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, useEditorState, EditorContent, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Node } from '@tiptap/core';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { Fragment, Slice } from '@tiptap/pm/model';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Heading from '@tiptap/extension-heading';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Underline from '@tiptap/extension-underline';
import HardBreak from '@tiptap/extension-hard-break';
import TextAlign from '@tiptap/extension-text-align';
import { BulletList, OrderedList, ListItem, ListKeymap } from '@tiptap/extension-list';
import { Placeholder, UndoRedo, Gapcursor, TrailingNode } from '@tiptap/extensions';
import { toast } from 'sonner';
import { AlignCenter, ImagePlus, List, ListOrdered, Loader2, Trash2 } from 'lucide-react';
import { getSupabase } from '@/lib/supabaseClient';
import { shrinkImage, PHOTO_MAX_SIDE, LONG_CACHE, UnreadablePhotoError, UNREADABLE_PHOTO_MESSAGE } from '@/lib/imageShrink';
import { MAX_PHOTOS, MAX_LABELS, MAX_LABEL_CHARS, MIN_PHOTO_WIDTH, MAX_PHOTO_WIDTH, descriptionText, isPlainDoc, fromPlainText } from '@/lib/richDescription';
import { useAppText, appT } from '@/lib/appText';
import { docFromEditor, editorFromDoc, photoRatio } from './descriptionEditorDoc';

// An item's description with formatting and photos (Alvin, 29 Nov 2026; src/lib/richDescription.js):
// type anywhere; Heading, Bold, Italic, Underline, Centre and lists above; the round photo
// button puts photos where the cursor is (10 at most). Tap a photo to select it: drag a corner
// to resize it, the bin removes it, and a tap on the photo puts a label there, which buyers
// read by tapping its dot. Loaded only with the item form (ProductFormBasic.jsx).
//
// onChange({ description_doc, description }): description_doc is null while it's only plain
// paragraphs (they save as plain words, as before). onUploadingChange(true) while a photo is
// still on its way: the form waits for it before saving. photos.uploaded collects every photo
// this editor put in storage (the form removes those it didn't keep); photos.known(url) says
// whether a pasted photo is this item's own (others' are left out).

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

async function uploadPhoto(blob, tenantId) {
  const photo = await shrinkImage(blob, { maxSide: PHOTO_MAX_SIDE });
  const supabase = await getSupabase();
  const path = `${tenantId}/descriptions/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${photo.ext}`;
  const { error } = await supabase.storage.from('product-images').upload(path, photo.blob, {
    contentType: photo.type, upsert: false, cacheControl: LONG_CACHE,
  });
  if (error) throw new Error(error.message);
  return supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl;
}

// The photo's own width and height (and a preview to show while it uploads).
function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ preview: url, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new UnreadablePhotoError()); };
    img.src = url;
  });
}

function countPhotos(doc) {
  let n = 0;
  doc.descendants((node) => { if (node.type.name === 'photo') n += 1; return node.type.name !== 'photo'; });
  return n;
}

// ── A photo in the description ──

function PhotoView({ node, selected, updateAttributes, deleteNode, editor }) {
  const { t } = useAppText();
  const { url, preview, width, ratio, labels, uploadId } = node.attrs;
  const list = Array.isArray(labels) ? labels : [];
  const frame = useRef(null);
  const wrapper = useRef(null);
  const selectedAtDown = useRef(false);
  const [draftWidth, setDraftWidth] = useState(null);
  const [editing, setEditing] = useState(null); // the label being written
  const editable = editor.isEditable;

  // Deselected: done with labels, and a label left empty goes.
  useEffect(() => {
    if (selected) return;
    setEditing(null);
    if (list.some((label) => !String(label.text || '').trim())) {
      updateAttributes({ labels: list.filter((label) => String(label.text || '').trim()) });
    }
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const placeLabel = (event) => {
    if (!editable || !selectedAtDown.current || uploadId || editing != null) return;
    if (list.length >= MAX_LABELS) {
      toast.info(t('Up to {count} labels on a photo.', { count: MAX_LABELS }));
      return;
    }
    const box = frame.current.getBoundingClientRect();
    const x = clamp(((event.clientX - box.left) / Math.max(1, box.width)) * 100, 0, 100);
    const y = clamp(((event.clientY - box.top) / Math.max(1, box.height)) * 100, 0, 100);
    updateAttributes({ labels: [...list, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, text: '' }] });
    setEditing(list.length);
  };

  const setLabelText = (text) => {
    updateAttributes({ labels: list.map((label, i) => (i === editing ? { ...label, text: text.slice(0, MAX_LABEL_CHARS) } : label)) });
  };
  const finishLabel = () => {
    if (!String(list[editing]?.text || '').trim()) updateAttributes({ labels: list.filter((_, i) => i !== editing) });
    setEditing(null);
  };
  const removeLabel = () => {
    updateAttributes({ labels: list.filter((_, i) => i !== editing) });
    setEditing(null);
  };

  // Drag a corner: the photo grows or shrinks from its middle (it sits centred).
  const startResize = (side) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    const root = wrapper.current?.closest('.ProseMirror');
    const style = root ? getComputedStyle(root) : null;
    const full = Math.max(1, (root?.clientWidth || 1) - (style ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : 0));
    const startX = event.clientX;
    const target = event.currentTarget;
    let latest = width;
    try { target.setPointerCapture(event.pointerId); } catch { /* no capture: moves still arrive while over it */ }
    const move = (e) => {
      const dx = (e.clientX - startX) * (side === 'right' ? 1 : -1);
      latest = clamp(width + ((dx * 2) / full) * 100, MIN_PHOTO_WIDTH, MAX_PHOTO_WIDTH);
      setDraftWidth(latest);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setDraftWidth(null);
      updateAttributes({ width: Math.round(latest) });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const shownWidth = draftWidth ?? width;
  const showTools = selected && editable && !uploadId;
  const handle = (side, vertical) => (
    <button
      type="button"
      aria-label={t('Resize photo')}
      onPointerDown={startResize(side)}
      className="absolute w-7 h-7 flex items-center justify-center touch-none"
      style={{ [side]: -14, [vertical]: -14, cursor: side === vertical || (side === 'left' && vertical === 'top') ? 'nwse-resize' : 'nesw-resize' }}
      data-resize={side}
    >
      <span className="block w-3.5 h-3.5 rounded bg-white border-2" style={{ borderColor: 'rgb(var(--color-primary))' }} />
    </button>
  );

  return (
    <NodeViewWrapper
      ref={wrapper}
      className="sellio-desc-photo"
      data-photo=""
      contentEditable={false}
      style={{ width: `${shownWidth}%`, marginLeft: 'auto', marginRight: 'auto' }}
    >
      <div
        ref={frame}
        className="relative rounded-md"
        style={{
          aspectRatio: String(ratio || 1),
          outline: selected ? '2px solid rgb(var(--color-primary))' : 'none',
          outlineOffset: 2,
        }}
        onPointerDown={() => { selectedAtDown.current = selected; }}
        onClick={placeLabel}
      >
        <img src={url || preview || ''} alt="" draggable={false} className="w-full h-full object-cover rounded-md bg-slate-100 select-none" />
        {uploadId && (
          <div className="absolute inset-0 rounded-md bg-white/55 flex items-center justify-center" aria-label={t('Uploading photo…')}>
            <Loader2 className="w-6 h-6 animate-spin text-slate-600" />
          </div>
        )}
        {list.map((label, i) => (
          <React.Fragment key={i}>
            <button
              type="button"
              aria-label={label.text || t('Label')}
              onClick={(e) => { e.stopPropagation(); if (showTools) setEditing(i); }}
              className="absolute w-[18px] h-[18px] rounded-full bg-white border-[5px] -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${label.x}%`, top: `${label.y}%`, borderColor: 'rgb(var(--color-primary))', boxShadow: '0 1px 3px rgba(15,23,42,.35)', pointerEvents: showTools ? 'auto' : 'none' }}
            />
            {showTools && (label.text || editing === i) && (
              <span
                className="absolute px-2 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold leading-4 pointer-events-none max-w-[60%] w-max"
                style={{
                  top: `${label.y}%`,
                  ...(label.x < 60 ? { left: `calc(${label.x}% + 14px)` } : { right: `calc(${100 - label.x}% + 14px)` }),
                  transform: 'translateY(-50%)',
                }}
              >
                {label.text || '…'}
              </span>
            )}
          </React.Fragment>
        ))}
        {showTools && (
          <>
            {handle('left', 'top')}
            {handle('right', 'top')}
            {handle('left', 'bottom')}
            {handle('right', 'bottom')}
            <button
              type="button"
              aria-label={t('Remove this photo')}
              onClick={(e) => { e.stopPropagation(); deleteNode(); }}
              className="absolute right-2 top-2 w-7 h-7 rounded-full flex items-center justify-center text-white"
              style={{ background: 'rgba(15,23,42,.6)' }}
            >
              <Trash2 className="w-[15px] h-[15px]" />
            </button>
          </>
        )}
      </div>
      {showTools && editing == null && (
        <p className="mt-3.5 text-xs leading-[17px] text-slate-500 text-center">
          {t('Drag a corner to resize. Tap the photo where a label goes; buyers tap the dot to read it.')}
        </p>
      )}
      {showTools && editing != null && list[editing] && (
        <div className="mt-2 flex items-center gap-2">
          <input
            autoFocus
            value={list[editing].text}
            maxLength={MAX_LABEL_CHARS}
            onChange={(e) => setLabelText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finishLabel(); } }}
            placeholder={t('What’s here? e.g., Hand-stitched edge')}
            aria-label={t('Label')}
            className="flex-1 min-w-0 h-9 rounded-md border border-slate-200 bg-white px-3 text-base md:text-sm text-slate-900 focus:outline-none focus:ring-1"
          />
          <button type="button" onClick={finishLabel} className="h-9 px-3 rounded-md text-sm font-medium text-white" style={{ background: 'var(--color-primary-gradient)' }}>
            {t('Done')}
          </button>
          <button type="button" onClick={removeLabel} aria-label={t('Remove label')} className="h-9 w-9 flex-shrink-0 rounded-md border border-red-200 text-red-500 flex items-center justify-center">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

// The photo node: a block on its own, selected with a tap. Only this item's own photos come in
// by pasting (another item's description could take this one's photos away when it's saved).
function photoExtension({ known }) {
  return Node.create({
    name: 'photo',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return {
        url: { default: null, rendered: false },
        width: { default: MAX_PHOTO_WIDTH, rendered: false },
        ratio: { default: 1, rendered: false },
        labels: { default: [], rendered: false },
        preview: { default: null, rendered: false }, // while uploading, not saved
        uploadId: { default: null, rendered: false }, // while uploading, not saved
      };
    },
    parseHTML() {
      return [{
        tag: 'figure[data-sellio-photo]',
        getAttrs: (el) => {
          let labels = [];
          try { labels = JSON.parse(el.getAttribute('data-labels') || '[]'); } catch { labels = []; }
          return {
            url: el.getAttribute('data-url'),
            width: Number(el.getAttribute('data-width')) || MAX_PHOTO_WIDTH,
            ratio: Number(el.getAttribute('data-ratio')) || 1,
            labels: Array.isArray(labels) ? labels : [],
          };
        },
      }];
    },
    renderHTML({ node }) {
      return ['figure', {
        'data-sellio-photo': '',
        'data-url': node.attrs.url || '',
        'data-width': String(node.attrs.width),
        'data-ratio': String(node.attrs.ratio),
        'data-labels': JSON.stringify(node.attrs.labels || []),
      }];
    },
    addNodeView() {
      return ReactNodeViewRenderer(PhotoView);
    },
    addProseMirrorPlugins() {
      // Pasted photos: this item's own, as many as there's room for (10 in all).
      const keep = (fragment, room) => {
        const nodes = [];
        fragment.forEach((child) => {
          if (child.type.name === 'photo') {
            if (child.attrs.url && known(child.attrs.url) && room.left > 0) {
              room.left -= 1;
              nodes.push(child.type.create({ ...child.attrs, preview: null, uploadId: null }));
            }
          } else if (child.isText || child.isLeaf) {
            nodes.push(child);
          } else {
            nodes.push(child.copy(keep(child.content, room)));
          }
        });
        return Fragment.fromArray(nodes);
      };
      return [new Plugin({
        key: new PluginKey('sellioPhotoPaste'),
        props: {
          transformPasted: (slice, view) => new Slice(keep(slice.content, { left: MAX_PHOTOS - countPhotos(view.state.doc) }), slice.openStart, slice.openEnd),
        },
      })];
    },
  });
}

function ToolButton({ label, active, disabled, onClick, children, wide = false }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keeps the cursor (and the phone's keyboard)
      onClick={onClick}
      className={`h-8 ${wide ? 'px-2.5' : 'w-8'} rounded-md flex items-center justify-center text-[13px] text-slate-900 disabled:opacity-40 ${active ? 'bg-slate-900 text-white' : 'bg-slate-100 hover:bg-slate-200'}`}
    >
      {children}
    </button>
  );
}

export default function DescriptionEditor({
  value = null,
  plainText = '',
  onChange,
  tenantId,
  placeholder = '',
  editable = true,
  onUploadingChange,
  photos,
}) {
  const { t } = useAppText();
  const fileRef = useRef(null);
  const pending = useRef(new Set());
  const focusedOnce = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onUploadingRef = useRef(onUploadingChange);
  onUploadingRef.current = onUploadingChange;
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const addFilesRef = useRef(null);

  const initial = useMemo(() => editorFromDoc(value || fromPlainText(plainText)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const extensions = useMemo(() => [
    Document, Text, Bold, Italic, Underline, HardBreak,
    Paragraph.configure({ HTMLAttributes: { class: 'sellio-desc-p' } }),
    Heading.configure({ levels: [2], HTMLAttributes: { class: 'sellio-desc-heading' } }),
    BulletList, OrderedList, ListKeymap,
    ListItem.extend({ content: 'paragraph' }),
    TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center'] }),
    Placeholder.configure({ placeholder }),
    UndoRedo, Gapcursor, TrailingNode,
    photoExtension({ known: (url) => !!photosRef.current?.known?.(url) }),
  ], []); // eslint-disable-line react-hooks/exhaustive-deps

  const report = useCallback((editor) => {
    const doc = docFromEditor(editor.getJSON());
    const description = descriptionText(doc) || '';
    onChangeRef.current?.({ description_doc: isPlainDoc(doc) ? null : doc, description });
  }, []);

  const editor = useEditor({
    extensions,
    content: initial,
    editable,
    immediatelyRender: true,
    onUpdate: ({ editor: e }) => report(e),
    onFocus: () => { focusedOnce.current = true; },
    editorProps: {
      attributes: { 'aria-label': t('Description'), class: 'sellio-desc-editor', 'data-testid': 'description-editor' },
      // Photos dropped or pasted as files go in like the photo button's.
      handlePaste: (_view, event, slice) => {
        const files = [...(event.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type));
        // Only photos that can't come in (another item's, or no room): nothing happens.
        if (!files.length) return !!slice && slice.size === 0 && !!event.clipboardData?.getData('text/html');
        addFilesRef.current?.(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = [...(event.dataTransfer?.files || [])].filter((f) => /^image\//.test(f.type));
        if (!files.length) return false;
        event.preventDefault();
        addFilesRef.current?.(files);
        return true;
      },
    },
  }, []);

  // Without an update: nothing changed in the description.
  useEffect(() => { if (editor && editor.isEditable !== editable) editor.setEditable(editable, false); }, [editor, editable]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? {
      heading: e.isActive('heading'),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      center: e.isActive({ textAlign: 'center' }),
      bullets: e.isActive('bulletList'),
      numbers: e.isActive('orderedList'),
      inList: e.isActive('listItem'),
      photos: countPhotos(e.state.doc),
    } : null),
  });

  const setUploading = () => onUploadingRef.current?.(pending.current.size > 0);

  // Where the next photo goes: the cursor (or after a selected photo); before the seller has
  // touched the description, its end.
  const insertPhoto = (attrs) => {
    const node = { type: 'photo', attrs };
    const { selection, doc } = editor.state;
    if (!focusedOnce.current) {
      // Before an empty last paragraph (there's always one after a photo), so no gap is left.
      const last = doc.lastChild;
      const end = last && last.type.name === 'paragraph' && !last.content.size ? doc.content.size - last.nodeSize : doc.content.size;
      editor.chain().insertContentAt(end, node).run();
    } else if (selection.node?.type?.name === 'photo' || editor.isActive('listItem')) {
      const after = selection.node ? selection.to : selection.$from.after(1);
      editor.chain().insertContentAt(after, node).run();
    } else {
      editor.chain().insertContent(node).run();
    }
  };

  // The cursor goes on after the new photo (the next photo or words follow it), not onto the
  // photo itself: a tap on a selected photo places a label.
  const cursorAfter = (uploadId) => {
    const at = findUpload(uploadId);
    if (!at) return;
    const { doc } = editor.state;
    const after = Math.min(at.pos + at.node.nodeSize, doc.content.size);
    editor.view.dispatch(editor.state.tr.setSelection(Selection.near(doc.resolve(after), 1)));
  };

  const findUpload = (uploadId) => {
    let found = null;
    editor.state.doc.descendants((n, pos) => {
      if (n.type.name === 'photo' && n.attrs.uploadId === uploadId) found = { node: n, pos };
      return !found;
    });
    return found;
  };

  const addFiles = async (files) => {
    if (!editor || !tenantId) return;
    const room = MAX_PHOTOS - countPhotos(editor.state.doc);
    if (room <= 0) {
      toast.info(t('Up to {count} photos in a description.', { count: MAX_PHOTOS }));
      return;
    }
    if (files.length > room) toast.info(t('Up to {count} photos in a description.', { count: MAX_PHOTOS }));
    for (const file of files.slice(0, room)) {
      let read;
      try {
        read = await readPhoto(file);
      } catch {
        toast.error(t('This photo can’t be shown. Choose a JPG or PNG photo.'));
        continue;
      }
      const uploadId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      insertPhoto({ preview: read.preview, uploadId, width: MAX_PHOTO_WIDTH, ratio: photoRatio(read.width / Math.max(1, read.height)), labels: [] });
      cursorAfter(uploadId);
      pending.current.add(uploadId);
      setUploading();
      uploadPhoto(file, tenantId).then((url) => {
        photosRef.current?.uploaded?.(url);
        const at = findUpload(uploadId);
        if (at) {
          editor.view.dispatch(editor.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, url, preview: null, uploadId: null }));
        }
      }).catch((err) => {
        const at = findUpload(uploadId);
        if (at) editor.view.dispatch(editor.state.tr.delete(at.pos, at.pos + at.node.nodeSize));
        toast.error(err instanceof UnreadablePhotoError
          ? appT(UNREADABLE_PHOTO_MESSAGE)
          : t('Couldn’t add the photo: {message}', { message: err?.message || t('please try again') }));
      }).finally(() => {
        URL.revokeObjectURL(read.preview);
        pending.current.delete(uploadId);
        setUploading();
      });
    }
  };

  addFilesRef.current = addFiles;

  // Gone from the form with a photo still on its way: nothing waits for it.
  useEffect(() => () => { pending.current.clear(); onUploadingRef.current?.(false); }, []);

  if (!editor) return null;
  const s = state || {};
  const run = (fn) => () => { fn(editor.chain().focus()).run(); };
  const full = (s.photos || 0) >= MAX_PHOTOS;

  return (
    <div className="sellio-desc-field mt-1.5 relative rounded-md border border-input bg-white focus-within:ring-1 focus-within:ring-ring">
      <div role="toolbar" aria-label={t('Formatting')} className="sticky top-0 z-[1] flex flex-wrap gap-1 p-1.5 border-b border-slate-100 bg-white rounded-t-md">
        <ToolButton wide label={t('Heading')} active={s.heading} disabled={!editable || s.inList} onClick={run((c) => c.toggleHeading({ level: 2 }))}>
          <span className="font-semibold">{t('Heading')}</span>
        </ToolButton>
        <ToolButton label={t('Bold')} active={s.bold} disabled={!editable} onClick={run((c) => c.toggleBold())}>
          <span className="font-bold text-sm">B</span>
        </ToolButton>
        <ToolButton label={t('Italic')} active={s.italic} disabled={!editable} onClick={run((c) => c.toggleItalic())}>
          <span className="italic font-semibold text-[15px]" style={{ fontFamily: 'Georgia, serif' }}>I</span>
        </ToolButton>
        <ToolButton label={t('Underline')} active={s.underline} disabled={!editable} onClick={run((c) => c.toggleUnderline())}>
          <span className="underline font-semibold text-sm">U</span>
        </ToolButton>
        <ToolButton label={t('Centre')} active={s.center} disabled={!editable || s.inList} onClick={run((c) => (s.center ? c.setTextAlign('left') : c.setTextAlign('center')))}>
          <AlignCenter className="w-4 h-4" />
        </ToolButton>
        <ToolButton label={t('Bullet list')} active={s.bullets} disabled={!editable} onClick={run((c) => c.toggleBulletList())}>
          <List className="w-4 h-4" />
        </ToolButton>
        <ToolButton label={t('Numbered list')} active={s.numbers} disabled={!editable} onClick={run((c) => c.toggleOrderedList())}>
          <ListOrdered className="w-4 h-4" />
        </ToolButton>
      </div>

      <div className="sellio-desc sellio-desc-editing px-3 pt-3 pb-16">
        <EditorContent editor={editor} />
      </div>

      {editable && (
        <div className="sticky bottom-3 h-0 flex justify-end pr-2.5 pointer-events-none">
          <button
            type="button"
            aria-label={t('Add a photo where the cursor is')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (full) { toast.info(t('Up to {count} photos in a description.', { count: MAX_PHOTOS })); return; }
              fileRef.current?.click();
            }}
            className="pointer-events-auto relative -translate-y-[calc(100%+0px)] w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-95 transition-transform"
            style={{ background: 'var(--color-primary-gradient)', boxShadow: '0 6px 16px rgb(var(--color-primary) / 0.35)', opacity: full ? 0.6 : 1 }}
            data-testid="description-photo-button"
          >
            <ImagePlus className="w-[22px] h-[22px]" />
            <span className="absolute -right-1.5 -top-1.5 px-[5px] rounded-full bg-white border border-slate-200 text-slate-900 text-[10px] leading-[14px] font-bold">
              {s.photos || 0}/{MAX_PHOTOS}
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files || [])];
              e.target.value = '';
              if (files.length) addFiles(files);
            }}
          />
        </div>
      )}
    </div>
  );
}

