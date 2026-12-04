/**
 * src/components/studio/editor/ProductEditor.jsx
 *
 * EDITOR-FIRST product creation/editing workspace (replaces
 * ProductFormModal).
 *
 * Product is SHOP CONTENT, so the workspace leads with the item:
 *   • CENTER — product image canvas + name + description
 *   • RIGHT  — contextual properties: type, category, tags, image, price
 *
 * SAVE vs PUBLISH are REAL different states here — the marketplace
 * Product model has ``is_active`` (the publish flag):
 *   • Save draft → is_active=false (hidden from the marketplace)
 *   • Publish    → is_active=true  (live for buyers)  * Autosave preserves the current published/draft state.
 *
 * PRODUCT KINDS (backend: Product.KIND_CHOICES) drive contextual
 * panels — inventory for physical, the download resource for digital,
 * delivery notes for services. Only backend-supported fields are
 * exposed; the canvas always leads with the product itself.
 *
 * EXTENSION POINTS (architecture only — nothing faked):
 *   • Variants / bundles / collections / SEO need new backend fields
 *     (SKUs, variant combos, bundle members) — not implemented; the
 *     properties panel would grow accordions per feature.
 *   • Product analytics / orders: the backend OrderViewSet has a
 *     ``sales`` endpoint but no studio UI consumes it yet — wire it
 *     into a dashboard section when the orders surface exists.
 *   • Media library picker: reuse the existing Media section assets
 *     when the media API exposes a selectable library endpoint.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import api, { marketplaceService } from '../../../services/api';
import useSafeNavigate from '../../../hooks/useSafeNavigate';
import { parseHashtags, hashtagsToInput } from '../../../utils/hashtags';
import ProductDetail from '../../ProductDetail';
import MediaUploadButton from './MediaUploadButton';
import './MediaUploadButton.css';
import StudioEditorShell from './StudioEditorShell';
import StudioPropertiesPanel, {
  PropertyGroup, PropField, PropInput, PropSelect, PropTextarea, PropToggle,
} from './StudioPropertiesPanel';
import { ImageUrlField, HelpTip, HELP_COPY } from '../modals/shared';
import ProductVariantsPanel from './ProductVariantsPanel';
import PrintifyImportPanel from './PrintifyImportPanel';
import styles from './editor.module.css';
import { inlineText } from '../../../utils/inlineI18n';
import { buildCategoryOptions, categoryPayloadValue } from './categoryOptions';
import { apiFieldErrors, firstApiError } from '../../../utils/apiErrorDetail';
import { notifyCatalogChanged } from '../../../store/catalogCache';

// Split a textarea into a clean list: one entry per non-empty line.
const linesToList = (text) =>
  text.split('\n').map((line) => line.trim()).filter(Boolean);

export default function ProductEditor({ onClose, onSuccess, onImported, onSaved, lang = 'en', showToast, user, item, kind = 'digital' }) {
  const isEdit = Boolean(item);
  const navigate = useSafeNavigate();
  const isHt = lang === 'ht';
  const isPremium = !!(user?.premium?.is_premium);
  // Kind of product — from the creation chooser or the edited item.
  // Backend-discriminated: digital → download_url, physical → stock,
  // service → delivery note.
  const productKind = item?.kind || kind || 'digital';

  const [form, setForm] = useState({
    title: item?.title || '',
    description: item?.description || '',
    price: item?.price ?? '',
    category: item?.category || '',
    // The real FK id: the select sends this, never the display label.
    category_id: item?.category_id ?? '',
    image_url: item?.image_url || '',
    gallery: Array.isArray(item?.gallery) ? item.gallery : [],
    kind: productKind,
    is_active: item?.is_active ?? true,

    hashtags: hashtagsToInput(item?.tags),
    // Kind-specific fields (backend-supported):
    //   digital → the resource customers receive
    //   physical → inventory (blank = unlimited)
    download_url: item?.download_url || '',
    stock: item?.stock ?? '',
    // Storefront details: old price shown struck-through; highlights and
    // technical details are edited one entry per line.
    compare_at_price: item?.compare_at_price ?? '',
    highlights: Array.isArray(item?.highlights) ? item.highlights.join('\n') : '',
    technical_details: Array.isArray(item?.technical_details) ? item.technical_details.join('\n') : '',
  });
  // ─── Variants (real backend: ProductVariant model) ────────────────
  // Managed through the variant endpoint once the product exists;
  // editing an existing product preloads them from the serializer.
  const [variants, setVariants] = useState(
    Array.isArray(item?.variants) ? item.variants.map((v) => ({ ...v })) : [],
  );
  const [errors, setErrors] = useState({});
  const [saveState, setSaveState] = useState('idle');
  const [hasSaved, setHasSaved] = useState(isEdit);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewProduct, setPreviewProduct] = useState(null);
  const savedIdRef = useRef(isEdit ? item.id : null);
  const autoSaveTimer = useRef(null);
  // ``dirty`` state drives the shell's unsaved-changes guard; the ref
  // mirrors it for effects/handlers only.
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);

  const markDirty = useCallback(() => {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      setDirty(true);
      setSaveState('dirty');
    }
  }, []);

  // Category is a CHOOSER, not free text. The backend auto-creates any
  // unknown label, which is how the vocabulary filled with typos ("R",
  // "Template" beside "Templates"). Load the real list once and send its id.
  const [categories, setCategories] = useState({ status: 'loading', items: [] });
  useEffect(() => {
    let cancelled = false;
    api.get('categories/', { params: { scope: 'product' } })
      .then(({ data }) => {
        if (cancelled) return;
        const rows = Array.isArray(data) ? data : data?.results || [];
        setCategories({ status: 'ready', items: rows });
      })
      .catch(() => {
        if (!cancelled) setCategories({ status: 'error', items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleChange = useCallback((field, value) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: null }));
    markDirty();
  }, [errors, markDirty]);

  const categoryOptions = buildCategoryOptions(categories.items, {
    id: form.category_id,
    name: form.category,
  });

  // Picking a category keeps the display name in step with the id, so the
  // live preview and the properties panel never disagree.
  const handleCategoryChange = useCallback((event) => {
    const value = event.target.value;
    const hit = categoryOptions.find((option) => option.value === value);
    const name = hit ? hit.label.replace(/ \(archived\)$/, '') : '';
    setForm((f) => ({ ...f, category_id: value, category: name }));
    markDirty();
  }, [categoryOptions, markDirty]);

  // Reorder the Printify gallery; the first image is the one shown large on the product page.
  const moveGalleryItem = useCallback((index, delta) => {
    const next = [...form.gallery];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    handleChange('gallery', next);
  }, [form.gallery, handleChange]);

  // ─── Validation (mirrors ProductFormModal) ───────────────────────────
  const validate = useCallback(() => {
    const errs = {};
    if (!form.title.trim()) errs.title = isHt ? 'Tit oblije' : inlineText(lang, 'Title required');
    if (!form.price || isNaN(Number(form.price)) || Number(form.price) <= 0) {
      errs.price = isHt ? 'Pri valab oblije' : inlineText(lang, 'A valid price is required');
    }
    if (form.kind === 'digital' && form.download_url.trim() && !/^https?:\/\//i.test(form.download_url.trim())) {
      errs.download_url = isHt ? 'URL la dwe kòmanse ak http(s)://' : inlineText(lang, 'The URL must start with http(s)://');
    }
    return errs;
  }, [form.title, form.price, form.download_url, form.kind, isHt]);

  // ─── Publish-readiness checklist (real rules, clickable) ─────────────
  const readiness = useCallback(() => {
    const items = [];
    if (!form.title.trim()) items.push({ message: isHt ? 'Ajoute yon non pwodwi' : inlineText(lang, 'Add the product name'), target: 'canvas' });
    if (!form.price || isNaN(Number(form.price)) || Number(form.price) <= 0) {
      items.push({ message: isHt ? 'Fikse yon pri valab' : inlineText(lang, 'Set a valid price'), target: 'props' });
    }
    if (!form.image_url.trim()) items.push({ message: isHt ? 'Ajoute yon foto pwodwi' : inlineText(lang, 'Add a product photo'), target: 'props' });
    // Digital products: the resource customers receive. Recommended, not
    // a hard block — buyers can still contact the seller per the
    // storefront disclaimer.
    if (form.kind === 'digital' && !form.download_url.trim()) {
      items.push({ message: isHt ? 'Ajoute resous livrezon an (fichye/lyen)' : inlineText(lang, 'Add the delivery resource (file/link)'), target: 'props' });
    }
    return items;
  }, [form.title, form.price, form.image_url, form.download_url, form.kind, isHt]);

  // One write at a time. The debounced autosave (2.2 s) can still be in
  // flight when the seller clicks Publish; without this, the two PATCHes
  // race and the older one — carrying ``is_active: false`` — can land last,
  // which is exactly "I pressed Publish and it stayed a draft".
  const saveInFlight = useRef(null);

  const doSave = useCallback(async (publish) => {
    if (saveInFlight.current) {
      await saveInFlight.current.catch(() => {});
    }
    const runSave = async () => {
      const errs = validate();
      if (Object.keys(errs).length > 0) {
        setErrors(errs);
        setSaveState('dirty');
        showToast?.(isHt ? 'Gen jaden ki pa konplè — tcheke yo.' : inlineText(lang, 'Some fields are incomplete — check them.'), 'circle-exclamation');
        return false;
      }
      setErrors({});
      setSaveState('saving');
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        tags: parseHashtags(form.hashtags),
        price: Number(form.price),
        category: categoryPayloadValue(form.category_id),
        image_url: form.image_url.trim() || undefined,
        gallery: form.gallery,
        kind: form.kind || 'digital',
        is_active: publish ?? form.is_active,
        // Kind-specific fields (backend accepts these on any kind).
        // Empty string / null clear the field — undefined would silently
        // keep the previous value on PUT.
        download_url: form.kind === 'digital' ? form.download_url.trim() : '',
        stock: form.kind === 'physical' ? (form.stock === '' ? null : Number(form.stock)) : undefined,
        compare_at_price: form.compare_at_price === '' ? null : Number(form.compare_at_price),
        highlights: linesToList(form.highlights),
        technical_details: linesToList(form.technical_details),
      };
      try {
        let saved;
        if (savedIdRef.current) {
          saved = await marketplaceService.update(savedIdRef.current, payload);
        } else {
          const res = await api.post('marketplace/products/', payload);
          saved = res.data;
        }
        if (saved?.id) savedIdRef.current = saved.id;
        setHasSaved(true);
        // Other Store tabs in this browser revalidate at once; shoppers on
        // other devices pick it up on their next focus / poll (StoreListPage).
        if (saved?.is_active) {
          notifyCatalogChanged();
        }
        if (typeof saved?.is_active === 'boolean') {
          setForm((f) => ({ ...f, is_active: saved.is_active }));
        }
        // Publish is a STATE, not a request: if the write that carried
        // ``is_active: true`` came back inactive, say it out loud instead of
        // leaving a green badge on a draft.
        if (publish === true && saved?.id && saved.is_active !== true) {
          setSaveState('saved');
          setDirty(false);
          dirtyRef.current = false;
          showToast?.(
            isHt
              ? 'Sèvè a pa pibliye pwodwi a — li rete bouyon.'
              : inlineText(lang, 'The server kept the product as a draft.'),
            'circle-exclamation',
          );
          return false;
        }
        dirtyRef.current = false;
        setDirty(false);
        setSaveState('saved');
        onSaved?.();
        return true;
      } catch (err) {
        // A field rejection belongs UNDER the field it names, not in a toast:
        // DRF answers ``{price: ["…"]}`` and this editor already renders
        // ``errors.price`` / ``errors.title`` inline. Only a message with no
        // field (permission, outage, ``detail``) stays a toast.
        const fieldErrors = apiFieldErrors(err);
        if (Object.keys(fieldErrors).length > 0) {
          // The editor edits the FK as ``category_id``; the server names the
          // field ``category``.
          const inline = { ...fieldErrors };
          if (inline.category && !inline.category_id) {
            inline.category_id = inline.category;
          }
          setErrors((prev) => ({ ...prev, ...inline }));
          setSaveState('dirty');
          showToast?.(
            isHt
              ? 'Sèvè a rejte kèk jaden — gade anba chan yo.'
              : inlineText(lang, 'The server rejected some fields — see them under each field.'),
            'circle-exclamation',
          );
          return false;
        }
        const detail = firstApiError(
          err,
          err?.message
          || (isHt ? 'Pa t kapab sove pwodwi a.' : inlineText(lang, 'Could not save the product.')),
        );
        setSaveState('error');
        showToast?.(detail, 'circle-exclamation');
        return false;
      }
    };
    const request = runSave();
    saveInFlight.current = request;
    try {
      return await request;
    } finally {
      if (saveInFlight.current === request) {
        saveInFlight.current = null;
      }
    }
  }, [form, validate, isHt, showToast, onSaved, lang]);

  // ─── Debounced autosave after the product exists ─────────────────────
  useEffect(() => {
    if (!dirtyRef.current || saveState === 'saving' || !savedIdRef.current) return undefined;
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => { doSave(); }, 2200);
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, [form, saveState, doSave]);

  useEffect(() => () => {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
  }, []);

  const handleSaveDraft = useCallback(() => { doSave(false); }, [doSave]);
  // Deliberately not gated on ``saveState``: the click must queue behind an
  // in-flight autosave, never be dropped by the toolbar.
  const handlePublish = useCallback(async () => {
    const ok = await doSave(true);
    return ok;
  }, [doSave]);

  // ─── Variant sync (real create/update/delete on the backend) ───────
  const syncVariants = useCallback(async () => {
    // Reload variants from the backend after any change so the list
    // always reflects server state.
    if (!savedIdRef.current) return;
    try {
      const res = await marketplaceService.variants(savedIdRef.current);
      const list = Array.isArray(res?.data?.results || res?.data) ? (res?.data?.results || res?.data) : [];
      setVariants(list);
    } catch (e) { /* keep current list on failure */ }
  }, []);

  // Printify re-sync, in place: the panel already refreshed the server, this
  // pulls the result back into the open editor (title, photos, gallery,
  // variants) so nothing is lost and the page does not have to be reopened.
  const refreshFromPrintify = useCallback(async () => {
    if (!savedIdRef.current) return;
    try {
      const res = await marketplaceService.retrieve(savedIdRef.current);
      const fresh = res?.data || {};
      setForm((f) => ({
        ...f,
        title: fresh.title ?? f.title,
        description: fresh.description ?? f.description,
        price: fresh.price != null ? String(fresh.price) : f.price,
        compare_at_price: fresh.compare_at_price != null
          ? String(fresh.compare_at_price)
          : f.compare_at_price,
        image_url: fresh.image_url ?? f.image_url,
        gallery: Array.isArray(fresh.gallery) ? fresh.gallery : f.gallery,
        hashtags: fresh.tags ? hashtagsToInput(fresh.tags) : f.hashtags,
        highlights: Array.isArray(fresh.highlights) ? fresh.highlights.join('\n') : f.highlights,
        technical_details: Array.isArray(fresh.technical_details)
          ? fresh.technical_details.join('\n')
          : f.technical_details,
        stock: fresh.stock ?? '',
      }));
      // The form now matches the server: nothing is unsaved.
      dirtyRef.current = false;
      setDirty(false);
      setSaveState('saved');
      await syncVariants();
      // Shoppers with /store open should see the new title and photos.
      notifyCatalogChanged();
    } catch {
      // The panel already reported the refresh; keep the current form.
    }
  }, [syncVariants]);

  const addVariant = useCallback(async (v) => {
    if (!savedIdRef.current) return;
    try {
      await marketplaceService.createVariant({ product_id: savedIdRef.current, ...v });
      await syncVariants();
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.response?.data?.name?.[0]
        || err?.message || (isHt ? 'Pa t kapab ajoute variant.' : inlineText(lang, 'Could not add the variant.'));
      showToast?.(detail, 'circle-exclamation');
    }
  }, [syncVariants, isHt, showToast]);

  const updateVariant = useCallback(async (id, patch) => {
    try {
      await marketplaceService.updateVariant(id, patch);
      await syncVariants();
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.message || (isHt ? 'Pa t kapab mete ajou variant.' : inlineText(lang, 'Could not update the variant.'));
      showToast?.(detail, 'circle-exclamation');
    }
  }, [syncVariants, isHt, showToast]);

  // Bulk delete — batched requests of <=100 for N variants (never N
  // reloads, never throttle errors; chunking lives in the service).
  // The panel clears its selection after success.
  const removeVariants = useCallback(async (ids) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    try {
      const res = await marketplaceService.bulkDeleteVariants(ids);
      await syncVariants();
      const n = res?.data?.deleted ?? ids.length;
      showToast?.(isHt ? `${n} variant efase.` : `${n} variant(s) deleted.`, 'check-circle');
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.response?.data?.ids?.[0] || err?.message || (isHt ? 'Pa t kapab efase variants yo.' : inlineText(lang, 'Could not delete the variants.'));
      showToast?.(detail, 'circle-exclamation');
      throw err;
    }
  }, [syncVariants, isHt, showToast]);

  const removeVariant = useCallback(async (id) => {
    try {
      await marketplaceService.deleteVariant(id);
      await syncVariants();
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.message || (isHt ? 'Pa t kapab efase variant.' : inlineText(lang, 'Could not delete the variant.'));
      showToast?.(detail, 'circle-exclamation');
    }
  }, [syncVariants, isHt, showToast]);

  const handlePreview = useCallback(() => {
    const preview = {
      id: savedIdRef.current || 'draft-preview',
      slug: form.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'draft-product',
      title: form.title.trim() || (isHt ? 'Pwodwi Sans Tit' : inlineText(lang, 'Untitled product')),
      description: form.description.trim(),
      price: Number(form.price) || 0,
      compare_at_price: form.compare_at_price === '' ? null : Number(form.compare_at_price),
      highlights: linesToList(form.highlights),
      technical_details: linesToList(form.technical_details),
      currency: 'USD',
      kind: form.kind || 'digital',
      image_url: form.image_url.trim(),
      download_url: form.download_url.trim(),
      category: form.category || 'General',
      seller_username: user?.username || 'you',
      is_active: form.is_active,
      tags: parseHashtags(form.hashtags),
      variants: variants || [],
      avg_rating: 0,
      review_count: 0,
      sales_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (savedIdRef.current && form.is_active !== false) {
      navigate(`/store/products/${encodeURIComponent(savedIdRef.current)}`);
      return;
    }

    setPreviewProduct(preview);
    setPreviewOpen(true);
  }, [form, isHt, navigate, user, variants]);

  const isLive = form.is_active;
  const kindBadge = {
    digital: isHt ? 'Dijital' : inlineText(lang, 'Digital'),
    physical: isHt ? 'Fizik' : inlineText(lang, 'Physical'),
    service: isHt ? 'Sèvis' : inlineText(lang, 'Service'),
  }[form.kind] || (isHt ? 'Pwodwi' : inlineText(lang, 'Product'));

  // ─── Status badge for the shell header (spec 36: status obvious) ─────
  const statusBadge = (
    <span className={`${styles.deliveryBadge} ${isLive ? styles.deliveryBadgeOnline : styles.deliveryBadgeExternal}`}>
      <i className={`fas ${isLive ? 'fa-eye' : 'fa-eye-slash'}`} aria-hidden="true" />
      {isLive ? (isHt ? 'Pibliye' : inlineText(lang, 'Published')) : (isHt ? 'Bouyon' : inlineText(lang, 'Draft'))}
    </span>
  );

  const kindLabel = {
    digital: isHt ? 'Dijital' : inlineText(lang, 'Digital'),
    physical: isHt ? 'Fizik' : inlineText(lang, 'Physical'),
    service: isHt ? 'Sèvis' : inlineText(lang, 'Service'),
    subscription: isHt ? 'Abònman' : inlineText(lang, 'Subscription'),
  }[form.kind] || form.kind;

  // ─── Media-first canvas ──────────────────────────────────────────────
  const editorPanel = (
    <div className={styles.editorSection}>
      <header className={styles.editorSectionHeader}>
        <span className={styles.editorSectionIcon}>
          <i className="fas fa-cube" aria-hidden="true" />
        </span>
        <div>
          <h2 className={styles.editorSectionTitle}>{isHt ? 'Workshop Pwodwi' : inlineText(lang, 'Product Workspace')}</h2>
          <p className={styles.editorSectionHint}>
            {isHt ? 'Foto, non ak deskripsyon pwodwi a.' : inlineText(lang, 'Product photo, name and description.')}
          </p>
        </div>
      </header>
      <div className={`${styles.canvas} ${styles.mediaCanvas}`}>
        <div className={styles.mediaPreview} style={{ width: '100%' }}>
          {form.image_url ? (
            <img
              src={form.image_url}
              alt={isHt ? 'Foto pwodwi' : inlineText(lang, 'Product photo')}
              style={{ width: '100%', height: 'auto', display: 'block', objectFit: 'cover' }}
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          ) : (
            <div className={styles.mediaPreviewPlaceholder}>
              <i className="fas fa-box-open" aria-hidden="true" />
              <span>{isHt ? 'Ajoute yon foto pwodwi (jaden Medya a)' : inlineText(lang, 'Add a product photo (via the Media panel)')}</span>
            </div>
          )}
          <span className={styles.mediaPreviewBadge}>
            <i className={`fas ${isLive ? 'fa-eye' : 'fa-eye-slash'}`} aria-hidden="true" />
            {kindBadge} · {isLive ? (isHt ? 'Pibliye' : inlineText(lang, 'Published')) : (isHt ? 'Bouyon' : inlineText(lang, 'Draft'))}
          </span>
        </div>
        {form.gallery.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }} aria-label={isHt ? 'Galri foto' : inlineText(lang, 'Photo gallery')}>
            {form.gallery.map((src, i) => (
              <div key={src} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => handleChange('image_url', src)}
                  style={{ width: 80, height: 80, padding: 0, border: src === form.image_url ? '2px solid currentColor' : '1px solid transparent', borderRadius: 6, overflow: 'hidden', cursor: 'pointer', background: 'none' }}
                  aria-label={isHt ? 'Chwazi foto sa a kòm prensipal' : inlineText(lang, 'Set as main photo')}
                >
                  <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </button>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" onClick={() => moveGalleryItem(i, -1)} disabled={i === 0}
                    aria-label={isHt ? 'Mete foto sa anvan' : inlineText(lang, 'Move photo earlier')}>
                    <i className="fas fa-chevron-left" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => moveGalleryItem(i, 1)} disabled={i === form.gallery.length - 1}
                    aria-label={isHt ? 'Mete foto sa apre' : inlineText(lang, 'Move photo later')}>
                    <i className="fas fa-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <input
          className={styles.canvasTitle}
          value={form.title}
          onChange={(e) => handleChange('title', e.target.value)}
          placeholder={isHt ? 'Non pwodwi a...' : inlineText(lang, 'Product name…')}
          maxLength={200}
          aria-invalid={errors.title ? 'true' : 'false'}
        />
        {errors.title && (
          <span className={styles.propsError} role="alert">
            <i className="fas fa-circle-exclamation" aria-hidden="true" /> {errors.title}
          </span>
        )}
        <PropTextarea
          className={styles.canvasBody}
          value={form.description}
          onChange={(e) => handleChange('description', e.target.value)}
          placeholder={isHt ? 'Dekri sa achtè a pral resevwa...' : inlineText(lang, 'Describe what the buyer receives…')}
          rows={8}
          maxLength={5000}
        />
      </div>
    </div>
  );

  // ─── Properties ──────────────────────────────────────────────────────
  const propsPanel = (
    <>
      <PropertyGroup icon="fa-circle-info" label="Basic Information" labelHt="Enfòmasyon Bazik" lang={lang} defaultOpen>
        <PropField label="Type" labelHt="Kalite" lang={lang}>
          <PropSelect value={form.kind} onChange={(e) => handleChange('kind', e.target.value)}>
            <option value="digital">{isHt ? 'Dijital' : inlineText(lang, 'Digital')}</option>
            <option value="physical">{isHt ? 'Fizik' : inlineText(lang, 'Physical')}</option>
            <option value="service">{isHt ? 'Sèvis' : inlineText(lang, 'Service')}</option>
          </PropSelect>
        </PropField>
        <PropField
          label="Category"
          labelHt="Kategori"
          lang={lang}
          hint={
            categories.status === 'error'
              ? (isHt
                ? 'Kategori yo pa chaje — louvri editè a ankò.'
                : inlineText(lang, 'Categories could not be loaded — reopen the editor.'))
              : (isHt
                ? 'Chwazi yon kategori ki egziste deja.'
                : inlineText(lang, 'Pick an existing category.'))
          }
          error={errors.category_id || errors.category}
        >
          <PropSelect
            value={form.category_id === '' || form.category_id == null ? '' : String(form.category_id)}
            onChange={handleCategoryChange}
            disabled={categories.status === 'loading'}
            aria-label={isHt ? 'Kategori' : 'Category'}
          >
            <option value="">
              {categories.status === 'loading'
                ? (isHt ? 'Ap chaje kategori…' : inlineText(lang, 'Loading categories…'))
                : (isHt ? 'San kategori' : inlineText(lang, 'No category'))}
            </option>
            {categoryOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </PropSelect>
        </PropField>
      </PropertyGroup>

      <PropertyGroup icon="fa-hashtag" label="Discovery" labelHt="Dekouvèt" lang={lang}>
        <PropField
          label="Hashtags"
          labelHt="Hashtags"
          lang={lang}
          hint={isHt ? 'Separe ak espas — #Kreyol #Art' : inlineText(lang, 'Separate with spaces — #Kreyol #Art')}
          error={errors.tags}
        >
          <PropInput
            value={form.hashtags}
            onChange={(e) => handleChange('hashtags', e.target.value)}
            placeholder="#Kreyol #Art #Fashion"
            maxLength={120}
          />
        </PropField>
      </PropertyGroup>

      <PropertyGroup icon="fa-shapes" label="Variants" labelHt="Variants" lang={lang}>
        <ProductVariantsPanel
          lang={lang}
          variants={variants}
          canEdit={hasSaved}
          onAdd={addVariant}
          onUpdate={updateVariant}
          onRemove={removeVariant}
          onRemoveMany={removeVariants}
        />
      </PropertyGroup>

      <PropertyGroup icon="fa-image" label="Media" labelHt="Medya" lang={lang}>
        <MediaUploadButton
          value={form.image_url}
          onChange={(v) => handleChange('image_url', v)}
          kind="image"
          label={isHt ? 'Imaj Pwodwi' : inlineText(lang, 'Product Image')}
          placeholder="https://example.com/product.jpg"
          isPremium={isPremium}
          required
          lang={lang}
        />
        {errors.image_url && (
          <span className={styles.propsError} role="alert">
            <i className="fas fa-circle-exclamation" aria-hidden="true" /> {errors.image_url}
          </span>
        )}
      </PropertyGroup>

      <PropertyGroup icon="fa-tag" label="Access & Price" labelHt="Aksè & Pri" lang={lang}>
        <PropField label="Price ($)" labelHt="Pri ($)" lang={lang} required error={errors.price}>
          <PropInput
            type="number"
            min="0.50"
            step="0.50"
            value={form.price}
            onChange={(e) => handleChange('price', e.target.value)}
            placeholder="9.99"
          />
        </PropField>
        <PropField
          label="Old price ($)"
          labelHt="Ansyen pri ($)"
          lang={lang}
          hint={isHt ? 'Opsyonèl — parèt barre a kote pri a.' : inlineText(lang, 'Optional — shown struck-through next to the price.')}
          error={errors.compare_at_price}
        >
          <PropInput
            type="number"
            min="0"
            step="0.50"
            value={form.compare_at_price}
            onChange={(e) => handleChange('compare_at_price', e.target.value)}
            placeholder="49.99"
          />
        </PropField>
      </PropertyGroup>

      <PropertyGroup icon="fa-list-check" label="Storefront details" labelHt="Detay Boutik" lang={lang}>
        <PropField
          label="Highlights"
          labelHt="Pwen fò"
          lang={lang}
          hint={isHt ? 'Yon liy pou chak pwen.' : inlineText(lang, 'One line per highlight.')}
          error={errors.highlights}
        >
          <PropTextarea
            value={form.highlights}
            onChange={(e) => handleChange('highlights', e.target.value)}
            rows={4}
            maxLength={2000}
          />
        </PropField>
        <PropField
          label="Technical details"
          labelHt="Detay teknik"
          lang={lang}
          hint={isHt ? 'Yon liy pou chak detay.' : inlineText(lang, 'One line per detail.')}
          error={errors.technical_details}
        >
          <PropTextarea
            value={form.technical_details}
            onChange={(e) => handleChange('technical_details', e.target.value)}
            rows={4}
            maxLength={2000}
          />
        </PropField>
      </PropertyGroup>

      {/* ─── Kind-specific delivery/inventory (contextual) ────── */}
      {form.kind === 'digital' && (
        <PropertyGroup icon="fa-file-arrow-down" label="Delivery" labelHt="Livrezon" lang={lang}>
          <PropField
            label="Download resource"
            labelHt="Resous Telechajman"
            lang={lang}
            error={errors.download_url}
            hint={isHt
              ? 'Fichye oswa lyen achtè a resevwa apre acha (PDF, ZIP, EPUB, imaj, videyo…).'
              : inlineText(lang, 'The file or link the buyer receives after purchase (PDF, ZIP, EPUB, image, video…).')}
          >
            <MediaUploadButton
              value={form.download_url}
              onChange={(v) => handleChange('download_url', v)}
              kind="file"
              label={isHt ? 'Fichye oswa lyen' : inlineText(lang, 'File or link')}
              placeholder="https://example.com/file.zip"
              isPremium={isPremium}
              lang={lang}
            />
          </PropField>
          <p className={styles.propsHint}>
            {isHt
              ? 'Achtè yo pa resevwa lyen an dirèkteman — yo resevwa yon lyen SIYE ki ekspire nan 48 èdtan, ak yon limite 5 téléchajman pa acha. Lyen an parèt nan resi email la, nan paj "Kòmand mwen" epi sou paj pwodwi a apre acha. PA pibliye yon lyen ki gen dwa kité moun pa acha a telechaje.'
              : inlineText(lang, 'Buyers never receive the raw link — they get a SIGNED link that expires in 48 hours, with a 5-download limit per purchase. It appears in the receipt email, on the "My orders" page, and on the product page after purchase. Don\'t list a link you would not hand a single paying buyer.')}
          </p>
        </PropertyGroup>
      )}

      {form.kind === 'physical' && (
        <PropertyGroup icon="fa-print" label="Printify" labelHt="Printify" lang={lang}>
          <PrintifyImportPanel
            isHt={isHt}
            showToast={showToast}
            onImported={onImported}
            onClose={onClose}
            printifyProductId={item?.printify_product_id}
            onRefreshed={refreshFromPrintify}
          />
        </PropertyGroup>
      )}

      {form.kind === 'physical' && (
        <PropertyGroup icon="fa-boxes-stacked" label="Inventory" labelHt="Envantè" lang={lang}>
          <PropField
            label="Stock quantity"
            labelHt="Kantite stock"
            lang={lang}
            hint={isHt ? 'Kite vid si stock la pa limite.' : inlineText(lang, 'Leave empty for unlimited stock.')}
            error={errors.stock}
          >
            <PropInput
              type="number"
              min="0"
              step="1"
              value={form.stock}
              onChange={(e) => handleChange('stock', e.target.value)}
              placeholder={isHt ? 'Illimite' : inlineText(lang, 'Unlimited')}
            />
          </PropField>
          <p className={styles.propsHint}>
            {isHt
              ? 'Paj piblik la montre stock la — "0" parèt kòm pa gen stock. Acha a mande adrès livrezon nan checkout la.'
              : inlineText(lang, 'The public page shows stock — "0" renders as out of stock. Checkout requires a shipping address.')}
          </p>
        </PropertyGroup>
      )}

      {form.kind === 'service' && (
        <PropertyGroup icon="fa-hand-sparkles" label="Delivery" labelHt="Livrezon" lang={lang}>
          <p className={styles.propsHint}>
            {isHt
              ? 'Yon sèvis pa gen fichye ni stock. Achtè a achte sèvis la epi checkout la jere rezèvasyon/kontak — esplike mòd livrezon an (online, an pèsòn, kote...) nan deskripsyon an.'
              : inlineText(lang, 'A service has no file or inventory. Buyers purchase the service and checkout handles booking/contact — explain the delivery method (online, in-person, location…) in the description.')}
          </p>
        </PropertyGroup>
      )}

      <PropertyGroup icon="fa-rocket" label="Publishing" labelHt="Piblikasyon" lang={lang}>
        <PropToggle
          checked={isLive}
          onChange={(v) => handleChange('is_active', v)}
          label={isLive ? 'Visible sou Marketplace' : 'Cache (bouyon)'}
          labelHt={isLive ? 'Visible sou Marketplace' : 'Kache (bouyon)'}
          lang={lang}
        />
        <p className={styles.propsHint}>
          {isHt
            ? 'Yon pwodwi bouyon kache pou achtè yo. Pibliye l sèlman lè l pare.'
            : inlineText(lang, 'A draft product is hidden from buyers. Publish it only when it’s ready.')}
        </p>
      </PropertyGroup>

    </>
  );

  return (
    <>
      <StudioEditorShell
        title={isHt ? 'Editè Pwodwi' : inlineText(lang, 'Product Editor')}
        icon="fa-cube"
        lang={lang}
        docTitle={form.title.trim()}
        isNew={!isEdit}
        badge={statusBadge}
        dirty={dirty}
        saveState={saveState}
        onBack={onClose}
        onPreview={handlePreview}
        onSave={handleSaveDraft}
        saveLabel={hasSaved ? (isHt ? 'Sove Bouyon' : inlineText(lang, 'Save Draft')) : (isHt ? 'Kreye Pwodwi' : inlineText(lang, 'Create Product'))}
        canSave
        onPublish={handlePublish}
        publishLabel={isHt ? 'Pibliye' : inlineText(lang, 'Publish')}
        validation={readiness()}
        onFixValidation={() => {}}
        editor={editorPanel}
        properties={<StudioPropertiesPanel lang={lang}>{propsPanel}</StudioPropertiesPanel>}
      />

      {previewOpen && previewProduct && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.7)', zIndex: 3000, overflowY: 'auto' }}>
          <div style={{ position: 'relative', minHeight: '100%' }}>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              style={{ position: 'absolute', top: 18, right: 18, zIndex: 1, border: 'none', borderRadius: 999, width: 42, height: 42, background: 'rgba(15,23,42,0.72)', color: '#fff', fontSize: 18, cursor: 'pointer' }}
              aria-label={isHt ? 'Fèmen preview' : inlineText(lang, 'Close preview')}
            >
              <i className="fas fa-xmark" aria-hidden="true" />
            </button>
            <ProductDetail
              lang={lang}
              product={previewProduct}
              user={user}
              showToast={showToast}
              onBack={() => setPreviewOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  );
}
