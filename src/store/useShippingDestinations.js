import { useEffect, useState } from 'react';
import { storeService } from './storeService';
import { REGIONS_BY_COUNTRY } from './regions';

/**
 * Destinations supported by all Printify items currently in the cart.
 *
 * The backend intersects the selected variants' Printify shipping profiles.
 * If the request fails, the local US/CA/AU catalog keeps the legacy checkout
 * path available; the live quote remains the final eligibility check.
 */
const COUNTRY_NAMES = {
  US: 'United States',
  CA: 'Canada',
  AU: 'Australia',
};

const FALLBACK = Object.entries(REGIONS_BY_COUNTRY).map(([code, regions]) => ({
  code,
  name: COUNTRY_NAMES[code] || code,
  regions: regions.map(([regionCode, name]) => ({ code: regionCode, name })),
}));

export function useShippingDestinations(cartItems = []) {
  const requestItems = cartItems.map((item) => ({
    product_id: item.productId,
    variant_id: item.variantId,
  }));
  const requestKey = JSON.stringify(requestItems);
  const [result, setResult] = useState({ requestKey: '', destinations: FALLBACK, profilesComplete: false });

  useEffect(() => {
    let cancelled = false;
    if (!requestItems.length) {
      return undefined;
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
