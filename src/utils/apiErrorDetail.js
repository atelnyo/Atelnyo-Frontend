/**
 * ``apiErrorDetail`` — the first human-readable message out of a DRF error.
 *
 * DRF answers a rejected write in two shapes:
 *
 *   * ``{"detail": "You need a verified identity to sell products."}`` for
 *     API/permission errors;
 *   * ``{"price": ["Ensure this value is greater than 0."]}`` for field
 *     validation, which is what a product save usually is.
 *
 * The editor read only ``detail``, so every field rejection surfaced as
 * "Request failed with status code 400" — the seller saw that nothing was
 * saved but had no way to tell which field blocked it.
 */
export function firstApiError(err, fallback = '') {
  const data = err?.response?.data;
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  if (!data || typeof data !== 'object') {
    return fallback;
  }
  if (typeof data.detail === 'string' && data.detail.trim()) {
    return data.detail.trim();
  }
  if (Array.isArray(data.non_field_errors) && typeof data.non_field_errors[0] === 'string') {
    return data.non_field_errors[0].trim();
  }
  for (const value of Object.values(data)) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
    if (Array.isArray(value)) {
      const first = value.find((entry) => typeof entry === 'string' && entry.trim());
      if (first) {
        return first.trim();
      }
    }
  }
  return fallback;
}

/**
 * ``{field: message}`` for a DRF field-validation failure.
 *
 * Keys are the SERVER's field names (``title``, ``price``, ``category``…).
 * ``detail`` and ``non_field_errors`` are not fields — they belong in a toast,
 * which is what ``firstApiError`` is for.
 */
export function apiFieldErrors(err) {
  const data = err?.response?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {};
  }
  const out = {};
  for (const [field, value] of Object.entries(data)) {
    if (field === 'detail' || field === 'non_field_errors') {
      continue;
    }
    const message = Array.isArray(value)
      ? value.find((entry) => typeof entry === 'string' && entry.trim())
      : value;
    if (typeof message === 'string' && message.trim()) {
      out[field] = message.trim();
    }
  }
  return out;
}

export default firstApiError;
