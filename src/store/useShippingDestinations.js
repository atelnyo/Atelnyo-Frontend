import { useEffect, useState } from 'react';
import { storeService } from './storeService';
import { REGIONS_BY_COUNTRY } from './regions';

/**
 * Destinations supported by all Printify items currently in the cart.
 *
 * The backend intersects the selected variants' Printify shipping profiles.
 * If the request fails, the local primary-market catalog keeps a fallback checkout
 * path available; the live quote remains the final eligibility check.
 */
const COUNTRY_NAMES = {
  HT: 'Haiti',
  DO: 'Dominican Republic',
  US: 'United States',
  CA: 'Canada',
  AU: 'Australia',
};

const FALLBACK = [
  ...Object.entries(REGIONS_BY_COUNTRY).map(([code, regions]) => ({
    code,
    name: COUNTRY_NAMES[code] || code,
    regions: regions.map(([regionCode, name]) => ({ code: regionCode, name })),
  })),
  { code: 'HT', name: 'Haiti', regions: [] },
  { code: 'DO', name: 'Dominican Republic', regions: [] },
];

export function useShippingDestinations(cartItems = []) {
  if (!Array.isArray(cartItems)) {
    cartItems = [];
  }
  const requestItems = cartItems.map((item) => ({
    product_id: item.productId,
    variant_id: item.variantId,
  }));
  const requestKey = requestItems.length ? JSON.stringify(requestItems) : 'default';
  const [result, setResult] = useState({ requestKey: '', destinations: FALLBACK, profilesComplete: false });

  useEffect(() => {
    let cancelled = false;
    if (!requestItems.length) {
      Promise.resolve()
        .then(() => storeService.defaultShippingDestinations())
        .then(({ data }) => {
          const countries = Array.isArray(data?.countries) ? data.countries : [];
          if (!cancelled) {
            setResult({
              requestKey: 'default',
              destinations: countries,
              profilesComplete: true,
            });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResult({
              requestKey: 'default',
              destinations: [],
              profilesComplete: false,
            });
          }
        });
      return () => {
        cancelled = true;
      };
    }
    Promise.resolve()
      .then(() => storeService.shippingDestinations(requestItems))
      .then(({ data }) => {
        const countries = Array.isArray(data?.countries) ? data.countries : [];
        if (!cancelled) {
          setResult({
            requestKey,
            destinations: countries,
            profilesComplete: data?.profiles_complete === true,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResult({
            requestKey,
            destinations: FALLBACK,
            profilesComplete: false,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  // requestKey keeps the effect stable when the cart array is recreated.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const currentResult = result.requestKey === requestKey;
  return {
    destinations: currentResult ? result.destinations : FALLBACK,
    profilesComplete: currentResult && result.profilesComplete,
    loading: requestItems.length > 0 && !currentResult,
  };
}

export default useShippingDestinations;
