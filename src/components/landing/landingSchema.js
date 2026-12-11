// Sellio's structured data (schema.org JSON-LD) on its start page: who Sellio is (the
// Organization every other page refers to by its @id), the website, the app with its plans, and
// the page's questions. LandingPage renders it into the page itself (StructuredData), so it is in
// the prerendered HTML that crawlers read without running scripts (src/entry-server.jsx) and is
// there once, never twice, once the app has taken over. public/_worker.js names the same
// Organization and WebSite (@id) on the storefront, item and Explore pages: keep them in step.
// Only what the page itself says goes in (Google's rule for structured data).
import { FAQ_ITEMS, PLANS } from './landingData';
import { SETUP_OFFER, sellioWhatsAppUrl } from '@/lib/plans';

export const SITE_URL = 'https://sellio.sg/';
// The search and share description (kept under Google's ~155 characters).
export const LANDING_DESCRIPTION = 'Sellio is a POS, online ordering and marketplace app: shops run their counter, kitchen and storefront, and buyers find new and pre-loved items.';
// What Sellio is, in full: the "What is Sellio?" answer on the page, so structured data says it too.
export const SELLIO_SUMMARY = 'Sellio is a POS, online ordering and marketplace app in Singapore, Malaysia and Indonesia. Businesses run their counter, kitchen and storefront on it, and anyone can buy new or pre-loved items from shops and home sellers on Sellio Explore.';

const ORG_ID = `${SITE_URL}#organization`;
const WEBSITE_ID = `${SITE_URL}#website`;
// Sellio's Android app on Google Play (the listing kept from Base44's build).
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.base6985959ce9aaceadb8b7cc41.app';
// Sellio's own profiles elsewhere, which tell search engines and AI assistants which Sellio this is
// (public/_worker.js lists the same). The footer links them under "Follow Sellio".
export const SOCIAL_LINKS = [
  { name: 'Facebook', url: 'https://www.facebook.com/sellio.sg' },
  { name: 'Instagram', url: 'https://www.instagram.com/sellio.sg/' },
  { name: 'TikTok', url: 'https://www.tiktok.com/@sellio.sg' },
];
export const SOCIAL_PROFILES = SOCIAL_LINKS.map((link) => link.url);
// Other names, in order of preference, for Google to show as the site's name when it won't use
// "Sellio" alone (it usually won't give two sites the same name, and other products are called
// Sellio). public/_worker.js lists the same.
export const ALTERNATE_NAMES = ['Sellio SG', 'sellio.sg'];
const APPTELIER = { '@type': 'Organization', name: 'Apptelier', url: 'https://apptelier.sg/' };

export function landingSchemas() {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': ORG_ID,
      name: 'Sellio',
      alternateName: ALTERNATE_NAMES,
      legalName: 'SELLIO PTE. LTD.',
      identifier: { '@type': 'PropertyValue', propertyID: 'UEN', value: '202201201M' },
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: `${SITE_URL}icons/sellio-pwa-512.png`, width: 512, height: 512 },
      image: `${SITE_URL}og/sellio-share.jpg`,
      description: SELLIO_SUMMARY,
      slogan: 'Your business, beautifully online.',
      email: 'sellio@apptelier.sg',
      address: { '@type': 'PostalAddress', addressCountry: 'SG' },
      areaServed: ['Singapore', 'Malaysia', 'Indonesia'].map((name) => ({ '@type': 'Country', name })),
      contactPoint: [
        { '@type': 'ContactPoint', contactType: 'customer support', email: 'sellio@apptelier.sg' },
        { '@type': 'ContactPoint', contactType: 'sales', telephone: '+65-8962-7927', url: sellioWhatsAppUrl() },
      ],
      parentOrganization: APPTELIER,
      sameAs: [PLAY_STORE_URL, ...SOCIAL_PROFILES],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': WEBSITE_ID,
      name: 'Sellio',
      alternateName: ALTERNATE_NAMES,
      url: SITE_URL,
      description: SELLIO_SUMMARY,
      inLanguage: 'en-SG',
      publisher: { '@id': ORG_ID },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}#app`,
      name: 'Sellio',
      url: SITE_URL,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, Android',
      description: SELLIO_SUMMARY,
      // The Android app on Google Play is this same app.
      installUrl: PLAY_STORE_URL,
      sameAs: [PLAY_STORE_URL],
      offers: [
        ...PLANS.map((plan) => ({
          '@type': 'Offer',
          name: `${plan.name} plan`,
          price: String(plan.monthly),
          priceCurrency: 'SGD',
          url: plan.links.monthly,
          priceSpecification: {
            '@type': 'UnitPriceSpecification',
            price: String(plan.monthly),
            priceCurrency: 'SGD',
            billingDuration: 'P1M',
            unitText: 'month',
          },
        })),
        {
          '@type': 'Offer',
          name: 'Free personal shop',
          price: '0',
          priceCurrency: 'SGD',
          description: 'For selling from home: up to 10 listings and 100 orders a month.',
        },
        {
          '@type': 'Offer',
          name: 'Done-for-you setup',
          price: String(SETUP_OFFER.price),
          priceCurrency: 'SGD',
          description: `One-time: ${SETUP_OFFER.includes}.`,
        },
      ],
      publisher: { '@id': ORG_ID },
      creator: APPTELIER,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${SITE_URL}#faq`,
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ];
}
