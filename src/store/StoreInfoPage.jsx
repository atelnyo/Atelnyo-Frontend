import React from 'react';
import { Link } from 'react-router-dom';
import SEOHead from '../components/shared/SEOHead';

const SUPPORT_EMAIL = 'support@atelnyo.site';

function InfoLinks() {
  return (
    <nav className="store-info__links" aria-label="Store information">
      <Link to="/store/about">About the Store</Link>
      <Link to="/store/faq">FAQ</Link>
      <Link to="/store/shipping-returns">Shipping &amp; returns</Link>
      <Link to="/contact">Contact support</Link>
      <Link to="/legal/terms-of-service">Terms</Link>
      <Link to="/legal/privacy-policy">Privacy</Link>
    </nav>
  );
}

function AboutStore() {
  return (
    <section className="store-info" aria-labelledby="store-about-title">
      <SEOHead
        title="About Atelnyo Store — Products & Services from Independent Creators"
        description="Atelnyo Store helps independent creators sell physical and digital products, services, and subscriptions, with Atelnyo providing the storefront, checkout, order tracking, and support."
        url="/store/about"
      />
      <h1 id="store-about-title" className="store-title">About Atelnyo Store</h1>
      <p className="store-info__lead">
        Atelnyo Store is the shop of Atelnyo. Independent creators design the
        products; Atelnyo runs the storefront, checkout and order tracking.
        For made-to-order items, the seller's production partner prints and
        ships the product; sellers fulfill other physical orders. Digital
        products unlock as soon as your payment is confirmed.
      </p>

      <div className="store-info__grid">
        <article className="store-info__card">
          <h2>What you can buy</h2>
          <p>
            Physical and digital products, services and subscriptions from
            creators. Some physical products are made to order. Every live
            listing shows its price, options and availability before you add
            it to the cart.
          </p>
        </article>
        <article className="store-info__card">
          <h2>How ordering works</h2>
          <p>
            Add a product to the cart, enter your delivery details when the
            item is physical, and pay with PayPal. You receive an order number
            and can follow the order from your account or from the link in
            your email.
          </p>
        </article>
        <article className="store-info__card">
          <h2>Who makes the items</h2>
          <p>
            Made-to-order items are printed and shipped by the seller's
            production partner. Sellers fulfill other physical orders. Digital
            files are delivered through a secure download link after payment.
          </p>
        </article>
        <article className="store-info__card">
          <h2>Help when you need it</h2>
          <p>
            Message the seller from your order page, or write to{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Include your
            order number so we can find it quickly.
          </p>
        </article>
      </div>

      <h2>Why shoppers trust the Store</h2>
      <ul className="store-info__steps">
        <li><strong>Secure payment:</strong> checkout runs through PayPal. Atelnyo never stores your full card number.</li>
        <li><strong>Clear order status:</strong> unpaid, paid, shipped and cancelled states are shown on your order page.</li>
        <li><strong>Cancel unpaid orders:</strong> if you have not paid yet, you can cancel the order and release the reserved stock.</li>
        <li><strong>Reviews from buyers:</strong> only a buyer with a paid order for the product can leave a review.</li>
        <li><strong>Direct contact:</strong> every order page lets you message the seller and reach Atelnyo support.</li>
      </ul>

      <div className="store-info__actions">
        <Link to="/store" className="store-btn">Browse the Store</Link>
        <Link to="/store/faq" className="store-btn store-btn--ghost">Read the FAQ</Link>
      </div>
      <InfoLinks />
    </section>
  );
}

const FAQ_ITEMS = [
  {
    q: 'What is Atelnyo Store?',
    a: "Atelnyo Store is the online shop of Atelnyo. Independent creators sell physical and digital products, services, and subscriptions. Atelnyo provides the storefront, cart, checkout, order tracking, and support. Made-to-order items are printed and shipped by each seller's production partner; sellers fulfill other physical orders.",
  },
  {
    q: 'How do I pay?',
    a: 'Checkout uses PayPal. You can pay with a PayPal balance or a card through PayPal. Atelnyo does not receive or store your full card number.',
  },
  {
    q: 'When will my physical order arrive?',
    a: 'Physical products are made after you order. Delivery time depends on the destination, the carrier and the print partner. Once the parcel ships, tracking details appear on your order page.',
  },
  {
    q: 'How do I track my order?',
    a: 'Open your account and select the order, or use the order link from your confirmation email. The order page shows the current status, items, delivery address and tracking when available.',
  },
  {
    q: 'Can I cancel an order?',
    a: 'Yes, while the order is still unpaid. Open the order from your account or cart and choose cancel; the reserved items return to stock. If the order is already paid, contact the seller or support before it is produced or shipped.',
  },
  {
    q: 'How do digital products work?',
    a: 'After payment is confirmed, a download button appears on your order page and in your account. The link is signed and expires for security, so download the file when you need it and keep a copy.',
  },
  {
    q: 'How do I contact the seller or support?',
    a: `Use the contact option on your order page to message the seller. For anything else, email ${SUPPORT_EMAIL} with your order number and a short description of the issue.`,
  },
  {
    q: 'Are the reviews real?',
    a: 'Reviews come from signed-in buyers who have a paid order for that product. A buyer can leave one review per product.',
  },
];

function FaqStore() {
  return (
    <section className="store-info" aria-labelledby="store-faq-title">
      <SEOHead
        title="Atelnyo Store FAQ — Orders, Payment, Shipping & Support"
        description="Answers about Atelnyo Store orders, PayPal payment, shipping, tracking, cancellations, digital downloads, reviews and support."
        url="/store/faq"
      />
      <h1 id="store-faq-title" className="store-title">Frequently asked questions</h1>
      <p className="store-info__lead">
        Short answers about buying on Atelnyo Store. If your question is not
        here, contact support and include your order number.
      </p>
      <div className="store-faq">
        {FAQ_ITEMS.map((item) => (
          <details key={item.q}>
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
      <div className="store-info__actions">
        <Link to="/store" className="store-btn">Browse the Store</Link>
        <Link to="/contact" className="store-btn store-btn--ghost">Contact support</Link>
      </div>
      <InfoLinks />
    </section>
  );
}

function ShippingStore() {
  return (
    <section className="store-info" aria-labelledby="store-shipping-title">
      <SEOHead
        title="Shipping & Returns — Atelnyo Store"
        description="How Atelnyo Store handles shipping for physical products, digital delivery, cancellations and order problems."
        url="/store/shipping-returns"
      />
      <h1 id="store-shipping-title" className="store-title">Shipping &amp; returns</h1>
      <p className="store-info__lead">
        Clear rules for physical and digital orders. The shipping cost and
        delivery options are always shown at checkout before you pay.
      </p>

      <div className="store-info__grid">
        <article className="store-info__card">
          <h2>Physical products</h2>
          <p>
            Print-on-demand items are produced after your order is paid. The
            shipping cost is calculated at checkout from the destination and
            the items in the cart. When the parcel ships, tracking appears on
            your order page.
          </p>
        </article>
        <article className="store-info__card">
          <h2>Digital products</h2>
          <p>
            Digital items have no shipping. Once payment is confirmed, a secure
            download link appears on your order page and in your account. The
            link expires after a period for security.
          </p>
        </article>
        <article className="store-info__card">
          <h2>Cancellations</h2>
          <p>
            Unpaid orders can be cancelled from your cart or order page; the
            reserved stock is released immediately. Paid orders can be
            cancelled only before production or shipping starts — contact the
            seller or support as soon as possible.
          </p>
        </article>
        <article className="store-info__card">
          <h2>Problems with an order</h2>
          <p>
            If an item arrives damaged, the wrong item arrives, or a file is
            missing, email{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with your
            order number and a photo or description. We review the order and
            help with a replacement or refund where it is eligible.
          </p>
        </article>
      </div>

      <h2>What to do first</h2>
      <ol className="store-info__steps">
        <li>Open the order from your account or the link in your email.</li>
        <li>Check the status, delivery address and tracking details.</li>
        <li>Message the seller from the order page, or email support with the order number.</li>
      </ol>

      <div className="store-info__actions">
        <Link to="/store/faq" className="store-btn">Read the FAQ</Link>
        <Link to="/contact" className="store-btn store-btn--ghost">Contact support</Link>
      </div>
      <InfoLinks />
    </section>
  );
}

export default function StoreInfoPage({ page = 'about' }) {
  if (page === 'faq') return <FaqStore />;
  if (page === 'shipping') return <ShippingStore />;
  return <AboutStore />;
}
