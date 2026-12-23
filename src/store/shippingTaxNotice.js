const COUNTRY_NOTICES = {
  US: {
    title: 'United States',
    text: 'No customs charge is expected for delivery within the United States. Applicable state or local sales tax is not included in the shipping quote.',
  },
  CA: {
    title: 'Canada',
    text: 'Canada Border Services Agency may assess GST/HST and applicable customs duties on delivery. Carrier or brokerage fees may apply and are not included.',
    source: 'https://www.cbsa-asfc.gc.ca/import/postal-postale/duty-droits-eng.html',
  },
  AU: {
    title: 'Australia',
    text: 'Australian customs may assess GST, import duty, and clearance or carrier fees. A low-value parcel may have GST collected before delivery.',
    source: 'https://www.abf.gov.au/importing-exporting-and-manufacturing/importing/gst',
  },
  MX: {
    title: 'Mexico - international delivery',
    text: 'Mexican customs may assess VAT (IVA), import duty, customs processing charges, and carrier or broker fees. The amount depends on the item and shipment value.',
    source: 'https://www.sat.gob.mx/aduanas',
  },
  HT: {
    title: 'Haiti - international delivery',
    text: 'Haitian customs may assess import duties and local taxes. Carrier, processing, or forwarding fees may also apply and are not included.',
    source: 'https://douane.gouv.ht/',
  },
  DO: {
    title: 'Dominican Republic - international delivery',
    text: 'Dominican customs may assess import tax, ITBIS, customs processing, and carrier or broker fees. The amount depends on the item category and declared value.',
    source: 'https://aduanas.gob.do/',
  },
  GB: {
    title: 'United Kingdom - international delivery',
    text: 'UK customs may assess import VAT and customs duty, plus courier handling fees. These charges are not included.',
    source: 'https://www.gov.uk/goods-sent-from-abroad',
  },
  NO: {
    title: 'Norway - international delivery',
    text: 'Norwegian customs may assess VAT and import duty, plus carrier handling fees. Norway is outside the EU VAT system, so local import rules apply.',
    source: 'https://www.toll.no/en/',
  },
  GB: {
    title: 'United Kingdom',
    text: 'HMRC may assess import VAT, customs duty, and carrier handling fees on this international delivery. These charges are not included.',
    source: 'https://www.gov.uk/goods-sent-from-abroad',
  },
  FR: {
    title: 'France',
    text: 'French customs may assess EU import VAT and customs duty, plus carrier handling fees. Rates depend on the item and declared value.',
    source: 'https://europa.eu/youreurope/citizens/shopping/shopping-abroad/index_en.htm',
  },
  DE: {
    title: 'Germany',
    text: 'German customs may assess EU import VAT and customs duty, plus carrier handling fees. Rates depend on the item and declared value.',
    source: 'https://europa.eu/youreurope/citizens/shopping/shopping-abroad/index_en.htm',
  },
  BR: {
    title: 'Brazil',
    text: 'Brazilian customs may assess import tax, ICMS, customs processing, and carrier or broker fees. These charges are not included.',
  },
  HT: {
    title: 'Haiti',
    text: 'Haitian customs may assess import duties and local taxes, with additional carrier or forwarding fees. Confirm the final charges with the carrier before delivery.',
  },
  DO: {
    title: 'Dominican Republic',
    text: 'Dominican customs may assess import tax, local taxes, and carrier or brokerage fees. The final amount depends on the item category and shipment value.',
  },
};

const EU_CODES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

export function getShippingTaxNotice(countryCode, countryName = '') {
  const code = String(countryCode || '').trim().toUpperCase();
  if (!code) return null;
  if (code === 'US') return COUNTRY_NOTICES.US;
  const known = COUNTRY_NOTICES[code];
  if (known) return known;
  if (EU_CODES.has(code)) {
    const name = String(countryName || '').trim() || code;
    return {
      title: `${name} - EU international delivery`,
      text: `${name} may assess EU import VAT and customs duty, plus courier handling fees. An IOSS or other VAT arrangement may be required for the seller, depending on the sale.`,
      source: 'https://europa.eu/youreurope/business/taxation/vat/vat-digital-services-eu-consumers/one-stop-scheme/index_en.htm',
    };
  }
  const name = String(countryName || '').trim() || code;
  return {
    title: `${name} - international delivery`,
    text: `${name} customs may assess import duties, local VAT/GST or sales tax, and carrier or broker fees. These charges are not included in the shipping quote.`,
  };
}
