import React, { useState } from 'react';
import { SUPABASE_URL } from '@/lib/supabaseClient';
import { isSellioPhoto, runsText, trimEnds, MIN_PHOTO_WIDTH, MAX_PHOTO_WIDTH } from '@/lib/richDescription';

// What buyers see of an item's description (src/lib/richDescription.js): headings, paragraphs
// (centred or not), lists, bold / italic / underline, and photos at the seller's size with their
// labels: a dot on the photo, its words shown with a tap. Used on the listing page's Details and
// the store page's item sheet; the page passes its own words.
//
// translate(text): the buyer's language for a heading, paragraph, list item or label (the
// page's translations, see LanguageContext), or nothing to show it as written. A translated
// piece shows without its bold or italic (the translation isn't split the same way).
// onOpenPhoto(url, urls): a tap on a photo (not on a dot).
// words: { openPhoto: (n) => text, label: (text) => text } for screen readers.

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function Runs({ runs, translate }) {
  const plain = runsText(runs);
  const translated = translate?.(trimEnds(plain));
  if (translated && translated !== trimEnds(plain)) return translated;
  return (runs || []).map((run, i) => {
    let node = run.text;
    if (run.underline) node = <u>{node}</u>;
    if (run.italic) node = <em>{node}</em>;
    if (run.bold) node = <strong>{node}</strong>;
    return <React.Fragment key={i}>{node}</React.Fragment>;
  });
}

function Photo({ block, index, urls, translate, onOpenPhoto, words }) {
  const [shown, setShown] = useState(null); // the label showing its words
  const labels = Array.isArray(block.labels) ? block.labels : [];
  const width = clamp(Number(block.width) || MAX_PHOTO_WIDTH, MIN_PHOTO_WIDTH, MAX_PHOTO_WIDTH);
  const ratio = clamp(Number(block.ratio) || 1, 0.06, 19.9);
  const say = (text) => translate?.(trimEnds(text)) || text;
  return (
    <figure className="sellio-desc-photo" style={{ width: `${width}%` }} data-testid="description-photo">
      <div className="relative" style={{ aspectRatio: String(ratio) }}>
        <button
          type="button"
          className="block w-full h-full rounded-lg overflow-hidden bg-slate-100"
          onClick={() => { setShown(null); onOpenPhoto?.(block.url, urls); }}
          aria-label={words?.openPhoto?.(index + 1) || undefined}
        >
          <img src={block.url} alt="" loading="lazy" decoding="async" className="sellio-photo w-full h-full object-cover" />
        </button>
        {labels.map((label, i) => {
          const x = clamp(Number(label.x) || 0, 0, 100);
          const y = clamp(Number(label.y) || 0, 0, 100);
          const text = say(label.text);
          return (
            <React.Fragment key={i}>
              <button
                type="button"
                className="sellio-desc-dot"
                style={{ left: `${x}%`, top: `${y}%` }}
                aria-label={words?.label?.(text) || text}
                aria-expanded={shown === i}
                onClick={() => setShown(shown === i ? null : i)}
                data-testid="photo-label-dot"
              >
                <span aria-hidden="true" />
              </button>
              {shown === i && (
                <span
                  role="status"
                  className="sellio-desc-bubble"
                  style={{ top: `${y}%`, pointerEvents: 'none', ...(x < 60 ? { left: `calc(${x}% + 16px)` } : { right: `calc(${100 - x}% + 16px)` }) }}
                >
                  {text}
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </figure>
  );
}

export default function RichDescription({ doc, translate, onOpenPhoto, words, className = '', style }) {
  const blocks = (Array.isArray(doc?.blocks) ? doc.blocks : [])
    .filter((block) => block?.type !== 'photo' || isSellioPhoto(block.url, SUPABASE_URL));
  const urls = blocks.filter((block) => block.type === 'photo').map((block) => block.url);
  let photoIndex = 0;
  return (
    <div className={`sellio-desc ${className}`} style={style} data-testid="rich-description">
      {blocks.map((block, i) => {
        const align = block.align === 'center' ? { textAlign: 'center' } : undefined;
        switch (block.type) {
          case 'heading':
            return <h3 key={i} className="sellio-desc-heading" style={align}><Runs runs={block.text} translate={translate} /></h3>;
          case 'paragraph':
            return runsText(block.text)
              ? <p key={i} className="sellio-desc-p" style={align}><Runs runs={block.text} translate={translate} /></p>
              : <p key={i} className="sellio-desc-p" aria-hidden="true"><br /></p>;
          case 'bullets':
          case 'numbers': {
            const List = block.type === 'bullets' ? 'ul' : 'ol';
            return (
              <List key={i}>
                {(block.items || []).map((runs, j) => <li key={j}><Runs runs={runs} translate={translate} /></li>)}
              </List>
            );
          }
          case 'photo': {
            const index = photoIndex;
            photoIndex += 1;
            return <Photo key={i} block={block} index={index} urls={urls} translate={translate} onOpenPhoto={onOpenPhoto} words={words} />;
          }
          default:
            return null;
        }
      })}
    </div>
  );
}
