import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Four short, truthful trust signals shown on the Store home and product page.
 * Each one links to the page that explains it, so a shopper can check the
 * claim instead of trusting a badge.
 */
export default function StoreTrustStrip({ compact = false }) {
  return (
    <ul
      className={`store-trust${compact ? ' store-trust--compact' : ''}`}
      aria-label="Why shop with confidence"
    >
      <li>
        <Link to="/store/about">
          <strong>Secure checkout</strong>
          <span>Pay with PayPal</span>
        </Link>
      </li>
      <li>
        <Link to="/store/shipping-returns">
          <strong>Tracked delivery</strong>
          <span>Follow every order</span>
        </Link>
      </li>
      <li>
        <Link to="/store/faq">
          <strong>Real buyer reviews</strong>
          <span>Only paid buyers review</span>
        </Link>
      </li>
      <li>
        <Link to="/contact">
          <strong>Human support</strong>
          <span>Seller + Atelnyo help</span>
        </Link>
      </li>
    </ul>
  );
}
