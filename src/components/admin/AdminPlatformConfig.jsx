/**
 * src/components/admin/AdminPlatformConfig.jsx
 *
 * Admin section for editing runtime platform configuration + API keys
 * (PlatformConfig key-value store). Staff can change PayPal, Firebase
 * (notifications), Stripe, Gemini, Sentry and general platform settings
 * WITHOUT a redeploy — the services read get_config() at request time.
 *
 * Secret rows (API keys, tokens) are MASKED by the backend: the UI shows
 * ``••••••••last4`` and can only WRITE a replacement. Leaving the masked
 * value untouched keeps the deployed secret (the backend treats it as a
 * masked echo). Emptying a secret and saving clears it.
 *
 * API:
 *   GET   /api/admin/platform-config/   — list config rows
 *   PATCH /api/admin/platform-config/<id>/ — update a typed value
 *   POST  /api/admin/platform-config/   — create a new key (typed)
 *
 * Route: /sheet/admin/config (wired into AdminDashboard quick links).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminPlatformConfigService } from '../../services/api';
import { loadPlatformMode } from '../../services/platformMode';
import { inlineText } from '../../utils/inlineI18n';

// ─── Human labels for known config keys (EN + HT) ─────────────────────
const KEY_LABELS = {
  // Platform access (Store-only launch switch)
  platform_mode:        { en: 'Platform access mode',        ht: 'Mòd aksè platfòm' },
  reopen_target:        { en: 'Public reopening status',    ht: 'Estati reouvèti piblik' },
  store_only_allow_studio: { en: 'Keep Studio open in Store-only mode', ht: 'Kenbe Studio louvri nan mòd Store sèlman' },
  // Payments
  paypal_client_id:     { en: 'PayPal Client ID',            ht: 'PayPal ID Kliyan' },
  paypal_client_secret: { en: 'PayPal Client Secret',        ht: 'PayPal Sekrè Kliyan' },
  paypal_webhook_id:    { en: 'PayPal Webhook ID',           ht: 'PayPal Webhook ID' },
  paypal_mode:          { en: 'PayPal Mode',                 ht: 'PayPal Mode' },
  paypal_return_url:    { en: 'PayPal Return URL',            ht: 'PayPal Return URL' },
  stripe_secret_key:    { en: 'Stripe Secret Key',           ht: 'Stripe Kle Sekrè' },
  stripe_webhook_secret:{ en: 'Stripe Webhook Secret',       ht: 'Stripe Webhook Sekrè' },
  printify_shipping_policy: { en: 'Printify destination policy (JSON)', ht: 'Règle destinasyon Printify (JSON)' },
  // Notifications
  firebase_server_key:        { en: 'Firebase Server Key',   ht: 'Firebase Kle Sèvè' },
  firebase_credentials_json:  { en: 'Firebase Service Account JSON', ht: 'Firebase JSON Kont Sèvis' },
  push_notifications_enabled: { en: 'Push Notifications',    ht: 'Notifikasyon Pous' },
  // Firebase Web Config (public)
  firebase_api_key:             { en: 'Firebase API Key',            ht: 'Firebase Kle API' },
  firebase_auth_domain:         { en: 'Firebase Auth Domain',        ht: 'Firebase Domèn Otantifikasyon' },
  firebase_database_url:        { en: 'Firebase Database URL',       ht: 'Firebase URL Baz Done' },
  firebase_project_id:          { en: 'Firebase Project ID',         ht: 'Firebase ID Pwojè' },
  firebase_storage_bucket:      { en: 'Firebase Storage Bucket',     ht: 'Firebase Bokit Stokaj' },
  firebase_messaging_sender_id: { en: 'Firebase Sender ID',          ht: 'Firebase ID Expediteur' },
  firebase_app_id:              { en: 'Firebase App ID',             ht: 'Firebase ID Aplikasyon' },
  firebase_measurement_id:      { en: 'Firebase Measurement ID',     ht: 'Firebase ID Mestiraj' },
  firebase_vapid_key:           { en: 'Firebase VAPID Key',          ht: 'Firebase Kle VAPID' },
  // AI & Monitoring
  gemini_api_key:       { en: 'Gemini API Key',              ht: 'Gemini Kle API' },
  ai_services_enabled:  { en: 'AI Services',                 ht: 'Sèvis AI' },
  creole_stt_enabled:   { en: 'Creole speech-to-text (Whisper)', ht: 'Transkripsyon vwa kreyòl (Whisper)' },
  pdf_export_enabled:   { en: 'PDF export (fpdf2)',          ht: 'Ekspò PDF (fpdf2)' },
  sentry_dsn:           { en: 'Sentry DSN',                  ht: 'Sentry DSN' },
  // Authentication
  google_client_id:     { en: 'Google Client ID',            ht: 'Google Kle Kliyan' },
  // General
  signups_enabled:      { en: 'Signups Enabled',             ht: 'Enskripsyon Aktive' },
  creator_apply_enabled:{ en: 'Creator Applications',        ht: 'Aplikasyon Kreyatè' },
  marketplace_enabled:  { en: 'Marketplace',                 ht: 'Marketplace' },
  max_upload_mb:        { en: 'Max Upload (MB)',             ht: 'Max Upload (MB)' },
  session_timeout_minutes: { en: 'Session Timeout (min)',    ht: 'Tan Session (min)' },
  maintenance_message:  { en: 'Maintenance Message',         ht: 'Mesaj Maintnans' },
  data_retention_days:  { en: 'Data Retention (days)',       ht: 'Retansyon Done (jou)' },
  rate_limit_global:    { en: 'Global Rate Limit',           ht: 'Limit Global' },
  wallet_topup_min:     { en: 'Wallet Top-up Minimum ($)',   ht: 'Minimòm Depo ($)' },
  wallet_topup_max:     { en: 'Wallet Top-up Maximum ($)',   ht: 'Maksimòm Depo ($)' },
  // SEO / Verification / Tracking
  custom_head_html:            { en: 'Custom Head HTML / Scripts', ht: 'HTML / Script Tèt Custom' },
  facebook_domain_verification: { en: 'Facebook Domain Verification', ht: 'Verifyasyon Domèn Facebook' },
  google_site_verification:    { en: 'Google Site Verification', ht: 'Verifyasyon Sit Google' },
  google_analytics_id:         { en: 'Google Analytics ID', ht: 'Google Analytics ID' },
  facebook_pixel_id:           { en: 'Meta (Facebook) Pixel ID', ht: 'Meta (Facebook) Pixel ID' },
};

// Keys that render as a multi-line <textarea> instead of a single-line
// input (long raw HTML/script snippets).
const MULTILINE_KEYS = new Set(['custom_head_html', 'printify_shipping_policy']);

// ``paypal_mode`` is a two-state switch, not free text: anything get_mode()
// does not recognise ("Live ", "production", "test") silently falls back to
// sandbox, so a typo looked like a working live store.
const PAYPAL_MODES = ['sandbox', 'live'];

// Store-only launch switch. ``full`` is the platform as it always was;
// ``store_only`` closes every module except the Store (see
// api.middleware.StoreOnlyModeMiddleware for the exact route lists).
const PLATFORM_MODES = [
  { value: 'full', icon: 'fa-layer-group', en: 'Full platform', ht: 'Platfòm konplè' },
  { value: 'store_only', icon: 'fa-store', en: 'Store only', ht: 'Store sèlman' },
];

// ─── Grouped sections shown in the panel ──────────────────────────────
const CONFIG_GROUPS = [
  {
    key: 'platform',
    icon: 'fa-power-off',
    title: { en: 'Platform access', ht: 'Aksè platfòm' },
    desc: {
      en: 'Run Atelnyo as a Store-only shop. Closing the platform changes no data: every page and API comes back exactly as it was when you switch back to Full.',
      ht: 'Fè Atelnyo mache kòm yon boutik Store sèlman. Fèmen platfòm lan pa chanje okenn done: tout paj ak API retounen menm jan lè w remèt li sou Konplè.',
    },
    keys: ['platform_mode', 'reopen_target', 'store_only_allow_studio'],
  },
  {
    key: 'memory',
    icon: 'fa-microchip',
    title: { en: 'Memory — heavy features', ht: 'Memwa — fonksyon lou' },
    desc: {
      en: 'Each switch loads a big library into RAM only when it is ON. Turn one OFF and that library is never imported: the related endpoint answers 503 (or falls back), nothing is deleted. Use these to keep a 512MB server alive. Measured cost: Whisper ~500MB, Gemini ~100MB, PDF ~50MB, Firebase ~30MB.',
      ht: 'Chak switch chaje yon gwo bibliyotèk nan RAM sèlman lè li OUVÈ. Fèmen youn: bibliyotèk la pa janm enpòte, endpoint la reponn 503 (oswa li pran yon lòt chemen), anyen pa efase. Se pou kenbe yon sèvè 512MB an vi. Pri mezire: Whisper ~500MB, Gemini ~100MB, PDF ~50MB, Firebase ~30MB.',
    },
    keys: ['creole_stt_enabled', 'ai_services_enabled', 'push_notifications_enabled', 'pdf_export_enabled'],
  },
  {
    key: 'payments',
    icon: 'fa-credit-card',
    title: { en: 'Payments', ht: 'Peman' },
    desc: { en: 'PayPal & Stripe credentials for checkout and payouts', ht: 'Kle PayPal & Stripe pou acha ak peman' },
    keys: [
      'paypal_client_id', 'paypal_client_secret', 'paypal_webhook_id', 'paypal_mode',
      'paypal_return_url', 'stripe_secret_key', 'stripe_webhook_secret',
    ],
  },
  {
    key: 'printify',
    icon: 'fa-truck-fast',
    title: { en: 'Printify Store', ht: 'Boutik Printify' },
    desc: { en: 'The Store address form and quote gate read this policy, so changes apply immediately. Live product and address quotes are still required at checkout.', ht: 'Fòm adrès Store la ak kontwòl quote yo li règle sa a, kidonk chanjman yo aplike touswit. Quote pwodwi ak adrès an dirèk toujou obligatwa nan checkout.' },
    keys: ['printify_shipping_policy'],
  },
  {
    key: 'notifications',
    icon: 'fa-bell',
    title: { en: 'Notifications', ht: 'Notifikasyon' },
    desc: { en: 'Firebase push notification credentials', ht: 'Kle notifikasyon Firebase' },
    keys: ['firebase_server_key', 'firebase_credentials_json'],
  },
  {
    key: 'firebase-web',
    icon: 'fa-fire',
    title: { en: 'Firebase Web Config', ht: 'Konfig Firebase Web' },
    desc: { en: 'Firebase web app config (public — from Firebase Console → Project Settings)', ht: 'Konfig aplikasyon web Firebase (piblik — soti nan Firebase Console → Paramèt Pwojè)' },
    keys: [
      'firebase_api_key', 'firebase_auth_domain', 'firebase_database_url',
      'firebase_project_id', 'firebase_storage_bucket', 'firebase_messaging_sender_id',
      'firebase_app_id', 'firebase_measurement_id', 'firebase_vapid_key',
    ],
  },
  {
    key: 'ai',
    icon: 'fa-robot',
    title: { en: 'AI & Monitoring', ht: 'AI & Siveyans' },
    desc: {
      en: 'Gemini API key, Sentry monitoring, and the Whisper switch. Turn Creole speech-to-text OFF to free ~500MB of RAM: /transcribe/ then answers 503 and the app keeps its own fallback.',
      ht: 'Kle Gemini, siveyans Sentry, ak switch Whisper la. Fèmen transkripsyon vwa kreyòl la pou lage ~500MB RAM: /transcribe/ ap reponn 503 epi app lan kenbe pwòp solisyon l.',
    },
    keys: ['gemini_api_key', 'sentry_dsn'],
  },
  {
    key: 'auth',
    icon: 'fa-right-to-bracket',
    title: { en: 'Authentication', ht: 'Otantifikasyon' },
    desc: { en: 'Social sign-in providers (Google OAuth client id)', ht: 'Pwovizè koneksyon sosyal (Google OAuth kle kliyan)' },
    keys: ['google_client_id'],
  },
  {
    key: 'general',
    icon: 'fa-sliders',
    title: { en: 'General', ht: 'Jeneral' },
    desc: {
      en: 'Live switches: Signups Enabled (closes /api/signup/), Creator Applications (closes new applications), Max Upload (MB) (lowers the image size cap). The other keys are stored but not enforced by the API yet.',
      ht: 'Switch ki mache tout bon: Enskripsyon (fèmen /api/signup/), Aplikasyon Kreyatè (fèmen nouvo aplikasyon), Max Upload (MB) (bese limit gwosè imaj). Lòt kle yo sere, men API a pa aplike yo ankò.',
    },
    keys: [
      'signups_enabled', 'creator_apply_enabled', 'marketplace_enabled',
      'max_upload_mb', 'session_timeout_minutes', 'maintenance_message',
      'data_retention_days', 'rate_limit_global',
      'wallet_topup_min', 'wallet_topup_max',
    ],
  },
  {
    key: 'seo',
    icon: 'fa-magnifying-glass-chart',
    title: { en: 'SEO / Verification / Tracking', ht: 'SEO / Verifyasyon / Siveyans' },
    desc: { en: 'Paste Facebook/Google verification codes, analytics, or SDK snippets — injected into every page <head> automatically', ht: 'Kole kòd verifyasyon Facebook/Google, analytics, oswa snippet SDK — enjekte otomatikman nan <head> chak paj' },
    keys: [
      'custom_head_html', 'facebook_domain_verification', 'google_site_verification',
      'google_analytics_id', 'facebook_pixel_id',
    ],
  },
];

const VALUE_TYPES = ['str', 'int', 'float', 'bool', 'json'];

// "3 h de sa" / "12 min ago" — a raw ISO timestamp tells an operator nothing
// about whether the failure is from the checkout they just ran or from last
// week.
function relativeTime(iso, isHt) {
  const then = Date.parse(iso || '');
  if (!Number.isFinite(then)) { return ''; }
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) { return isHt ? 'kounya' : 'just now'; }
  if (mins < 60) { return isHt ? `${mins} min de sa` : `${mins} min ago`; }
  const hours = Math.round(mins / 60);
  if (hours < 24) { return isHt ? `${hours} h de sa` : `${hours}h ago`; }
  const days = Math.round(hours / 24);
  return isHt ? `${days} jou de sa` : `${days}d ago`;
}

export default function AdminPlatformConfig({ lang = 'en', showToast }) {
  const isHt = lang === 'ht';
  // Memoized so useCallback deps below (`handleSave`) stay stable.
  const t = useCallback((en, ht) => (isHt ? (ht || en) : en), [isHt]);

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState({}); // key -> draft value
  const [policyCountryDraft, setPolicyCountryDraft] = useState('');
  const [revealed, setRevealed] = useState({}); // key -> show raw input
  const [savingKey, setSavingKey] = useState(null);
  const [testingKey, setTestingKey] = useState(null);
  const [deletingKey, setDeletingKey] = useState(null);
  const [descDraft, setDescDraft] = useState({}); // key -> description draft
  const [descEditingKey, setDescEditingKey] = useState(null);
  const [descSavingKey, setDescSavingKey] = useState(null);
  const [paypalHealth, setPaypalHealth] = useState(null);
  const [webhookCheck, setWebhookCheck] = useState(null);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Add-key form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addDraft, setAddDraft] = useState({ key: '', value_type: 'str', value: '', description: '', is_secret: false });
  const [adding, setAdding] = useState(false);

  // ── Load config rows — fetch lives inside the effect (like other
  // data-fetching components), so no synchronous setState in effect body;
  // retry simply bumps reloadKey to re-run this effect. ──────────────
  useEffect(() => {
    let cancelled = false;
    // The list is paginated (20 rows/page, ordered by key) and ``paypal_mode``
    // sorts past the first page — a single-page fetch silently hid the PayPal
    // environment row (and therefore the live/sandbox switch) from the panel,
    // while the group still claimed defaults were "in effect". Follow ``next``
    // until every row is loaded.
    (async () => {
      try {
        const collected = [];
        let page = 1;
        for (;;) {
          const resp = await adminPlatformConfigService.list({ page });
          const data = resp?.data;
          collected.push(...(Array.isArray(data) ? data : (data?.results || [])));
          const hasNext = !Array.isArray(data) && !!data?.next;
          // Hard stop so a broken ``next`` can never loop forever.
          if (!hasNext || page >= 25) { break; }
          page += 1;
        }
        if (cancelled) { return; }
        setRows(collected);
        setError(null);
      } catch (err) {
        if (cancelled) { return; }
        const status = err?.response?.status;
        setError(
          status === 403
            ? (isHt ? 'Aksè admin obligatwa.' : inlineText(lang, 'Admin access required.'))
            : (isHt ? 'Pa t kapab chaje konfigirasyon an.' : inlineText(lang, 'Could not load config.')),
        );
      } finally {
        if (!cancelled) { setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey, isHt, lang]);

  const rowByKey = useMemo(() => {    const map = {};
    rows.forEach((r) => { map[r.key] = r; });
    return map;
  }, [rows]);

  // The last PayPal OAuth failure (mode + PayPal's own reason). Checkout only
  // ever shows the shopper "temporarily unavailable", so this is the one place
  // an owner can read WHY a real payment failed without the server log.
  useEffect(() => {
    let cancelled = false;
    adminPlatformConfigService.paypalHealth()
      .then((resp) => { if (!cancelled) { setPaypalHealth(resp?.data || null); } })
      .catch(() => { if (!cancelled) { setPaypalHealth(null); } });
    return () => { cancelled = true; };
  }, [reloadKey]);

  // "Does the webhook answer?" — the only proof available without PayPal
  // sending a signed delivery. A correct endpoint answers 400 to an unsigned
  // probe, which is exactly what this reports.
  const runWebhookCheck = async () => {
    setWebhookBusy(true);
    setWebhookCheck(null);
    try {
      const resp = await adminPlatformConfigService.paypalWebhookCheck();
      setWebhookCheck(resp?.data || null);
    } catch {
      setWebhookCheck({
        ok: false,
        detail: t(
          'The check could not run. Reload the page and try again.',
          'Tès la pa t kapab kouri. Rechaje paj la epi eseye ankò.',
        ),
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  // Rows whose key is not part of any CONFIG_GROUP (custom keys added
  // via the "Add Key" form) still need a home — they render in their
  // own "Other Keys" section at the bottom so they stay visible,
  // editable and deletable. Before, they were created in the DB but
  // never shown — which read as "adding keys doesn't work".
  const otherRows = useMemo(() => {
    const grouped = new Set(CONFIG_GROUPS.flatMap((g) => g.keys));
    return rows.filter((r) => !grouped.has(r.key));
  }, [rows]);

  const handleSave = useCallback(async (row) => {
    const value = (editing[row.key] ?? row.value ?? '').trim();
    // For secrets: empty + a previously set value means "clear" — keep as-is.
    setSavingKey(row.key);
    try {
      await adminPlatformConfigService.update(row.id, { value });
      showToast?.(
        t('✅ Config saved — takes effect immediately.', '✅ Konfigirasyon sove — efektiv toudennen.'),
        'check-circle',
      );
      // Drop the draft so the input re-syncs to the server value
      // (masked for secrets) and the Save button disables again.
      setEditing((e) => { const next = { ...e }; delete next[row.key]; return next; });
      setReloadKey((k) => k + 1);
    } catch (err) {
      const detail = err?.response?.data?.value?.[0]
        || err?.response?.data?.error
        || err?.response?.data?.detail
        || t('Could not save config.', 'Pa t kapab sove konfigirasyon an.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setSavingKey(null);
    }
  }, [editing, showToast, t]);

  // Flip paypal_mode between sandbox and live. One click saves the exact
  // token the gateway understands — no free-text value to mistype.
  const handleSetMode = useCallback(async (row, mode) => {
    setSavingKey(row.key);
    try {
      await adminPlatformConfigService.update(row.id, { value: mode });
      showToast?.(
        mode === 'live'
          ? t('✅ Live mode saved — PayPal now charges real cards.', '✅ Mòd live sove — PayPal ap pran kat reyèl kounya.')
          : t('✅ Sandbox mode saved — payments are test-only.', '✅ Mòd sandbox sove — peman yo se tès sèlman.'),
        'check-circle',
      );
      setEditing((e) => { const next = { ...e }; delete next[row.key]; return next; });
      setReloadKey((k) => k + 1);
    } catch (err) {
      const detail = err?.response?.data?.value?.[0]
        || err?.response?.data?.error
        || err?.response?.data?.detail
        || t('Could not change the PayPal mode.', 'Pa t kapab chanje mòd PayPal la.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setSavingKey(null);
    }
  }, [showToast, t]);

  // Store-only launch switch — the most consequential toggle in this panel,
  // so it confirms first and then force-refreshes the cached public config.
  // Without that refresh this very tab keeps the old mode until the 5-minute
  // publicConfig TTL expires, which reads as "the switch did nothing".
  const handleSetPlatformMode = useCallback(async (row, mode) => {
    if (mode === 'store_only' && !window.confirm(
      t(
        'Close the whole platform except the Store? Every other page and API answers "Store only" until you choose Full platform again. No data is deleted.',
        'Fèmen tout platfòm lan eksepte Store a? Tout lòt paj ak API ap reponn "Store sèlman" jiskaske w chwazi Platfòm konplè ankò. Anyen pa efase.',
      ),
    )) { return; }
    setSavingKey(row.key);
    try {
      await adminPlatformConfigService.update(row.id, { value: mode });
      await loadPlatformMode({ force: true });
      showToast?.(
        mode === 'store_only'
          ? t('✅ Store-only mode is on — the platform is closed except the Store.', '✅ Mòd Store sèlman aktive — platfòm lan fèmen eksepte Store a.')
          : t('✅ Full platform restored.', '✅ Platfòm konplè retounen.'),
        'check-circle',
      );
      setEditing((e) => { const next = { ...e }; delete next[row.key]; return next; });
      setReloadKey((k) => k + 1);
    } catch (err) {
      const detail = err?.response?.data?.value?.[0]
        || err?.response?.data?.error
        || err?.response?.data?.detail
        || t('Could not change the platform mode.', 'Pa t kapab chanje mòd platfòm lan.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setSavingKey(null);
    }
  }, [showToast, t]);

  const handleAdd = useCallback(async () => {
    const key = addDraft.key.trim();
    if (!key) {
      showToast?.(t('Key name is required.', 'Non kle a obligatwa.'), 'circle-exclamation');
      return;
    }
    setAdding(true);
    try {
      await adminPlatformConfigService.create({
        key,
        value: addDraft.value ?? '',
        value_type: addDraft.value_type || 'str',
        description: addDraft.description || '',
        is_secret: !!addDraft.is_secret,
      });
      showToast?.(
        t(`✅ Key "${key}" saved.`, `✅ Kle "${key}" sove.`),
        'check-circle',
      );
      setAddDraft({ key: '', value_type: 'str', value: '', description: '', is_secret: false });
      setShowAddForm(false);
      setReloadKey((k) => k + 1);
    } catch (err) {
      const detail = err?.response?.data?.error
        || err?.response?.data?.detail
        || err?.response?.data?.key?.[0]
        || t('Could not add key.', 'Pa t kapab ajoute kle a.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setAdding(false);
    }
  }, [addDraft, showToast, t]);

  // Test the value on screen against its provider (format + live check).
  // An unsaved draft must be probed too: testing the stale stored value made
  // a freshly pasted key report "invalid_client".
  const handleTest = useCallback(async (row) => {
    setTestingKey(row.key);
    try {
      // A new PayPal ID + Secret (or mode) is often typed before either row
      // is saved. Send the sibling drafts so the test probes the pair that is
      // on screen instead of pairing a new value with the stale stored one.
      const related = {};
      if (row.key.startsWith('paypal')) {
        ['paypal_client_id', 'paypal_client_secret', 'paypal_mode'].forEach((key) => {
          const draft = editing[key];
          if (typeof draft === 'string' && draft.trim()) related[key] = draft;
        });
      }
      const resp = await adminPlatformConfigService.test(row.id, editing[row.key], related);
      const { ok, message } = resp?.data || {};
      showToast?.(
        message || (ok ? t('Key looks good.', 'Kle a sanble bon.') : t('Key check failed.', 'Tès kle a echwe.')),
        ok ? 'check-circle' : 'circle-exclamation',
      );
    } catch (err) {
      const detail = err?.response?.data?.detail
        || err?.response?.data?.error
        || t('Could not run the key test.', 'Pa t kapab teste kle a.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setTestingKey(null);
      // Refresh the health strip: a failing Test must show up as the last
      // recorded failure, not just as a toast that disappears.
      setReloadKey((k) => k + 1);
    }
  }, [showToast, t, editing]);

  // Delete a key (with confirmation).
  const handleDelete = useCallback(async (row) => {
    const label = KEY_LABELS[row.key];
    const display = label ? (isHt ? label.ht : label.en) : row.key;
    if (!window.confirm(
      t(
        `Delete key "${display}" permanently? This cannot be undone.`,
        `Efase kle "${display}" definitivman? Aksyon sa a pa ka ranvèse.`,
      ),
    )) { return; }
    setDeletingKey(row.key);
    try {
      await adminPlatformConfigService.remove(row.id);
      showToast?.(
        t(`✅ Key "${display}" deleted.`, `✅ Kle "${display}" efase.`),
        'check-circle',
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      const detail = err?.response?.data?.detail
        || err?.response?.data?.error
        || t('Could not delete the key.', 'Pa t kapab efase kle a.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setDeletingKey(null);
    }
  }, [showToast, t, isHt]);

  // Save an edited description (PATCH description only).
  const handleSaveDescription = useCallback(async (row) => {
    const desc = (descDraft[row.key] ?? row.description ?? '').trim();
    setDescSavingKey(row.key);
    try {
      await adminPlatformConfigService.update(row.id, { description: desc });
      showToast?.(
        t('✅ Description saved.', '✅ Deskripsyon sove.'),
        'check-circle',
      );
      setDescDraft((d) => { const next = { ...d }; delete next[row.key]; return next; });
      setDescEditingKey(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      const detail = err?.response?.data?.detail
        || err?.response?.data?.error
        || t('Could not save the description.', 'Pa t kapab sove deskripsyon an.');
      showToast?.(detail, 'circle-exclamation');
    } finally {
      setDescSavingKey(null);
    }
  }, [descDraft, showToast, t]);

  const updatePrintifyPolicy = (row, country, active) => {
    let policy;
    try {
      policy = JSON.parse(editing[row.key] ?? row.value ?? '{}');
    } catch {
      showToast?.(t('Fix the JSON policy before changing a country.', 'Korije JSON règle a anvan ou chanje yon peyi.'), 'circle-exclamation');
      return;
    }
    if (!policy || Array.isArray(policy) || typeof policy !== 'object') {
      showToast?.(t('Shipping policy must be a country-code object.', 'Règle livrezon an dwe yon objè kòd peyi.'), 'circle-exclamation');
      return;
    }
    policy[country] = { ...(policy[country] || {}), active };
    setEditing((previous) => ({ ...previous, [row.key]: JSON.stringify(policy, null, 2) }));
  };

  const addPolicyCountry = (row) => {
    const country = policyCountryDraft.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) {
      showToast?.(t('Enter a two-letter country code.', 'Antre kòd peyi ki gen de lèt la.'), 'circle-exclamation');
      return;
    }
    updatePrintifyPolicy(row, country, false);
    setPolicyCountryDraft('');
  };

  // One switch, rendered twice: on the row's own controls and pinned in the
  // Payments header. The environment is the most expensive thing to get wrong
  // here, so it must never depend on scrolling to (or finding) a single row.
  const renderModeSwitch = (row) => {
    const current = String(editing[row.key] ?? row.value ?? '').trim().toLowerCase();
    const busy = savingKey === row.key;
    return (
      <div
        className="ad-cfg-mode-switch"
        role="group"
        aria-label={t('PayPal environment', 'Anviwònman PayPal')}
      >
        {PAYPAL_MODES.map((mode) => {
          const active = current === mode;
          return (
            <button
              key={mode}
              type="button"
              className={`ad-cfg-mode-btn ad-cfg-mode-${mode}${active ? ' is-active' : ''}`}
              aria-pressed={active}
              disabled={busy || active}
              onClick={() => handleSetMode(row, mode)}
              title={mode === 'live'
                ? t(
                  'Live mode — real cards are charged. Selecting it saves immediately.',
                  'Mòd live — kat reyèl ap peye. Lè w chwazi l, li sove touswit.',
                )
                : t(
                  'Sandbox mode — test payments only, no real money. Selecting it saves immediately.',
                  'Mòd sandbox — peman tès sèlman, pa gen lajan reyèl. Lè w chwazi l, li sove touswit.',
                )}
            >
              {busy && !active
                ? <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                : <i className={`fas ${mode === 'live' ? 'fa-bolt' : 'fa-flask'}`} aria-hidden="true" />}
              {' '}{mode === 'live' ? t('Live', 'Live') : t('Sandbox', 'Sandbox')}
            </button>
          );
        })}
      </div>
    );
  };

  // Two-state switch for the platform itself. Reuses the PayPal switch's
  // styling so the panel has ONE pattern for "this choice is a mode, not
  // free text" — a typed "Store Only" would not match the backend token.
  const renderPlatformModeSwitch = (row) => {
    const current = String(editing[row.key] ?? row.value ?? '').trim().toLowerCase();
    const busy = savingKey === row.key;
    return (
      <div
        className="ad-cfg-mode-switch"
        role="group"
        aria-label={t('Platform access mode', 'Mòd aksè platfòm')}
      >
        {PLATFORM_MODES.map((mode) => {
          const active = current === mode.value;
          return (
            <button
              key={mode.value}
              type="button"
              className={`ad-cfg-mode-btn ad-cfg-mode-${mode.value === 'full' ? 'live' : 'sandbox'}${active ? ' is-active' : ''}`}
              aria-pressed={active}
              disabled={busy || active}
              onClick={() => handleSetPlatformMode(row, mode.value)}
              title={mode.value === 'store_only'
                ? t(
                  'Closes every module except the Store. Nothing is deleted — choosing Full platform restores it all.',
                  'Fèmen tout modil eksepte Store a. Anyen pa efase — lè w chwazi Platfòm konplè tout bagay retounen.',
                )
                : t(
                  'The whole platform is reachable (normal mode).',
                  'Tout platfòm lan aksesib (mòd nòmal).',
                )}
            >
              {busy && !active
                ? <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                : <i className={`fas ${mode.icon}`} aria-hidden="true" />}
              {' '}{isHt ? mode.ht : mode.en}
            </button>
          );
        })}
      </div>
    );
  };

  const renderRow = (row) => {
    const label = KEY_LABELS[row.key];
    const isBool = row.value_type === 'bool';
    const isSecret = !!row.is_secret;
    const currentVal = row.value ?? '';
    const draft = editing[row.key] ?? currentVal;
    const unchanged = draft === String(currentVal ?? '');

    const editingDesc = descEditingKey === row.key;
    const descDraftValue = descDraft[row.key] ?? row.description ?? '';

    return (
      <div key={row.key} className="ad-cfg-row">
        <div className="ad-cfg-info">
          <div className="ad-cfg-label">
            {label ? (isHt ? label.ht : label.en) : row.key}
            {isSecret && <span className="ad-cfg-secret-badge" title="Secret — never shown in full"><i className="fas fa-lock" aria-hidden="true" /> secret</span>}
          </div>
          <div className="ad-cfg-key">
            <code>{row.key}</code> · {row.value_type}
            {row.source && (
              <span
                className={`ad-cfg-source-badge ad-cfg-source-${row.source}`}
                title={row.source === 'environment'
                  ? t(
                    `This row is empty — the live value comes from the ${row.source_env_var || 'environment'} env var. Saving here only fixes it if nothing reads the env var first.`,
                    `Liy sa a vid — se varyab anviwònman ${row.source_env_var || 'environment'} ki bay valè an efè a. Sove isit la pa chanje anyen si yon sèvis li env var la anvan.`,
                  )
                  : row.source === 'database'
                    ? t(
                      'Stored in this row — the platform reads this value.',
                      'Sove nan liy sa a — se valè sa a platfòm nan li.',
                    )
                    : t(
                      'Nothing stored and no env var in effect.',
                      'Pa gen valè sere e pa gen varyab anviwònman an efè.',
                    )}
              >
                {row.source === 'database'
                  ? t('database', 'baz done')
                  : row.source === 'environment'
                    ? t('env', 'env')
                    : t('empty', 'vid')}
              </span>
            )}
            {!editingDesc && (
              <>
                {row.description
                  ? <span className="ad-cfg-desc"> — {row.description}</span>
                  : <span className="ad-cfg-desc ad-cfg-desc-empty">{t('No description', 'Pa gen deskripsyon')}</span>}
                <button
                  type="button"
                  className="ad-cfg-desc-edit"
                  onClick={() => { setDescDraft((d) => ({ ...d, [row.key]: row.description ?? '' })); setDescEditingKey(row.key); }}
                  title={t('Edit description', 'Modifye deskripsyon')}
                  aria-label={t('Edit description', 'Modifye deskripsyon')}
                >
                  <i className="fas fa-pen" aria-hidden="true" />
                </button>
              </>
            )}
            {editingDesc && (
              <span className="ad-cfg-desc-edit-wrap">
                <input
                  className="ad-cfg-desc-input"
                  value={descDraftValue}
                  onChange={(e) => setDescDraft((d) => ({ ...d, [row.key]: e.target.value }))}
                  placeholder={t('What is this key used for?', 'Kisa kle sa a sèvi pou?')}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { handleSaveDescription(row); }
                    if (e.key === 'Escape') { setDescEditingKey(null); }
                  }}
                />
                <button
                  type="button"
                  className="ad-cfg-desc-edit"
                  onClick={() => handleSaveDescription(row)}
                  disabled={descSavingKey === row.key}
                  title={t('Save description', 'Sove deskripsyon')}
                  aria-label={t('Save description', 'Sove deskripsyon')}
                >
                  {descSavingKey === row.key
                    ? <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                    : <i className="fas fa-check" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="ad-cfg-desc-edit"
                  onClick={() => { setDescEditingKey(null); setDescDraft((d) => { const next = { ...d }; delete next[row.key]; return next; }); }}
                  title={t('Cancel', 'Anile')}
                  aria-label={t('Cancel', 'Anile')}
                >
                  <i className="fas fa-times" aria-hidden="true" />
                </button>
              </span>
            )}
          </div>
        </div>
        <div className="ad-cfg-controls">
          {isBool ? (
            <label className="ad-cfg-bool">
              <input
                type="checkbox"
                checked={draft === 'true'}
                onChange={(e) => setEditing((prev) => ({ ...prev, [row.key]: e.target.checked ? 'true' : 'false' }))}
              />
              <span>{draft === 'true' ? (isHt ? 'Aktive' : inlineText(lang, 'Enabled')) : (isHt ? 'Fèmen' : inlineText(lang, 'Disabled'))}</span>
            </label>
          ) : row.key === 'platform_mode' ? (
            renderPlatformModeSwitch(row)
          ) : row.key === 'paypal_mode' ? (
            renderModeSwitch(row)
          ) : MULTILINE_KEYS.has(row.key) ? (
            <>
              <textarea
                className="ad-cfg-input ad-cfg-textarea"
                rows={6}
                value={draft}
                onChange={(e) => setEditing((prev) => ({ ...prev, [row.key]: e.target.value }))}
                aria-label={label ? (isHt ? label.ht : label.en) : row.key}
                autoComplete="off"
                spellCheck={false}
                placeholder={row.key === 'printify_shipping_policy'
                  ? '{ "US": { "active": true, "verified_at": null } }'
                  : t('Paste HTML / <script> snippets here…', 'Kole HTML / <script> snippets isit la…')}
              />
              {row.key === 'printify_shipping_policy' && (() => {
                let policy = {};
                try {
                  const parsed = JSON.parse(draft || '{}');
                  if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
                    policy = parsed;
                  }
                } catch { /* The editable JSON error is preserved for correction. */ }
                return (
                  <div className="ad-cfg-printify-policy" aria-label={t('Shipping country policy', 'Règle peyi livrezon')}>
                    <p>{t('Only explicitly active countries and variant shipping profiles are offered. Any enabled country still needs a live product and address quote at checkout.', 'Sèl peyi ki aktive klè ak peyi ki nan shipping profile varyant yo vin disponib. Chak peyi aktive toujou bezwen quote aktyèl pwodwi ak adrès nan checkout.')}</p>
                    {Object.keys(policy).sort().map((country) => {
                      const entry = policy[country] || {};
                      const lastQuote = entry.last_quote_at || entry.verified_at;
                      return (
                        <label key={country} className="ad-cfg-bool">
                          <input
                            type="checkbox"
                            checked={entry.active === true}
                            onChange={(event) => updatePrintifyPolicy(row, country, event.target.checked)}
                            aria-label={`${country} ${t('shipping enabled', 'livrezon aktive')}`}
                          />
                          <span>{country}: {lastQuote
                            ? `${t('Last successful live quote', 'Dènye quote an dirèk ki reyisi')}: ${lastQuote}`
                            : t('No successful quote recorded yet', 'Pa gen quote ki reyisi anrejistre ankò')}</span>
                        </label>
                      );
                    })}
                    <div className="ad-cfg-add-grid">
                      <input
                        className="ad-cfg-input"
                        value={policyCountryDraft}
                        onChange={(event) => setPolicyCountryDraft(event.target.value)}
                        maxLength={2}
                        placeholder={t('Country code, e.g. CA', 'Kòd peyi, pa egzanp CA')}
                        aria-label={t('Add country code', 'Ajoute kòd peyi')}
                      />
                      <button type="button" className="ad-dash-panel-action-btn" onClick={() => addPolicyCountry(row)}>
                        {t('Add disabled country', 'Ajoute peyi fèmen')}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </>
          ) : (
            <>
              <input
                className="ad-cfg-input"
                type={isSecret && !revealed[row.key] ? 'password' : 'text'}
                value={draft}
                onChange={(e) => setEditing((prev) => ({ ...prev, [row.key]: e.target.value }))}
                placeholder={isSecret && !currentVal ? '••••••••' : undefined}
                aria-label={label ? (isHt ? label.ht : label.en) : row.key}
                autoComplete="off"
                spellCheck={false}
              />
              {isSecret && (
                <button
                  type="button"
                  className="ad-cfg-eye"
                  onClick={() => setRevealed((prev) => ({ ...prev, [row.key]: !prev[row.key] }))}
                  title={revealed[row.key]
                    ? t('Hide value', 'Kache valè a')
                    : t('Show value (still masked)', 'Montre valè a (toujou maske)')}
                  aria-label={revealed[row.key] ? 'Hide value' : 'Show value'}
                >
                  <i className={`fas ${revealed[row.key] ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" />
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="ad-dash-panel-action-btn"
            onClick={() => handleSave(row)}
            disabled={savingKey === row.key || unchanged}
          >
            {savingKey === row.key ? (
              <><i className="fas fa-spinner fa-spin" aria-hidden="true" /> {t('Saving...', 'Ap sove...')}</>
            ) : (
              <><i className="fas fa-save" aria-hidden="true" /> {t('Save', 'Sove')}</>
            )}
          </button>
          <button
            type="button"
            className="ad-dash-panel-action-btn ad-cfg-btn-test"
            onClick={() => handleTest(row)}
            disabled={testingKey === row.key || deletingKey === row.key}
            title={t('Test this key against its provider', 'Teste kle sa a ak founisè li')}
          >
            {testingKey === row.key ? (
              <><i className="fas fa-spinner fa-spin" aria-hidden="true" /> {t('Testing...', 'Ap teste...')}</>
            ) : (
              <><i className="fas fa-flask" aria-hidden="true" /> {t('Test', 'Teste')}</>
            )}
          </button>
          <button
            type="button"
            className="ad-dash-panel-action-btn ad-cfg-btn-delete"
            onClick={() => handleDelete(row)}
            disabled={deletingKey === row.key || testingKey === row.key}
            title={t('Delete key', 'Efase kle')}
            aria-label={t('Delete key', 'Efase kle')}
          >
            {deletingKey === row.key ? (
              <i className="fas fa-spinner fa-spin" aria-hidden="true" />
            ) : (
              <i className="fas fa-trash-alt" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="ad-dash-panel">
      <div className="ad-dash-panel-header">
        <h2 className="ad-dash-panel-title">
          <i className="fas fa-key" aria-hidden="true" />
          {' '}{t('API Keys & Platform Config', 'Kle API & Konfigirasyon')}
        </h2>
        <span className="ad-dash-panel-badge">
          {t('Runtime — no redeploy', 'Efektiv — pa bezwen redeploy')}
        </span>
        <button
          type="button"
          className="ad-dash-panel-action-btn"
          onClick={() => setShowAddForm((v) => !v)}
        >
          <i className={`fas ${showAddForm ? 'fa-minus' : 'fa-plus'}`} aria-hidden="true" />
          {' '}{t(showAddForm ? 'Close' : 'Add Key', showAddForm ? 'Fèmen' : 'Ajoute Kle')}
        </button>
      </div>

      <div className="ad-dash-panel-body">
        {/* ── Pinned access switch ─────────────────────────────────
             The SAME value as the row in the "Platform access" group
             below — deliberately rendered twice. During an incident the
             owner must not have to scroll or hunt for the one control that
             closes the platform; and if the DB-backed list fails to load,
             this card still shows the switch from whatever row arrived. */}
        {rowByKey.platform_mode && (
          <div className="ad-cfg-group">
            <div className="ad-cfg-group-head">
              <span className="ad-cfg-group-title">
                <i className="fas fa-power-off" aria-hidden="true" />
                {' '}{t('Platform access', 'Aksè platfòm')}
              </span>
              <span className="ad-cfg-group-desc">
                {t(
                  'Close everything except the Store. Same switch as the Platform access section below.',
                  'Fèmen tout bagay eksepte Store a. Menm switch ak seksyon Aksè platfòm anba a.',
                )}
              </span>
            </div>
            <div className="ad-cfg-row">
              <div className="ad-cfg-info">
                <div className="ad-cfg-label">{t('Platform access mode', 'Mòd aksè platfòm')}</div>
                <div className="ad-cfg-key"><code>platform_mode</code></div>
              </div>
              <div className="ad-cfg-controls">
                {renderPlatformModeSwitch(rowByKey.platform_mode)}
              </div>
            </div>
          </div>
        )}

        {/* ── Add-new-key form — always available, even while the list
             loads or errors: adding a key must never be blocked by a
             transient list failure. ────────────────────────────── */}
        {showAddForm && (
          <div className="ad-cfg-add-form">
            <div className="ad-cfg-add-title">
              <i className="fas fa-plus-circle" aria-hidden="true" />
              {' '}{t('Add a new API key / config', 'Ajoute yon nouvo kle API / konfigirasyon')}
            </div>
            <div className="ad-cfg-add-grid">
              <label className="ad-cfg-add-field">
                <span>{t('Key name', 'Non kle')}</span>
                <input
                  value={addDraft.key}
                  onChange={(e) => setAddDraft((d) => ({ ...d, key: e.target.value }))}
                  placeholder="e.g. openai_api_key"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="ad-cfg-add-field">
                <span>{t('Type', 'Kalite')}</span>
                <select
                  value={addDraft.value_type}
                  onChange={(e) => setAddDraft((d) => ({ ...d, value_type: e.target.value }))}
                >
                  {VALUE_TYPES.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
                </select>
              </label>
              <label className="ad-cfg-add-field ad-cfg-add-field-wide">
                <span>{t('Value', 'Valè')}</span>
                <input
                  type={addDraft.is_secret ? 'password' : 'text'}
                  value={addDraft.value}
                  onChange={(e) => setAddDraft((d) => ({ ...d, value: e.target.value }))}
                  placeholder={t('The key value / secret', 'Valè kle a / sekrè a')}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="ad-cfg-add-field ad-cfg-add-field-wide">
                <span>{t('Description', 'Deskripsyon')}</span>
                <input
                  value={addDraft.description}
                  onChange={(e) => setAddDraft((d) => ({ ...d, description: e.target.value }))}
                  placeholder={t('What is this key used for?', 'Kisa kle sa a sèvi pou?')}
                />
              </label>
              <label className="ad-cfg-add-field ad-cfg-add-check">
                <input
                  type="checkbox"
                  checked={addDraft.is_secret}
                  onChange={(e) => setAddDraft((d) => ({ ...d, is_secret: e.target.checked }))}
                />
                <span>{t('Secret (never shown in full)', 'Sekrè (poko montre konplè)')}</span>
              </label>
              <div className="ad-cfg-add-actions">
                <button
                  type="button"
                  className="ad-dash-panel-action-btn"
                  onClick={handleAdd}
                  disabled={adding}
                >
                  {adding ? (
                    <><i className="fas fa-spinner fa-spin" aria-hidden="true" /> {t('Adding...', 'Ap ajoute...')}</>
                  ) : (
                    <><i className="fas fa-plus" aria-hidden="true" /> {t('Add Key', 'Ajoute Kle')}</>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <div className="ad-dash-panel-loading">
            <i className="fas fa-spinner fa-spin" aria-hidden="true" />
          </div>
        ) : error ? (
          <div className="ad-dash-error-banner">
            <i className="fas fa-circle-exclamation" aria-hidden="true" />
            <span>{error}</span>
            <button type="button" onClick={() => setReloadKey((k) => k + 1)}>{t('Retry', 'Eseye ankò')}</button>
          </div>
        ) : (
          <>
            {/* ── Grouped config rows ──────────────────────────── */}
            {CONFIG_GROUPS.map((group) => {
              const groupRows = rows.filter((r) => group.keys.includes(r.key));
              const missing = group.keys.filter((k) => !rowByKey[k]);
              if (groupRows.length === 0 && missing.length === 0) {return null;}
              return (
                <div key={group.key} className="ad-cfg-group">
                  <div className="ad-cfg-group-head">
                    <span className="ad-cfg-group-title">
                      <i className={`fas ${group.icon}`} aria-hidden="true" />
                      {' '}{isHt ? group.title.ht : group.title.en}
                    </span>
                    <span className="ad-cfg-group-desc">
                      {isHt ? group.desc.ht : group.desc.en}
                    </span>
                    {group.key === 'payments' && rowByKey['paypal_mode'] && (
                      <span className="ad-cfg-group-mode">
                        <span className="ad-cfg-group-mode-label">
                          {t('PayPal environment', 'Anviwònman PayPal')}
                        </span>
                        {renderModeSwitch(rowByKey['paypal_mode'])}
                      </span>
                    )}
                  </div>
                  {missing.length > 0 && (
                    <p className="ad-cfg-hint">
                      {t('Defaults / env in effect for:', 'Valè defo / env ap itilize pou:')}{' '}
                      {missing.join(', ')}
                    </p>
                  )}                  {group.key === 'payments' && (
                    <div className={`ad-cfg-paypal-health${paypalHealth?.last_failure ? ' is-failed' : ''}`}>
                      <div className="ad-cfg-paypal-health-head">
                        <i
                          className={`fas ${paypalHealth?.last_failure ? 'fa-circle-exclamation' : 'fa-circle-check'}`}
                          aria-hidden="true"
                        />
                        <span>
                          {paypalHealth?.last_failure
                            ? t(
                              `Last PayPal rejection: ${paypalHealth.last_failure.error_code || 'unknown'}`
                              + ` (HTTP ${paypalHealth.last_failure.http_status ?? '—'})`
                              + ` in ${paypalHealth.last_failure.mode || '?'} mode,`
                              + ` ${relativeTime(paypalHealth.last_failure.at, false)}.`,
                              `Dènye refi PayPal: ${paypalHealth.last_failure.error_code || 'enkoni'}`
                              + ` (HTTP ${paypalHealth.last_failure.http_status ?? '—'})`
                              + ` nan mòd ${paypalHealth.last_failure.mode || '?'},`
                              + ` ${relativeTime(paypalHealth.last_failure.at, true)}.`,
                            )
                            : t(
                              'No PayPal rejection recorded by the worker that served this page.',
                              'Pa gen refi PayPal ki anrejistre pa worker ki sèvi paj sa a.',
                            )}
                        </span>
                        <button
                          type="button"
                          className="ad-cfg-paypal-health-refresh"
                          onClick={() => setReloadKey((k) => k + 1)}
                          title={t('Refresh', 'Rafraîchi')}
                          aria-label={t('Refresh the PayPal failure record', 'Rafraîchi dosye echèk PayPal la')}
                        >
                          <i className="fas fa-rotate" aria-hidden="true" />
                        </button>
                      </div>
                      {paypalHealth?.last_failure?.error_description && (
                        <p className="ad-cfg-paypal-health-detail">
                          {paypalHealth.last_failure.error_description}
                        </p>
                      )}
                      <p className="ad-cfg-paypal-health-meta">
                        {t('mode', 'mòd')}: <code>{paypalHealth?.mode || '—'}</code>
                        {' · '}
                        {t('last success', 'dènye siksè')}:{' '}
                        {paypalHealth?.last_success
                          ? relativeTime(paypalHealth.last_success.at, isHt)
                          : t('never', 'pa janm')}
                      </p>
                      <p className="ad-cfg-paypal-health-meta">
                        {t('webhook id', 'id webhook')}:{' '}
                        <code>
                          {paypalHealth?.webhook?.id_masked
                            ? `${paypalHealth.webhook.id_masked}${paypalHealth.webhook.id_looks_valid ? '' : ` (${t('not shaped like a webhook id', 'pa gen fòm yon id webhook')})`}`
                            : t('not set', 'pa mete')}
                        </code>
                        {' · '}
                        {t('events', 'evènman')}: {paypalHealth?.webhook?.events_total ?? 0}
                        {' ('}{t('last 7d', '7 dènye jou')}: {paypalHealth?.webhook?.events_last_7d ?? 0}{')'}
                      </p>
                      <p className="ad-cfg-paypal-health-detail">
                        {paypalHealth?.webhook?.endpoint || paypalHealth?.webhook?.path || ''}
                      </p>
                      <div className="ad-cfg-paypal-health-head">
                        <button
                          type="button"
                          className="ad-cfg-paypal-health-check"
                          onClick={runWebhookCheck}
                          disabled={webhookBusy}
                        >
                          <i className="fas fa-plug" aria-hidden="true" />
                          {' '}
                          {webhookBusy
                            ? t('Checking…', 'Ap verifye…')
                            : t('Test webhook', 'Teste webhook')}
                        </button>
                      </div>
                      {webhookCheck && (
                        <p
                          className={`ad-cfg-paypal-health-meta${webhookCheck.ok ? '' : ' is-failed'}`}
                          role="status"
                        >
                          {webhookCheck.ok ? '✅ ' : '⚠️ '}
                          {webhookCheck.detail}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="ad-cfg-list">
                    {groupRows.map(renderRow)}
                  </div>
                </div>
              );
            })}

            {/* ── Other / custom keys (not in any config group) ── */}
            {otherRows.length > 0 && (
              <div className="ad-cfg-group">
                <div className="ad-cfg-group-head">
                  <span className="ad-cfg-group-title">
                    <i className="fas fa-plus-circle" aria-hidden="true" />
                    {' '}{t('Other Keys', 'Lòt Kle')}
                  </span>
                  <span className="ad-cfg-group-desc">
                    {t('Custom keys added by admins', 'Kle koutim admin yo te ajoute')}
                  </span>
                </div>
                <div className="ad-cfg-list">
                  {otherRows.map(renderRow)}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
