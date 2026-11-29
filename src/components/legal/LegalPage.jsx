import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Cookie, ShieldCheck } from 'lucide-react';
import CookieConsent from '@/components/landing/CookieConsent';
import { getCookieConsent } from '@/lib/cookieConsent';
import './legal.css';
import { loadExtraFonts } from '@/lib/extraFonts';
import StructuredData from '@/components/seo/StructuredData';

const LOGO_URL = '/branding/sellio-logo.webp';
const SITE_URL = 'https://sellio.sg';

function useLegalMetadata({ title, description, path }) {
  useEffect(() => {
    const previousTitle = document.title;
    const descriptionNode = document.querySelector('meta[name="description"]');
    const previousDescription = descriptionNode?.getAttribute('content');
    const canonicalUrl = SITE_URL + path;

    let canonical = document.querySelector('link[rel="canonical"]');
    const createdCanonical = !canonical;
    const previousCanonical = canonical?.getAttribute('href');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }

    const ogTitle = document.querySelector('meta[property="og:title"]');
    const ogDescription = document.querySelector('meta[property="og:description"]');
    const ogUrl = document.querySelector('meta[property="og:url"]');
    const twitterTitle = document.querySelector('meta[name="twitter:title"]');
    const twitterDescription = document.querySelector('meta[name="twitter:description"]');
    const previousOgTitle = ogTitle?.getAttribute('content');
    const previousOgDescription = ogDescription?.getAttribute('content');
    const previousOgUrl = ogUrl?.getAttribute('content');
    const previousTwitterTitle = twitterTitle?.getAttribute('content');
    const previousTwitterDescription = twitterDescription?.getAttribute('content');

    let robots = document.querySelector('meta[name="robots"]');
    const createdRobots = !robots;
    const previousRobots = robots?.getAttribute('content');
    if (!robots) {
      robots = document.createElement('meta');
      robots.setAttribute('name', 'robots');
      document.head.appendChild(robots);
    }

    document.title = title + ' | Sellio';
    descriptionNode?.setAttribute('content', description);
    canonical.setAttribute('href', canonicalUrl);
    robots.setAttribute('content', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    ogTitle?.setAttribute('content', title + ' | Sellio');
    ogDescription?.setAttribute('content', description);
    ogUrl?.setAttribute('content', canonicalUrl);
    twitterTitle?.setAttribute('content', title + ' | Sellio');
    twitterDescription?.setAttribute('content', description);

    return () => {
      document.title = previousTitle;
      if (descriptionNode && previousDescription) descriptionNode.setAttribute('content', previousDescription);
      if (createdCanonical) canonical.remove();
      else if (previousCanonical) canonical.setAttribute('href', previousCanonical);
      if (createdRobots) robots.remove();
      else if (previousRobots) robots.setAttribute('content', previousRobots);
      if (ogTitle && previousOgTitle) ogTitle.setAttribute('content', previousOgTitle);
      if (ogDescription && previousOgDescription) ogDescription.setAttribute('content', previousOgDescription);
      if (ogUrl && previousOgUrl) ogUrl.setAttribute('content', previousOgUrl);
      if (twitterTitle && previousTwitterTitle) twitterTitle.setAttribute('content', previousTwitterTitle);
      if (twitterDescription && previousTwitterDescription) twitterDescription.setAttribute('content', previousTwitterDescription);
    };
  }, [description, path, title]);
}

// "Back to Sellio": opened from a Sellio page (inside the app, or a link on the site),
// go back to that page; opened directly (a search result, a typed address), the link
// opens Sellio's home page as before.
export function backToSellio(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const fromApp = (window.history.state?.idx ?? 0) > 0;
  let fromSellio = false;
  try { fromSellio = !!document.referrer && new URL(document.referrer).origin === window.location.origin; } catch { /* no referrer */ }
  if ((fromApp || fromSellio) && window.history.length > 1) {
    event.preventDefault();
    window.history.back();
  }
}

// The page's structured data, in its own markup (StructuredData), so the prerendered copy carries
// it for crawlers and the page has it once after the app takes over.
function legalSchema({ title, description, path, dateModified }) {
  const url = SITE_URL + path;
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    name: title,
    description,
    url,
    dateModified,
    inLanguage: 'en-SG',
    isPartOf: { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, name: 'Sellio', url: `${SITE_URL}/` },
    publisher: { '@type': 'Organization', name: 'Sellio', legalName: 'SELLIO PTE. LTD.', url: `${SITE_URL}/` },
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Sellio', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: title, item: url },
      ],
    },
  };
}

export default function LegalPage({
  title,
  eyebrow,
  intro,
  description,
  path,
  lastUpdated,
  dateModified = '2026-09-22',
  sections,
}) {
  useLegalMetadata({
    title,
    description,
    path,
  });
  useEffect(() => { loadExtraFonts(); }, []);

  const [cookieOpen, setCookieOpen] = useState(() => !getCookieConsent());
  const cookieReturnFocus = useRef(null);

  // A link such as /privacy#cookies (the cookie card's policy link) opens at that section. The browser's
  // own jump is lost when the prerendered page is replaced, so scroll once the page has rendered.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return undefined;
    const frame = window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="sellio-legal-page">
      <a className="sellio-legal-skip" href="#legal-content">Skip to content</a>

      <header className="sellio-legal-header">
        <div className="sellio-legal-container sellio-legal-header__inner">
          <a className="sellio-legal-logo" href="/" aria-label="Sellio home">
            <img src={LOGO_URL} alt="Sellio" />
            <span>Sellio</span>
          </a>
          <nav className="sellio-legal-header__actions" aria-label="Policy navigation">
            <a href="/" className="sellio-legal-back" onClick={backToSellio}><ArrowLeft aria-hidden="true" /> Back to Sellio</a>
            <a href="/auth" rel="nofollow" className="sellio-legal-login">Merchant Login <ArrowRight aria-hidden="true" /></a>
          </nav>
        </div>
      </header>

      <main id="legal-content" tabIndex={-1}>
        <section className="sellio-legal-hero" aria-labelledby="legal-page-title">
          <div className="sellio-legal-container">
            <span className="sellio-legal-eyebrow"><ShieldCheck aria-hidden="true" /> {eyebrow}</span>
            <h1 id="legal-page-title">{title}</h1>
            <p className="sellio-legal-intro">{intro}</p>
            <div className="sellio-legal-meta">
              <span>Last updated {lastUpdated}</span>
              <span>SELLIO PTE. LTD. · Singapore</span>
            </div>
          </div>
        </section>

        <div className="sellio-legal-container sellio-legal-layout">
          <aside className="sellio-legal-toc" aria-label="Table of contents">
            <p>On this page</p>
            <nav>
              {sections.map((section, index) => (
                <a key={section.id} href={'#' + section.id}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  {section.title}
                </a>
              ))}
            </nav>
          </aside>

          <article className="sellio-legal-article">
            <div className="sellio-legal-notice">
              <strong>Plain-language notice</strong>
              <p>We have written this page to explain Sellio clearly. It should be read together with any plan, checkout, merchant agreement or service notice that applies to you.</p>
            </div>

            {sections.map((section, index) => (
              <section key={section.id} id={section.id} className="sellio-legal-section" aria-labelledby={section.id + '-title'}>
                <div className="sellio-legal-section__number">{String(index + 1).padStart(2, '0')}</div>
                <div>
                  <h2 id={section.id + '-title'}>{section.title}</h2>
                  {section.content}
                </div>
              </section>
            ))}
          </article>
        </div>
      </main>

      <footer className="sellio-legal-footer">
        <div className="sellio-legal-container sellio-legal-footer__top">
          <div>
            <a className="sellio-legal-logo sellio-legal-logo--footer" href="/" aria-label="Sellio home">
              <img src={LOGO_URL} alt="" />
              <span>Sellio</span>
            </a>
            <p>Storefronts, orders and merchant operations—connected.</p>
          </div>
          <nav aria-label="Legal links">
            <a href="/privacy" aria-current={path === '/privacy' ? 'page' : undefined}>Privacy Policy</a>
            <a href="/terms" aria-current={path === '/terms' ? 'page' : undefined}>Terms &amp; Conditions</a>
            <button
              type="button"
              onClick={(event) => {
                cookieReturnFocus.current = event.currentTarget;
                setCookieOpen(true);
              }}
            >
              <Cookie aria-hidden="true" /> Cookie settings
            </button>
            <a href="mailto:sellio@apptelier.sg">Contact</a>
          </nav>
        </div>
        <div className="sellio-legal-container sellio-legal-footer__bottom">
          <span>© 2026 Sellio by Apptelier.<br />SELLIO PTE. LTD. (UEN&nbsp;202201201M)</span>
          <span>Built in Singapore · Ready for the world</span>
        </div>
      </footer>

      <CookieConsent open={cookieOpen} onOpenChange={setCookieOpen} returnFocusRef={cookieReturnFocus} />
      <StructuredData data={legalSchema({ title, description, path, dateModified })} />
    </div>
  );
}
