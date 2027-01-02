import React, { Suspense, lazy, useId } from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Package, PackagePlus, UtensilsCrossed } from 'lucide-react';
import TagInput from './TagInput';
import CategoryPicker from './CategoryPicker';
import { useAppText, N_ } from '@/lib/appText';

// Words and photos (DescriptionEditor.jsx): its own chunk, loaded with the form. Can't load
// (offline on the website): the plain box, as before.
const DescriptionEditor = lazy(() => import('./DescriptionEditor').catch(() => ({ default: PlainDescription })));

function PlainDescription({ plainText, onChange, placeholder, editable }) {
  return (
    <Textarea
      value={plainText || ''}
      onChange={(e) => onChange({ description: e.target.value, description_doc: null })}
      placeholder={placeholder}
      readOnly={!editable}
      className="mt-1.5 h-24"
    />
  );
}

// What a home seller's listing is (Alvin, 11 Dec 2026, "option 1"): Explore's Food/drinks and
// Goods go by it (products.explore_kind), so a home seller who sells both is found in both. A
// business's items follow its industry instead, so businesses aren't asked.
const KIND_OPTIONS = [
  { key: 'food', label: N_('Food/drinks'), Icon: UtensilsCrossed },
  { key: 'goods', label: N_('Goods'), Icon: Package },
];
const PRIMARY = 'rgb(var(--color-primary, 59 130 246))';

function KindChoice({ value, onPick, error }) {
  const { t } = useAppText();
  const labelId = useId();
  return (
    <div data-testid="listing-kind">
      <Label id={labelId}>{t('What is it? *')}</Label>
      <div className="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby={labelId}>
        {KIND_OPTIONS.map(({ key, label, Icon }) => {
          const on = value === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={on}
              data-kind={key}
              onClick={() => onPick(key)}
              className="h-12 rounded-xl border-2 text-[15px] font-semibold flex items-center justify-center gap-2 transition-colors"
              style={on
                ? { borderColor: PRIMARY, background: 'rgb(var(--color-primary, 59 130 246) / 0.08)', color: PRIMARY }
                : { borderColor: error ? '#fca5a5' : '#e2e8f0', background: '#fff', color: '#475569' }}
            >
              <Icon className="w-[18px] h-[18px]" aria-hidden="true" />{t(label)}
            </button>
          );
        })}
      </div>
      {error
        ? <p className="text-xs text-red-500 mt-1" role="alert" data-problem="">{error}</p>
        : <p className="text-xs text-slate-500 mt-1.5">{t('Buyers find it under this on Explore.')}</p>}
    </div>
  );
}

export default function ProductFormBasic({ 
  formData, 
  onChange, 
  categories, 
  errors,
  isEditMode,
  savedSku,
  currentStock,
  customPrimary,
  onAdjustStock,
  trackInventory,
  onTrackInventoryChange,
  listing = false, // a home seller's listing: listing words, and What is it?
  onKindPick = (kind) => onChange({ explore_kind: kind }),
  tagDraftRef = null, // a tag still being typed (ProductFormDialog adds it on Save)
  // The category: an existing one (formData.category_id) or a new name, saved with the listing.
  newCategory = '',
  onCategoryPick = (id) => onChange({ category_id: id }),
  onCategoryNew = () => {},
  canCreateCategory = false,
  // The description editor: { key, tenantId, editable, onUploadingChange, photos } (ProductFormDialog).
  description = null,
}) {
  const { t } = useAppText();
  return (
    <div className="space-y-4">
      {/* Featured toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#fafafa', borderRadius: 10, border: '0.5px solid #e5e7eb' }}>
        <div>
          <p style={{ fontWeight: 600, fontSize: 13, margin: 0 }}>{listing ? t('⭐ Featured listing') : t('⭐ Featured Product')}</p>
          <p style={{ fontSize: 11, color: '#9ca3af', margin: '2px 0 0' }}>{listing ? t('Show it first in your shop') : t('Highlight this product in your storefront')}</p>
        </div>
        <Switch
          checked={formData.is_featured ?? false}
          onCheckedChange={(val) => onChange({ is_featured: val })}
        />
      </div>

      <div>
        <Label>{listing ? t('Listing name *') : t('Product Name *')}</Label>
        <Input
          value={formData.name || ''}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder={listing ? t('e.g., Pandan chiffon cake, Preloved denim jacket') : t('e.g., Cappuccino, Blue T-Shirt, Haircut')}
          className="mt-1.5"
        />
        {errors?.name && (
          <p className="text-xs text-red-500 mt-1" role="alert" data-problem="">{errors.name}</p>
        )}
      </div>

      {listing && <KindChoice value={formData.explore_kind || null} onPick={onKindPick} error={errors?.kind || null} />}

      <CategoryPicker
        categories={categories}
        value={formData.category_id || ''}
        newName={newCategory}
        onPick={onCategoryPick}
        onNew={onCategoryNew}
        canCreate={canCreateCategory}
        listingName={formData.name || ''}
        error={errors?.category || null}
        skuColumn={
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Label className="text-sm font-medium text-slate-700">{t('SKU')}</Label>
            {trackInventory && currentStock !== null && currentStock !== undefined && isEditMode && (
              <span
                className="text-xs font-medium px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'rgb(var(--color-primary-50))', color: 'rgb(var(--color-primary-700))' }}
              >
                {t('{currentStock} in stock', { currentStock })}
              </span>
            )}
          </div>
          {savedSku ? (
            <Input
              value={savedSku}
              readOnly
              className="h-10 cursor-default border-green-400 bg-green-50 text-green-700 font-mono font-medium"
            />
          ) : (
            <Input
              value={formData.sku || ''}
              onChange={(e) => onChange({ sku: e.target.value.toUpperCase() })}
              placeholder={t('Auto-generated on save')}
              className="h-10 font-mono"
            />
          )}
          <div className="mt-1 space-y-0.5">
            <p className="text-[11px] text-slate-400">{t('Leave blank to auto-generate • Editable anytime')}</p>
            {trackInventory && isEditMode && onAdjustStock && (
              <button type="button" onClick={onAdjustStock}
                className="flex items-center gap-1 text-xs"
                style={{ color: 'rgb(var(--color-primary))' }}>
                <PackagePlus className="w-3.5 h-3.5" style={{ color: 'rgb(var(--color-primary))' }} /> <span className="font-medium" style={{ color: 'rgb(var(--color-primary))' }}>{t('Adjust stock')}</span>
              </button>
            )}
          </div>
        </div>
        }
      />

      {/* Track Inventory toggle */}
      <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
        <div>
          <p className="text-sm font-medium text-slate-700">{t('Track Inventory')}</p>
          <p className="text-xs text-slate-400">{listing ? t('Keep count of how many you have') : t('Monitor stock levels for this product')}</p>
        </div>
        <Switch
          checked={trackInventory ?? false}
          onCheckedChange={onTrackInventoryChange}
        />
      </div>

      <div>
        <Label>{t('Description')}</Label>
        {description && !description.key ? (
          // The form's details are still coming in.
          <div className="mt-1.5 h-[188px] rounded-md border border-input bg-slate-50" aria-hidden="true" />
        ) : description ? (
          <Suspense fallback={<div className="mt-1.5 h-[188px] rounded-md border border-input bg-slate-50 animate-pulse" aria-hidden="true" />}>
            <DescriptionEditor
              key={description.key}
              value={formData.description_doc || null}
              plainText={formData.description || ''}
              onChange={onChange}
              tenantId={description.tenantId}
              placeholder={listing ? t('Describe it: condition, size, what\'s included…') : t('Describe your product...')}
              editable={description.editable !== false}
              onUploadingChange={description.onUploadingChange}
              photos={description.photos}
            />
          </Suspense>
        ) : (
          <PlainDescription
            plainText={formData.description}
            onChange={onChange}
            placeholder={listing ? t('Describe it: condition, size, what\'s included…') : t('Describe your product...')}
            editable
          />
        )}
      </div>

      <div>
        <Label htmlFor="product-tags">{t('Tags')}</Label>
        <div className="mt-1.5">
          <TagInput id="product-tags" value={formData.tags} onChange={(tags) => onChange({ tags })} draftRef={tagDraftRef} />
        </div>
      </div>
    </div>
  );
}