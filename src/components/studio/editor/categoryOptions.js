/**
 * Category options for the product editor.
 *
 * The backend accepts a free-text label and AUTO-CREATES an unknown one, so
 * a typo in a text field silently grew the vocabulary ("R", "Template" next
 * to "Templates"). The editor therefore offers the existing categories by id
 * and only ever sends an id back.
 */

/** Select options for the real category list (plus the product's own one). */
export function buildCategoryOptions(categories, current = {}) {
  const seen = new Set();
  const options = [];
  (Array.isArray(categories) ? categories : []).forEach((category) => {
    if (!category || category.id == null) return;
    const value = String(category.id);
    if (seen.has(value)) return;
    seen.add(value);
    options.push({
      value,
      label: category.name || category.slug || `Category #${category.id}`,
    });
  });
  // A product can point at a category that is no longer listed (deactivated,
  // or filtered out). Keep it selectable so saving never drops it silently.
  const currentId = current.id === '' || current.id == null ? '' : String(current.id);
  if (currentId && !seen.has(currentId)) {
    options.push({
      value: currentId,
      label: `${current.name || `Category #${currentId}`} (archived)`,
    });
  }
  return options;
}

/** Wire value for the ``category`` field: a real id, or nothing at all. */
export function categoryPayloadValue(categoryId) {
  const id = Number(categoryId);
  return Number.isFinite(id) && id > 0 ? id : undefined;
}

