/**
 * src/store/StoreManagePage.jsx
 *
 * The staff space while the platform runs as a Store-only shop.
 *
 * In this mode the rest of the platform is closed, so the admin dashboard is
 * mostly dead ends. What an owner actually needs from the Store is the two
 * things that are still live: the products the shop sells (Studio, scoped to
 * Products) and the switch that reopens everything. Offering only those two
 * keeps the space honest — nothing here can answer 503.
 *
 * Staff-only: a shopper who lands on /store/manage goes back to the Store.
 */
import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuthStore } from './useAuthStore';
import { platformModeState, subscribeToPlatformMode } from '../services/platformMode';
import { SHEETS } from '../routes/sheets';

const CARDS = [
  {
    key: 'products',
    to: '/studio/products',
    icon: 'fa-cube',
    title: 'Products',
    titleHt: 'Pwodwi',
    body: 'Everything the Store sells: add a product, edit a price, manage stock.',
    bodyHt: 'Tout sa Store a vann: ajoute yon pwodwi, chanje yon pri, jere stòk.',
  },
  {
    key: 'access',
    to: SHEETS.ADMIN_DASHBOARD,
    icon: 'fa-toggle-on',
    title: 'Platform access',
    titleHt: 'Aksè platfòm',
    body: 'Turn Store-only off — every page and API comes back exactly as it was.',
    bodyHt: 'Fèmen Store-only — chak paj ak API retounen egzakteman jan yo te ye.',
  },
];

export default function StoreManagePage() {
  const user = useAuthStore((s) => s.user);
  const staff = !!(user?.is_staff || user?.is_superuser);
  // Subscribed (not just read once) so closing Studio from the access panel
  // removes the products door on the spot instead of on the next reload.
  const [mode, setMode] = useState(() => platformModeState());
  useEffect(() => subscribeToPlatformMode(setMode), []);
  const storeOnly = mode.mode === 'store_only';
  // With Studio closed there is no products screen to open: the card would
  // link to /studio/products, which the router now sends back to /store.
  const cards = storeOnly && mode.allowStudio === false
    ? CARDS.filter((card) => card.key !== 'products')
    : CARDS;
  let ht = false;
  try {
    ht = window.localStorage.getItem('atelnyo_lang') === 'ht';
  } catch { /* storage blocked — English is the fallback */ }

  if (!staff) {
    return <Navigate to="/store" replace />;
  }

  return (
    <section className="store-manage" style={{ maxWidth: '860px', margin: '0 auto', padding: '28px 18px 56px' }}>
      <header style={{ marginBottom: '22px' }}>
        <h1 style={{ fontSize: '26px', margin: '0 0 8px' }}>{ht ? 'Jere boutik la' : 'Manage the Store'}</h1>
        <p style={{ margin: 0, opacity: 0.75, lineHeight: 1.6 }}>
          {storeOnly
            ? (ht
              ? 'Platfòm lan ap mache kòm yon boutik kounye a. Se sèlman pwodwi yo ak switch aksè a ki louvri — rès la fèmen epi li retounen lè w rallume l.'
              : 'The platform is running as a Store-only shop. Only the products and the access switch are open — everything else is closed, and comes back when you reopen it.')
            : (ht
              ? 'Platfòm lan ouvè. Espas sa a se yon aksè kout nan pwodwi yo ak nan switch aksè a.'
              : 'The platform is open. This space is a shortcut to the products and the access switch.')}
        </p>
      </header>

      <div style={{ display: 'grid', gap: '14px', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        {cards.map((card) => (
          <Link
            key={card.key}
            to={card.to}
            style={{
              display: 'block',
              padding: '20px 18px',
              borderRadius: '14px',
              border: '1px solid rgba(128,128,128,0.25)',
              background: 'var(--card, rgba(127,127,127,0.06))',
              color: 'inherit',
              textDecoration: 'none',
            }}
          >
            <div style={{ fontSize: '22px', marginBottom: '10px' }} aria-hidden="true">
              <i className={`fas ${card.icon}`} />
            </div>
            <div style={{ fontWeight: 700, fontSize: '17px', marginBottom: '6px' }}>
              {ht ? card.titleHt : card.title}
            </div>
            <div style={{ fontSize: '14px', lineHeight: 1.55, opacity: 0.8 }}>
              {ht ? card.bodyHt : card.body}
            </div>
          </Link>
        ))}
      </div>

      <p style={{ marginTop: '24px', fontSize: '14px' }}>
        <Link to="/store" style={{ color: 'inherit', opacity: 0.85 }}>
          {ht ? '← Retounen nan boutik la' : '← Back to the Store'}
        </Link>
      </p>
    </section>
  );
}
