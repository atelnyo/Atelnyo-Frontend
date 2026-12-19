/**
 * src/components/StoreOnlyNotice.jsx
 *
 * The landing page while the platform runs as a Store-only shop
 * (Admin panel → Platform access → Store only).
 *
 * The backend closes every non-Store API in this mode, so the root URL
 * cannot render Explore: it renders this notice instead — what Atelnyo is
 * doing, when the rest of the platform comes back, and one obvious door
 * into the Store. Every other route redirects straight to /store.
 *
 * The reopening status comes from PlatformConfig ``reopen_target`` so the
 * owner can change it from the panel without a redeploy. When it is empty,
 * the notice uses the localised "coming soon" label instead of inventing a date.
 */
import React from 'react';
import { Link } from 'react-router-dom';

const COPY = {
  ht: {
    title: 'Atelnyo ap mache kounye a kòm yon boutik',
    body: "N ap konsantre sou Store a pou kounye a: w ka achte, swiv kòmand ou epi jere pwodwi w. Rès platfòm lan (kou, kominote, mizik, travay…) ap retounen byento.",
    reopen: 'Reouvèti',
    comingSoon: 'Ap vini byento',
    cta: 'Antre nan Store a',
    guides: 'Gid Store',
    buyerGuide: 'Achte nan Store la',
    sellerGuide: 'Vann nan Store la',
    studio: 'Kreyatè: jere pwodwi w nan Studio',
    foot: 'Anyen pa efase — tout paj yo retounen menm jan lè platfòm lan ouvri ankò.',
  },
  en: {
    title: 'Atelnyo is running as a Store right now',
    body: 'We are focused on the Store: you can shop, track your order and manage your products. The rest of the platform (courses, communities, music, jobs…) is coming back soon.',
    reopen: 'Reopening',
    comingSoon: 'Coming soon',
    cta: 'Enter the Store',
    guides: 'Store guides',
    buyerGuide: 'Shop on Atelnyo Store',
    sellerGuide: 'Sell on Atelnyo Store',
    studio: 'Creators: manage your products in Studio',
    foot: 'Nothing is deleted — every page comes back exactly as it was when the platform reopens.',
  },
  fr: {
    title: 'Atelnyo fonctionne actuellement comme une boutique',
    body: 'Nous nous concentrons sur la Boutique : vous pouvez acheter, suivre votre commande et gérer vos produits. Le reste de la plateforme (cours, communautés, musique, emplois…) revient bientôt.',
    reopen: 'Réouverture',
    comingSoon: 'Bientôt',
    cta: 'Entrer dans la Boutique',
    guides: 'Guides de la Boutique',
    buyerGuide: 'Acheter sur Atelnyo Store',
    sellerGuide: 'Vendre sur Atelnyo Store',
    studio: 'Créateurs : gérez vos produits dans le Studio',
    foot: 'Rien n’est supprimé — chaque page revient telle quelle à la réouverture.',
  },
  es: {
    title: 'Atelnyo funciona ahora como una tienda',
    body: 'Estamos centrados en la Tienda: puedes comprar, seguir tu pedido y gestionar tus productos. El resto de la plataforma (cursos, comunidades, música, empleos…) vuelve pronto.',
    reopen: 'Reapertura',
    comingSoon: 'Próximamente',
    cta: 'Entrar en la Tienda',
    guides: 'Guías de la Tienda',
    buyerGuide: 'Comprar en Atelnyo Store',
    sellerGuide: 'Vender en Atelnyo Store',
    studio: 'Creadores: gestionen sus productos en el Estudio',
    foot: 'No se elimina nada: cada página vuelve tal cual cuando la plataforma reabra.',
  },
};

export default function StoreOnlyNotice({ lang = 'en', reopenTarget = '', showStudioLink = false }) {
  const copy = COPY[lang] || COPY.en;
  const guides = {
    ht: [
      ['https://global.atelnyo.site/ht/articles/achte-nan-boutik-atelnyo/', copy.buyerGuide],
      ['https://global.atelnyo.site/ht/articles/vann-nan-boutik-atelnyo/', copy.sellerGuide],
      ['https://global.atelnyo.site/ht/articles/atelnyo-ap-fonksyone-an-mod-boutik/', 'Estati platfòm nan'],
    ],
    en: [
      ['https://global.atelnyo.site/en/articles/shopping-at-atelnyo-store/', copy.buyerGuide],
      ['https://global.atelnyo.site/en/articles/selling-on-atelnyo-store/', copy.sellerGuide],
      ['https://global.atelnyo.site/en/articles/atelnyo-store-only-platform/', 'Platform status'],
    ],
    fr: [
      ['https://global.atelnyo.site/fr/articles/acheter-sur-la-boutique-atelnyo/', copy.buyerGuide],
      ['https://global.atelnyo.site/fr/articles/vendre-sur-la-boutique-atelnyo/', copy.sellerGuide],
      ['https://global.atelnyo.site/fr/articles/atelnyo-fonctionne-en-mode-boutique/', 'État de la plateforme'],
    ],
    es: [
      ['https://global.atelnyo.site/es/articles/comprar-en-atelnyo-store/', copy.buyerGuide],
      ['https://global.atelnyo.site/es/articles/vender-en-atelnyo-store/', copy.sellerGuide],
      ['https://global.atelnyo.site/es/articles/atelnyo-funciona-en-modo-solo-tienda/', 'Estado de la plataforma'],
    ],
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 20px',
        background: 'var(--bg, #0f1115)',
        color: 'var(--text, #f5f6fa)',
      }}
    >
      <main
        style={{
          maxWidth: '560px',
          width: '100%',
          textAlign: 'center',
          background: 'var(--card, #171a21)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '18px',
          padding: '36px 28px',
        }}
      >
        <div aria-hidden="true" style={{ fontSize: '40px', marginBottom: '14px' }}>
          <i className="fas fa-store" />
        </div>
        <h1 style={{ fontSize: '24px', lineHeight: 1.25, margin: '0 0 12px' }}>{copy.title}</h1>
        <p style={{ fontSize: '15px', lineHeight: 1.6, opacity: 0.85, margin: '0 0 20px' }}>{copy.body}</p>

        <p style={{ fontSize: '14px', margin: '0 0 22px', opacity: 0.9 }}>
          <strong>{copy.reopen}:</strong> {reopenTarget || copy.comingSoon}
        </p>

        <Link
          to="/store"
          style={{
            display: 'inline-block',
            padding: '13px 26px',
            borderRadius: '10px',
            background: '#2f6fed',
            color: '#fff',
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          {copy.cta}
        </Link>

        <nav aria-label={copy.guides} style={{ margin: '18px 0 0', fontSize: '14px' }}>
          <strong>{copy.guides}</strong>
          <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: '6px' }}>
            {(guides[lang] || guides.en).map(([href, label]) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', opacity: 0.9 }}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {showStudioLink && (
          <p style={{ margin: '18px 0 0', fontSize: '14px' }}>
            <Link to="/studio" style={{ color: 'inherit', opacity: 0.85 }}>{copy.studio}</Link>
          </p>
        )}

        <p style={{ fontSize: '12px', lineHeight: 1.5, opacity: 0.6, margin: '22px 0 0' }}>{copy.foot}</p>
      </main>
    </div>
  );
}
