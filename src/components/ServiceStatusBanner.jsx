/**
 * src/components/ServiceStatusBanner.jsx
 *
 * Global, non-blocking banner for "the API is gone" and read-only
 * maintenance windows.
 *
 * Before this, a total backend outage left every page showing its own
 * empty state or a spinner that waited out the 45 s timeout — the app
 * never told the user anything, and nothing listened to the
 * `atelnyo:server:maintenance` event the axios interceptor already
 * dispatched.
 *
 * The banner is driven by src/services/serviceHealth.js: the axios
 * interceptor records read failures there, the breaker opens after a
 * burst of 5xx/network errors, and this component renders the message
 * plus a "try again" action. First successful request closes it again.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { t2 } from '../utils/i18n';
import {
  SERVICE_HEALTH_EVENT,
  snapshot,
  reset,
} from '../services/serviceHealth';

const COPY = {
  downTitle: {
    ht: 'Sèvis la pa reponn kounye a',
    en: 'The service is not responding right now',
    fr: 'Le service ne répond pas pour le moment',
    es: 'El servicio no responde en este momento',
  },
  downBody: {
    ht: 'N ap eseye rekòmanse. Kèk paj ka vid pandan sa — pa gen done ki pèdi.',
    en: 'We are retrying automatically. Some pages may look empty meanwhile — nothing is lost.',
    fr: 'Nous réessayons automatiquement. Certaines pages peuvent sembler vides — rien n’est perdu.',
    es: 'Estamos reintentando automáticamente. Algunas páginas pueden verse vacías — no se pierde nada.',
  },
  retry: {
    ht: 'Eseye ankò',
    en: 'Try again',
    fr: 'Réessayer',
    es: 'Reintentar',
  },
  maintenance: {
    ht: 'Sèvis la an mantnans: ou ka gade, men ou pa ka anrejistre pou kounye a.',
    en: 'The service is in maintenance: you can browse, but saving is paused for now.',
    fr: 'Le service est en maintenance : vous pouvez consulter, mais l’enregistrement est suspendu.',
    es: 'El servicio está en mantenimiento: puedes navegar, pero no guardar por ahora.',
  },
  dismiss: {
    ht: 'Fèmen',
    en: 'Dismiss',
    fr: 'Fermer',
    es: 'Cerrar',
  },
};

export default function ServiceStatusBanner({ lang = 'en', onRetry }) {
  const [down, setDown] = useState(() => snapshot().down);
  const [maintenance, setMaintenance] = useState(() => snapshot().maintenance);

  useEffect(() => {
    const onHealth = (event) => {
      setDown(!!event?.detail?.down);
      if (!event?.detail?.down && !event?.detail?.maintenance) setMaintenance(null);
      if (event?.detail?.maintenance !== undefined) setMaintenance(event.detail.maintenance);
    };
    const onMaintenance = (event) => setMaintenance(event?.detail || { scope: 'read_only' });

    window.addEventListener(SERVICE_HEALTH_EVENT, onHealth);
    window.addEventListener('atelnyo:server:maintenance', onMaintenance);
    // State may have changed between the initial render and the effect.
    const current = snapshot();
    setDown(current.down);
    setMaintenance(current.maintenance);

    return () => {
      window.removeEventListener(SERVICE_HEALTH_EVENT, onHealth);
      window.removeEventListener('atelnyo:server:maintenance', onMaintenance);
    };
  }, []);

  const handleRetry = useCallback(() => {
    reset();
    if (onRetry) {
      onRetry();
      return;
    }
    if (typeof window !== 'undefined') window.location.reload();
  }, [onRetry]);

  if (!down && !maintenance) return null;

  const isDown = down;
  const background = isDown ? '#451a1a' : '#3b2f10';
  const border = isDown ? '#b91c1c' : '#b45309';

  return (
    <div
      role="status"
      aria-live="polite"
      className="service-status-banner"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
        padding: '10px 16px',
        background,
        borderBottom: `1px solid ${border}`,
        color: '#fff',
        fontSize: '0.85rem',
        lineHeight: 1.35,
      }}
    >
      <i
        className={isDown ? 'fas fa-triangle-exclamation' : 'fas fa-screwdriver-wrench'}
        aria-hidden="true"
        style={{ color: isDown ? '#fca5a5' : '#fcd34d' }}
      />
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        {isDown ? (
          <>
            <strong style={{ display: 'block' }}>{t2(lang, COPY.downTitle)}</strong>
            <span style={{ opacity: 0.85 }}>{t2(lang, COPY.downBody)}</span>
          </>
        ) : (
          <span>{t2(lang, COPY.maintenance)}</span>
        )}
      </div>
      {isDown && (
        <button
          type="button"
          onClick={handleRetry}
          style={{
            background: '#fff',
            color: '#451a1a',
            border: 'none',
            borderRadius: 6,
            padding: '6px 12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {t2(lang, COPY.retry)}
        </button>
      )}
      {!isDown && (
        <button
          type="button"
          onClick={() => setMaintenance(null)}
          aria-label={t2(lang, COPY.dismiss)}
          style={{
            background: 'transparent',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.35)',
            borderRadius: 6,
            padding: '4px 10px',
            cursor: 'pointer',
          }}
        >
          {t2(lang, COPY.dismiss)}
        </button>
      )}
    </div>
  );
}
