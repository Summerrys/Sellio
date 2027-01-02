import { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { handOverBackStep } from '@/lib/useBackToClose';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { X, ChevronDown, ChevronUp, Loader2, Trash2, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { explainError } from '@/lib/plainError';
import ErrorNote from '@/components/ui-custom/ErrorNote';
import db from '@/lib/db';
import { getSupabase } from '@/lib/supabaseClient';
import { shrinkImage, PHOTO_MAX_SIDE, LONG_CACHE } from '@/lib/imageShrink';
import { useTenant } from '../tenant/TenantContext';
import { itemWords } from '@/lib/planFeatures';
import { generateThemeVariables } from '../theme/themeUtils';

const toSlug = (str) => (str || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const uploadImageIfBase64 = async (imageData, tenantId, productName) => {
  if (!imageData || !imageData.startsWith('data:image')) return imageData;
  const supabase = await getSupabase();
  const match = imageData.match(/^data:([^;]+);base64,(.+)$/);
  const mimeType = match?.[1] || 'image/jpeg';
  const base64Data = match?.[2] || imageData.split(',')[1];
  const bytes = Uint8Array.from(atob(base64Data), c => c.charCodeAt(0));
  const photo = await shrinkImage(new Blob([bytes], { type: mimeType }), { maxSide: PHOTO_MAX_SIDE });
  const filename = `${tenantId}/products/${Date.now()}-${toSlug(productName)}.${photo.ext}`;
  const { error } = await supabase.storage.from('product-images').upload(filename, photo.blob, { contentType: photo.type, upsert: true, cacheControl: LONG_CACHE });
  if (error) throw new Error(appT('Image upload failed: {message}', { message: error.message }));
  const { data } = supabase.storage.from('product-images').getPublicUrl(filename);
  return data.publicUrl;
};

const applyCategory = async (suggestedCategoryName, tenantId, setFormData) => {
  if (!suggestedCategoryName?.trim()) return;
  const supabase = await getSupabase();
  
  // Check if category exists
  let { data: existing } = await supabase
    .from('categories')
    .select('id, name')
    .eq('tenant_id', tenantId)
    .ilike('name', suggestedCategoryName)
    .maybeSingle();
  
  if (!existing) {
    // Create it
    const { data: newCat } = await supabase
      .from('categories')
      .insert({ 
        tenant_id: tenantId, 
        name: suggestedCategoryName, 
        slug: toSlug(suggestedCategoryName), 
        is_active: true 
      })
      .select()
      .single();
    existing = newCat;
  }
  
  // Set category in form
  setFormData(prev => ({ ...prev, category_id: existing.id }));
};

import ProductFormBasic from './ProductFormBasic';
import FoodDetailsFields from './FoodDetailsFields';
import { cleanFoodInfo, photoUrls } from '@/lib/richDescription';
import { normalizeIndustry } from '@/lib/industry';
import { addTags } from './TagInput';
import { cleanCategoryName, sameCategoryName } from './CategoryPicker';

// A category typed in the form, saved with the listing: the shop's own (active) one by that
// name if it has one, else a new one at the end of its menu (as the Categories page adds it).
const saveNewCategory = async (supabase, tenantId, typedName) => {
  const name = cleanCategoryName(typedName);
  const { data: existing, error: readError } = await supabase
    .from('categories').select('id, name, sort_order, is_active').eq('tenant_id', tenantId);
  if (readError) throw readError;
  const same = (existing || []).find((c) => c.is_active !== false && sameCategoryName(c.name, name));
  if (same) return same.id;
  const nextOrder = (existing || []).reduce((m, c) => Math.max(m, c.sort_order || 0), 0) + 1;
  const { data, error } = await supabase
    .from('categories')
    .insert({ tenant_id: tenantId, name, slug: name.toLowerCase().replace(/\s+/g, '-'), is_active: true, sort_order: nextOrder })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
};
import PriceDisplay from './PriceDisplay';
import ProductFormPricing from './ProductFormPricing';
import ProductFormDeal from './ProductFormDeal';
import ProductFormVariants from './ProductFormVariants';
import AIProductAssistant, { cleanupDeletedImages } from './AIProductAssistant';
import { keepCredits } from '@/lib/samplePhotos';
import StockAdjustmentPanel from '../inventory/StockAdjustmentPanel';
import { useAppText, appT } from '@/lib/appText';
import { uploadSession } from '@/lib/uploadSession';
import { itemWays, maxDeliveryCharge } from '@/lib/shopSelling';
import { formatMoney, roundMoney } from '@/lib/money';

const VARIANT_TYPE_MAP = {
  size: 'size', sizes: 'size',
  color: 'color', colours: 'color', colors: 'color', colour: 'color',
  addon: 'addon', 'add-on': 'addon', addons: 'addon', 'add-ons': 'addon',
  topping: 'addon', toppings: 'addon', extra: 'addon', extras: 'addon',
  option: 'other', options: 'other', other: 'other',
};

const normalizeVariantType = (raw) => {
  // FIX: this used to fall back to 'addon' (multi-select) whenever type/name was
  // empty or unrecognized — the opposite of safe, since it meant any ambiguous
  // or not-yet-named group silently became multi-selectable rather than the
  // ordinary single-choice behavior. The editor's own inferType() already
  // defaults to 'other' (single-select) in the same situation; this now matches
  // it, so an ambiguous group can never accidentally end up letting a customer
  // pick both Small AND Large.
  if (!raw) return 'other';
  const key = raw.toLowerCase().trim();
  return VARIANT_TYPE_MAP[key] || 'other';
};

const syncProductVariants = async (supabase, productId, tenantId, variants, productSku) => {
  try {
    await supabase.from('product_variants').delete().eq('product_id', productId).eq('tenant_id', tenantId);
    if (!variants?.length) return;

    let sku = productSku;
    if (!sku) {
      const { data: prod } = await supabase.from('products').select('sku').eq('id', productId).single();
      sku = prod?.sku || '';
    }

    const rows = [];
    let sortOrder = 0;
    for (const group of variants) {
      if (!group.options?.length) continue;
      const variantType = normalizeVariantType(group.type || group.name);
      for (const option of group.options) {
        const variantName = option.label || option.name || '';
        const suffix = variantName.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
        const variantSku = sku && suffix ? `${sku}-${suffix}` : undefined;
        rows.push({
          tenant_id: tenantId,
          product_id: productId,
          name: variantName,
          type: variantType,
          price_modifier: parseFloat(option.price_modifier) || 0,
          sort_order: sortOrder++,
          is_active: true,
          ...(variantSku ? { sku: variantSku } : {}),
        });
      }
    }
    if (rows.length > 0) {
      const { error } = await supabase.from('product_variants').insert(rows);
      if (error) console.error('syncProductVariants insert error:', error.message, rows);
      else console.log(`syncProductVariants: synced ${rows.length} variants for product ${productId}`);
    }
  } catch (e) {
    console.error('syncProductVariants error:', e.message);
  }
};

const deleteImageFromStorage = async (imageUrl) => {
  console.log('deleteImageFromStorage called with:', imageUrl);
  if (!imageUrl || !imageUrl.includes('supabase')) {
    console.log('Skipping - not a supabase URL');
    return;
  }
  const supabase = await getSupabase();
  const path = imageUrl.split('/object/public/product-images/')[1];
  console.log('Extracted path:', path);
  if (!path) {
    console.log('Skipping - no path extracted');
    return;
  }
  const { error } = await supabase.storage.from('product-images').remove([path]);
  console.log('Delete result - error:', error);
};

// Description photos (DescriptionEditor.jsx) this form no longer needs: an upload not kept, or a
// photo taken out of the saved description. Only from this shop's descriptions folder.
const removeDescriptionPhotos = async (urls, tenantId) => {
  const paths = [...urls]
    .map((url) => String(url || '').split('/object/public/product-images/')[1])
    .filter((path) => path && path.startsWith(`${tenantId}/descriptions/`) && !path.includes('..'));
  if (!paths.length) return;
  try {
    const supabase = await getSupabase();
    await supabase.storage.from('product-images').remove(paths);
  } catch {
    // Left behind: removed with the shop.
  }
};

const EMPTY_FORM = {
  name: '',
  sku: '',
  description: '',
  description_doc: null,
  food_info: null,
  tags: [],
  category_id: '',
  price: '',
  cost_price: '',
  compare_at_price: '',
  stock_quantity: 0,
  low_stock_threshold: 5,
  track_inventory: false,
  variants: [],
  is_active: true,
  is_featured: false,
  image_url: '',
  explore_kind: null, // a home seller's listing: food or goods (Explore's categories)
  // A home seller's listing: how buyers get this one, and its own delivery charge (ProductFormDeal).
  // Null: as the shop (Settings → Selling).
  deal_methods: null,
  delivery_charge: null,
};

// problem: something in it needs fixing before the form can be saved, so it opens to show it. The
// number of tries to save, so that each try opens it.
function Section({ title, children, defaultOpen = true, problem = 0 }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { if (problem) setOpen(true); }, [problem]);
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 text-sm font-semibold text-slate-700"
      >
        {title}
        {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
      </button>
      {open && <div className="p-4">{children}</div>}
    </div>
  );
}

export default function ProductFormDialog({ open, onOpenChange, product, tenantId, onSaved }) {
    const { t } = useAppText();
    const { tenant, hasPermission } = useTenant();
    // Granular gating: editing an existing product needs products.edit, creating a
    // new one needs products.create (already gated upstream at the buttons that open
    // this dialog, but re-checked here too since the dialog can be reached from
    // multiple entry points). Someone with only products.view can still open a
    // product to look at it, but the form renders read-only and Save/Delete hide.
    const canEdit = product?.id ? hasPermission('products.edit') : hasPermission('products.create');
    const canDelete = hasPermission('products.delete');
    const canCreateCategory = hasPermission('categories.create');
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [categories, setCategories] = useState([]);
    const [newCategory, setNewCategory] = useState(''); // typed in the form, saved with the listing
    const aiAssistantRef = useRef(null);
    const uploadedImagesRef = useRef(new Set());
    const tagDraftRef = useRef(''); // a tag still being typed when Save is tapped
    const [saving, setSaving] = useState(false);
    const [savedSku, setSavedSku] = useState(null); // SKU returned after insert
    const [errors, setErrors] = useState({});
    // Saves that found something to fix. Save is always on screen, what's wrong may not be (a phone
    // shows a third of the form): the first message, top to bottom, comes into view each time, once
    // the part it's in has opened.
    const [tries, setTries] = useState(0);
    const bodyRef = useRef(null);
    useEffect(() => {
      if (!tries) return undefined;
      const frame = requestAnimationFrame(() => bodyRef.current?.querySelector('[data-problem]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }));
      return () => cancelAnimationFrame(frame);
    }, [tries]);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    // Why the last save or delete didn't go through; stays above the buttons until the next try.
    const [saveNote, setSaveNote] = useState(null);
    const [showStockPanel, setShowStockPanel] = useState(false);
    const [currentStock, setCurrentStock] = useState(0);
    // The description editor: a new one for each opening (and when the AI writes the words);
    // photos still uploading hold Save back; the photos it put in storage and those the item
    // had, for tidying up after Save (closing without saving: uploadsRef, below).
    const [descriptionKey, setDescriptionKey] = useState(0);
    const [photoUploading, setPhotoUploading] = useState(false);
    const descriptionPhotos = useRef({ uploaded: new Set(), original: new Set() });
    // Every picture put in storage while the form is open (lib/uploadSession.js): after a save,
    // those the item doesn't use go; closed without saving, however it closes (✕, the backdrop,
    // Back, another page), they all go.
    const uploadsRef = useRef(null);
    // Food details: a food and drinks business's items. Home sellers don't get them (Alvin, 29 Nov
    // 2026), even a home shop that was a business once (it keeps its industry); an item that has
    // food details from then keeps them, and the section to change or clear them.
    const describesFood = tenant?.seller_type === 'individual'
      ? !!cleanFoodInfo(product?.food_info)
      : normalizeIndustry(tenant?.industry) === 'f&b';

  // How the shop sells, which its listings start from (a home seller's: ProductFormDeal).
  const homeSeller = tenant?.seller_type === 'individual';
  const [selling, setSelling] = useState(undefined); // undefined: loading; null: couldn't be read
  useEffect(() => {
    if (!open || !homeSeller || !tenantId) return undefined;
    let cancelled = false;
    setSelling(undefined);
    getSupabase()
      .then((supabase) => supabase.rpc('get_shop_selling', { p_tenant_id: tenantId }))
      .then(({ data, error }) => { if (!cancelled) setSelling(error ? null : (data || null)); })
      .catch(() => { if (!cancelled) setSelling(null); });
    return () => { cancelled = true; };
  }, [open, homeSeller, tenantId]);

  // A new opening starts without the last one's message.
  useEffect(() => { if (!open) setSaveNote(null); }, [open]);

  // Kept in uploadsRef after closing, so a photo still uploading then goes as soon as it's in.
  useEffect(() => {
    if (!open) return undefined;
    const session = tenantId ? uploadSession(tenantId) : null;
    uploadsRef.current = session;
    return () => { session?.discard(); };
  }, [open, tenantId]);

  // The item is saved: the pictures it uses stay, every other one uploaded since the form opened goes.
  const settleUploads = () => uploadsRef.current?.settle([
    formData.image_url, ...(formData.images || []), ...photoUrls(formData.description_doc),
  ]);

  useEffect(() => {
    if (tenant?.theme_config) {
      const primary = tenant.theme_config.primary_color || '#3b82f6';
      const accent = tenant.theme_config.accent_color || '#9333ea';
      const variables = generateThemeVariables(primary, accent);
      const root = document.documentElement;
      Object.entries(variables).forEach(([key, value]) => {
        root.style.setProperty(key, value);
      });
    }
  }, [tenant?.theme_config]);

  const normalizeLegacyVariants = (variants, basePrice) => {
    if (!variants?.length) return [];
    // Already in grouped format (has .options array)
    if (variants[0]?.options) return variants;

    // Detect scan format: array of objects with a variant key + price
    // e.g. [{size:'SMALL',price:3.5},{size:'MEDIUM',price:4.5}]
    const KNOWN_VARIANT_KEYS = ['size', 'color', 'colour', 'addon', 'add-on', 'flavour', 'flavor', 'type', 'option', 'variant'];
    const firstItem = variants[0];
    const allKeys = Object.keys(firstItem || {});
    const variantKey = allKeys.find(k => KNOWN_VARIANT_KEYS.includes(k.toLowerCase()))
      || allKeys.find(k => k !== 'price' && k !== 'price_modifier' && k !== 'name' && k !== 'label');

    if (variantKey) {
      const prices = variants.map(v => parseFloat(v.price) || 0).filter(p => p > 0);
      const minPrice = prices.length ? Math.min(...prices) : 0;
      const effectiveBase = parseFloat(basePrice) > 0 ? parseFloat(basePrice) : minPrice;

      const groupName = variantKey.charAt(0).toUpperCase() + variantKey.slice(1).toLowerCase();
      return [{
        name: groupName,
        type: normalizeVariantType(variantKey),
        options: variants.map(v => ({
          label: String(v[variantKey] || ''),
          price_modifier: Math.max(0, Math.round((parseFloat(v.price || 0) - effectiveBase) * 100) / 100),
        })),
      }];
    }

    // Legacy flat format fallback: [{name, label, price_modifier}]
    return [{
      name: 'Options',
      type: 'addon',
      options: variants.map(v => ({
        label: v.name || v.label || '',
        price_modifier: v.price_modifier || 0,
      })),
    }];
  };

  useEffect(() => {
    if (!open) return;
    if (product) {
      setFormData({
        ...EMPTY_FORM,
        ...product,
        variants: normalizeLegacyVariants(product.variants, product.price),
        track_inventory: product.track_inventory === true,
        stock_quantity: product.stock_quantity ?? 0,
        low_stock_threshold: product.low_stock_threshold ?? 5,
      });
      uploadedImagesRef.current = new Set(product.image_url ? [product.image_url] : []);
      if (product.images?.length) {
        product.images.forEach(url => uploadedImagesRef.current.add(url));
      }
    } else {
      setFormData(EMPTY_FORM);
      uploadedImagesRef.current = new Set();
      setSavedSku(null);
    }
    descriptionPhotos.current = { uploaded: new Set(), original: new Set(photoUrls(product?.description_doc)) };
    setPhotoUploading(false);
    setDescriptionKey((k) => k + 1);
    setErrors({});
    tagDraftRef.current = '';
    setNewCategory('');
  }, [open, product]);

  // The shop's categories (the active ones, A to Z), when the form opens and after the AI adds one.
  const loadCategories = () => getSupabase().then(supabase =>
    supabase.from('categories').select('id, name').eq('tenant_id', tenantId).eq('is_active', true).order('name')
  ).then(({ data }) => setCategories(data || [])).catch(() => {});

  useEffect(() => {
    if (!tenantId || !open) return;
    loadCategories();
  }, [tenantId, open]);

  useEffect(() => {
    if (!open || !product?.id || !tenantId) return;
    getSupabase().then(async (supabase) => {
      const { data } = await supabase
        .from('inventory_items')
        .select('current_stock')
        .eq('product_id', product.id)
        .eq('tenant_id', tenantId)
        .single();
      if (data) setCurrentStock(data.current_stock ?? 0);
    }).catch(() => {});
  }, [open, product?.id, tenantId]);

  const update = (patch) => {
    setFormData(prev => {
      const next = { ...prev, ...patch };
      // Auto-sync slug when name changes (new products only)
      if (patch.name !== undefined && !product?.id) {
        next.slug = toSlug(patch.name);
      }
      return next;
    });
    // The name or the price that was asked for, typed or from the AI: its message goes.
    setErrors((prev) => ((prev.name && 'name' in patch) || (prev.price && 'price' in patch)
      ? { ...prev, name: 'name' in patch ? undefined : prev.name, price: 'price' in patch ? undefined : prev.price } : prev));
  };

  const validate = () => {
    const errs = {};
    if (!formData.name?.trim()) errs.name = tenant?.seller_type === 'individual' ? t('Listing name is required') : t('Product name is required');
    if (!formData.price && formData.price !== 0) errs.price = t('Price is required');
    // A home seller says what each listing is, for Explore's Food/drinks and Goods.
    if (tenant?.seller_type === 'individual' && !['food', 'goods'].includes(formData.explore_kind)) {
      errs.kind = t('Choose Food/drinks or Goods');
    }
    // A business's new product goes in a category (its menu is by category); a home seller's
    // listing doesn't need one.
    if (tenant?.seller_type !== 'individual' && !product?.id && !formData.category_id && !newCategory) {
      errs.category = t('Choose or type a category');
    }
    // How buyers get it (a home seller's; checked once the shop's settings are in): at least one
    // way, and an amount when it has a delivery charge of its own.
    if (homeSeller && selling) {
      if (Array.isArray(formData.deal_methods) && !formData.deal_methods.length) errs.deal = t('Choose at least one way');
      if (formData.delivery_charge != null && itemWays(formData, selling).includes('delivery')) {
        const currency = tenant?.currency || 'SGD';
        const charge = roundMoney(formData.delivery_charge, currency);
        if (!(charge > 0)) errs.charge = t('Enter the delivery charge');
        else if (charge > maxDeliveryCharge(currency)) {
          errs.charge = t('The delivery charge can be at most {amount}', { amount: formatMoney(maxDeliveryCharge(currency), currency) });
        }
      }
    }
    setErrors(errs);
    const fine = Object.keys(errs).length === 0;
    if (!fine) setTries((n) => n + 1);
    return fine;
  };

  // What's saved of it. A charge is kept only while this listing can be delivered.
  const dealFields = () => {
    if (!homeSeller) return {};
    const ways = formData.deal_methods?.length ? formData.deal_methods : null;
    const charge = roundMoney(formData.delivery_charge, tenant?.currency || 'SGD');
    return { deal_methods: ways, delivery_charge: charge > 0 && (!ways || ways.includes('delivery')) ? charge : null };
  };

  const handleSave = async () => {
    if (photoUploading) {
      toast.info(t('A photo is still uploading. Save when it’s in.'));
      return;
    }
    if (!validate()) return;
    setSaving(true);
    setSaveNote(null);
    // The tags, with one still being typed (not yet a chip) added.
    const tags = addTags(formData.tags, [tagDraftRef.current || '']);
    try {
      const supabase = await getSupabase();
      // A category typed in the form is saved first, then the listing goes in it.
      let categoryId = formData.category_id || '';
      if (!categoryId && newCategory) {
        categoryId = await saveNewCategory(supabase, tenantId, newCategory);
        queryClient.invalidateQueries({ queryKey: ['categories'] });
      }

      if (product?.id) {
        const payload = {
          name: formData.name,
          slug: toSlug(formData.name),
          // With a rich description the database writes its plain words itself.
          ...(formData.description_doc
            ? { description_doc: formData.description_doc }
            : { description: formData.description || '', description_doc: null }),
          ...(describesFood ? { food_info: cleanFoodInfo(formData.food_info) } : {}),
          category_id: categoryId || null,
          sku: formData.sku?.trim() ? formData.sku.trim().toUpperCase() : (product.sku || undefined),
          tags,
          variants: formData.variants,
          image_url: formData.image_url || null,
          images: formData.images || [],
          // Credits only for the photos still used (a sample photo replaced takes its credit along).
          image_credits: keepCredits(formData.image_credits, [formData.image_url, ...(formData.images || [])]),
          tenant_id: tenantId,
          price: parseFloat(formData.price) || 0,
          cost_price: formData.cost_price ? parseFloat(formData.cost_price) : null,
          compare_at_price: formData.compare_at_price ? parseFloat(formData.compare_at_price) : null,
          is_active: formData.is_active ?? true,
          is_featured: formData.is_featured ?? false,
          track_inventory: formData.track_inventory === true,
          // A business's items follow its industry on Explore: only a home seller's is set here.
          ...(tenant?.seller_type === 'individual' ? { explore_kind: formData.explore_kind || null } : {}),
          ...dealFields(),
        };
        const { error } = await supabase.from('products').update(payload).eq('id', product.id);
        if (error) throw error;
        settleUploads();

        await syncProductVariants(supabase, product.id, tenantId, formData.variants, formData.sku || product.sku);
        toast.success(tenant?.seller_type === 'individual' ? t('Listing updated') : t('Product updated'));
        queryClient.setQueryData(['products', tenantId], (old) => {
          if (!Array.isArray(old)) return old;
          return old.map(p => p.id === product.id ? { ...p, ...payload, description: formData.description || '' } : p);
        });
        tidyDescriptionPhotos(formData.description_doc);
        if (aiAssistantRef.current) await cleanupDeletedImages(aiAssistantRef.current);
        onSaved?.(product.id);
        onOpenChange(false);
      } else {
        // Create: include user-typed SKU if provided, else let DB trigger generate it
        const { sku, ...rest } = formData;
        const payload = {
          ...rest,
          description: formData.description || '',
          description_doc: formData.description_doc || null,
          food_info: describesFood ? cleanFoodInfo(formData.food_info) : null,
          image_credits: keepCredits(formData.image_credits, [formData.image_url, ...(formData.images || [])]),
          tags,
          slug: toSlug(formData.name),
          tenant_id: tenantId,
          price: parseFloat(formData.price) || 0,
          cost_price: formData.cost_price ? parseFloat(formData.cost_price) : null,
          compare_at_price: formData.compare_at_price ? parseFloat(formData.compare_at_price) : null,
          // No category: saved without one (a home seller's listing; a business's new product
          // always has one, see validate).
          category_id: categoryId || null,
          explore_kind: tenant?.seller_type === 'individual' ? (formData.explore_kind || null) : null,
          deal_methods: null,
          delivery_charge: null,
          ...dealFields(),
          // Do NOT include sku — let DB trigger generate it
        };
        const { data: inserted, error } = await supabase.from('products').insert(payload).select('id, sku, tenant_id, stock_quantity, low_stock_threshold').single();
        if (error) throw error;
        settleUploads();

        // Create corresponding inventory_items record
        await supabase.from('inventory_items').insert({
          tenant_id: inserted.tenant_id,
          product_id: inserted.id,
          current_stock: inserted.stock_quantity || 0,
          low_stock_threshold: inserted.low_stock_threshold || 5,
          unit: 'pcs',
        });

        // Show the trigger-generated SKU briefly before closing
        setSavedSku(inserted.sku || '');
        await syncProductVariants(supabase, inserted.id, tenantId, formData.variants, inserted.sku);
        toast.success(tenant?.seller_type === 'individual' ? t('Listing added') : t('Product created'));
        tidyDescriptionPhotos(formData.description_doc);
        queryClient.invalidateQueries({ queryKey: ['products', tenantId] });
        // Keep the Layout's Sell-FAB product-count (used for the plan-limit gate) in sync too.
        queryClient.invalidateQueries({ queryKey: ['productCount', tenantId] });
        if (aiAssistantRef.current) await cleanupDeletedImages(aiAssistantRef.current);

        // Wait 1.2s so user sees the generated SKU, then close
        await new Promise(res => setTimeout(res, 1200));
        onSaved?.(inserted.id);
        onOpenChange(false);
      }
    } catch (err) {
      const individual = tenant?.seller_type === 'individual';
      setSaveNote(explainError(err, {
        title: product?.id ? t('Couldn’t save your changes') : individual ? t('Couldn’t add the listing') : t('Couldn’t create the product'),
        t,
      }));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setDeleting(true);
    setSaveNote(null);
    try {
      const supabase = await getSupabase();
      await supabase.from('inventory_items').delete().eq('product_id', product.id);
      await db.entities.Product.delete(product.id);
      toast.success(tenant?.seller_type === 'individual' ? t('Listing deleted') : t('Product deleted'));
      queryClient.invalidateQueries({ queryKey: ['products', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['productCount', tenantId] });
      onOpenChange(false);
    } catch (err) {
      setSaveNote(explainError(err, { title: tenant?.seller_type === 'individual' ? t('Couldn’t delete the listing') : t('Couldn’t delete the product'), t }));
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  // After a save: the photos the description had before and no longer has go (one uploaded now
  // and not kept has gone already, with the other unused uploads: settleUploads).
  const tidyDescriptionPhotos = (savedDoc) => {
    const kept = new Set(photoUrls(savedDoc));
    const { original } = descriptionPhotos.current;
    const gone = [...original].filter((url) => !kept.has(url));
    descriptionPhotos.current = { uploaded: new Set(), original: kept };
    removeDescriptionPhotos(gone, tenantId);
  };

  // Closed without saving: every picture uploaded since it opened goes (the upload session, as it
  // closes; so it's the same for Back or another page).
  const handleCancel = () => {
    onOpenChange(false);
  };



  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/40" onClick={() => handleCancel()} />

      {/* Sheet — full screen on mobile, centered on desktop */}
      <div className={cn(
        "fixed z-50 bg-white flex flex-col",
        "inset-x-0 bottom-0 rounded-t-2xl max-h-[95vh]",
        "lg:inset-0 lg:m-auto lg:rounded-2xl lg:max-w-2xl lg:max-h-[90vh] lg:h-auto"
      )}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-4 border-b border-slate-100 flex-shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {product?.id ? t('Edit {Product}', { Product: itemWords(tenant?.seller_type, t).Product }) : t('New {Product}', { Product: itemWords(tenant?.seller_type, t).Product })}
            </h2>
            {product?.id && formData.price > 0 && (
              <p className="text-sm mt-0.5">
                <PriceDisplay
                  price={formData.price}
                  compareAtPrice={formData.compare_at_price}
                  currency={tenant?.currency || 'SGD'}
                />
              </p>
            )}
            {product?.id && tenant?.seller_type === 'individual' && (
              <button
                type="button"
                onClick={() => navigate(`/listing/${encodeURIComponent(product.id)}`, { replace: handOverBackStep() })}
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold"
                style={{ color: 'rgb(var(--color-primary))' }}
              >
                <Eye className="w-3.5 h-3.5" />{' '}{t('See it as buyers do')}
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Switch
                checked={formData.is_active}
                onCheckedChange={(v) => update({ is_active: v })}
              />
              <Label className="text-sm text-slate-600">{formData.is_active ? t('Active') : t('Inactive')}</Label>
            </div>
            <button
              onClick={handleCancel}
              className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto p-4 space-y-3">

          {/* AI Assistant */}
          <div onTouchStart={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
          <AIProductAssistant
            ref={aiAssistantRef}
            onApply={async (data) => {
              update(data);
              if (data.description !== undefined) {
                // The AI's words replace the description (as they did the plain box).
                update({ description_doc: null });
                setDescriptionKey((k) => k + 1);
              }
              if (data.category_id) setNewCategory(''); // the AI's category replaces a typed one
              // Track new image URLs
              if (data.image_url) uploadedImagesRef.current.add(data.image_url);
              if (data.images?.length) {
                data.images.forEach(url => uploadedImagesRef.current.add(url));
              }
            }}
            onImageChange={(url) => {
              if (url) uploadedImagesRef.current.add(url);
              update({ image_url: url });
            }}
            onImageCredit={(url, credit) => setFormData(prev => ({ ...prev, image_credits: { ...(prev.image_credits || {}), [url]: credit } }))}
            onAdditionalImagesChange={(images) => {
              if (images?.length) {
                images.forEach(url => uploadedImagesRef.current.add(url));
              }
              update({ images });
            }}
            onImageDelete={async (url) => {
              if (url) await deleteImageFromStorage(url);
            }}
            onCategoriesRefresh={loadCategories}
            onUploaded={(url) => uploadsRef.current?.add(url)}
            currentProductName={formData.name}
            currentImageUrl={formData.image_url}
            additionalImagesOnOpen={product?.images || []}
            tenantId={tenantId}
            businessType={tenant?.business_type}
            currency={tenant?.currency || 'SGD'}
            categories={categories}
          />
          </div>



          {/* Basic Info */}
          <Section title={t('Basic Info')} defaultOpen={true} problem={errors.name || errors.kind || errors.category ? tries : 0}>
            <ProductFormBasic
              formData={formData}
              onChange={update}
              categories={categories}
              errors={errors}
              isEditMode={!!product?.id}
              listing={tenant?.seller_type === 'individual'}
              onKindPick={(kind) => {
                update({ explore_kind: kind });
                setErrors((prev) => ({ ...prev, kind: undefined }));
              }}
              tagDraftRef={tagDraftRef}
              newCategory={newCategory}
              onCategoryPick={(id) => {
                update({ category_id: id });
                setNewCategory('');
                setErrors((prev) => ({ ...prev, category: undefined }));
              }}
              onCategoryNew={(name) => {
                update({ category_id: '' });
                setNewCategory(name);
                setErrors((prev) => ({ ...prev, category: undefined }));
              }}
              canCreateCategory={canCreateCategory}
              description={{
                key: descriptionKey,
                tenantId,
                editable: canEdit,
                onUploadingChange: setPhotoUploading,
                photos: {
                  uploaded: (url) => { descriptionPhotos.current.uploaded.add(url); uploadsRef.current?.add(url); },
                  known: (url) => descriptionPhotos.current.uploaded.has(url) || descriptionPhotos.current.original.has(url),
                },
              }}
              savedSku={savedSku}
              currentStock={product?.id ? currentStock : null}
              customPrimary={tenant?.primary_color || '#7c3aed'}
              onAdjustStock={product?.id ? () => setShowStockPanel(true) : undefined}
              trackInventory={formData.track_inventory}
              onTrackInventoryChange={async (val) => {
                update({ track_inventory: val });
                if (product?.id) {
                  const supabase = await getSupabase();
                  await supabase.from('inventory_items')
                    .update({ track_inventory: val })
                    .eq('product_id', product.id)
                    .eq('tenant_id', tenantId);
                }
              }}
            />
          </Section>

          {/* Food details: a food and drinks shop's items */}
          {describesFood && (
            <Section key={descriptionKey} title={t('Food details')} defaultOpen={!!cleanFoodInfo(formData.food_info)}>
              <FoodDetailsFields value={formData.food_info} onChange={(food_info) => update({ food_info })} />
            </Section>
          )}

          {/* Pricing */}
          <Section title={t('Pricing')} defaultOpen={true} problem={errors.price ? tries : 0}>
            <ProductFormPricing
              formData={formData}
              onChange={update}
              currency={tenant?.currency || 'SGD'}
              errors={errors}
            />
          </Section>

          {/* How buyers get it: a home seller's listing */}
          {homeSeller && (
            <Section title={t('Collection & delivery')} defaultOpen={true} problem={errors.deal || errors.charge ? tries : 0}>
              <ProductFormDeal
                formData={formData}
                onChange={(patch) => {
                  update(patch);
                  setErrors((prev) => ({ ...prev, deal: undefined, charge: undefined }));
                }}
                selling={selling}
                currency={tenant?.currency || 'SGD'}
                errors={errors}
              />
            </Section>
          )}

          {/* Variants */}
          <Section title={t('Variants & Add-ons')} defaultOpen={!!formData.variants?.length}>
            <ProductFormVariants formData={{ ...formData, currency: tenant?.currency || 'SGD' }} onChange={update} />
          </Section>
        </div>

        {saveNote && (
          <div className="px-4 pt-3 border-t border-slate-100 flex-shrink-0">
            <ErrorNote note={saveNote} onDismiss={() => setSaveNote(null)} />
          </div>
        )}

        {/* Footer */}
        <div className={cn("flex gap-3 px-4 py-4 flex-shrink-0", !saveNote && "border-t border-slate-100")}>
          {product?.id && canDelete ? (
           <Button
             variant="outline"
             className={cn("flex-shrink-0 transition-all", confirmDelete ? "border-red-500 bg-red-50 text-red-600 hover:bg-red-100" : "text-red-500 border-red-200 hover:bg-red-50")}
             onClick={handleDelete}
             disabled={deleting}
           >
             {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
             {confirmDelete ? t('Confirm?') : ''}
           </Button>
          ) : (!product?.id &&
           <Button variant="outline" className="flex-1" onClick={handleCancel}>
             {t('Cancel')}
           </Button>
          )}
          {product?.id && (
           <Button variant="outline" className="flex-1" onClick={() => { setConfirmDelete(false); handleCancel(); }}>
             {canEdit ? t('Cancel') : t('Close')}
           </Button>
          )}
          {canEdit && (
            <Button
              className="flex-1 text-white"
              style={{ background: 'var(--color-primary-gradient)' }}
              onClick={handleSave}
              disabled={saving}
              aria-busy={photoUploading || undefined}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : (product?.id ? t('Save Changes') : tenant?.seller_type === 'individual' ? t('Add listing') : t('Create Product'))}
            </Button>
          )}
        </div>
      </div>


      {showStockPanel && product?.id && (
        <StockAdjustmentPanel
          open={showStockPanel}
          onOpenChange={setShowStockPanel}
          product={{
            id: product.id,
            name: formData.name,
            image_url: formData.image_url,
            sku: formData.sku || product.sku,
            stock_quantity: currentStock,
            inventory: [{ current_stock: currentStock, low_stock_threshold: formData.low_stock_threshold ?? 5 }],
          }}
          initialThreshold={formData.low_stock_threshold ?? 5}
          tenantId={tenantId}
          onSuccess={() => {
            setCurrentStock(prev => prev); // will re-fetch on next open; update optimistically via onSuccess
            getSupabase().then(async (supabase) => {
              const { data } = await supabase
                .from('inventory_items')
                .select('current_stock')
                .eq('product_id', product.id)
                .eq('tenant_id', tenantId)
                .single();
              if (data) setCurrentStock(data.current_stock ?? 0);
            }).catch(() => {});
          }}
        />
      )}
    </>
  );
}