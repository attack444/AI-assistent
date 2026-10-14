// =============================================================================
//  Генераторы JSON-LD (Schema.org) для SEO.
//  Используются в шаблонах для вставки в <script type="application/ld+json">.
// =============================================================================

// AggregateRating + Review[] для Google Rich Snippets.
// Возвращает объект Schema.org или null, если отзывов нет.
function reviewSchema({ reviews, itemName, itemUrl }) {
  if (!reviews || !reviews.length) return null;
  const sum = reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0);
  const avg = Math.round((sum / reviews.length) * 10) / 10;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: itemName,
    url: itemUrl,
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: avg,
      reviewCount: reviews.length,
      bestRating: 5,
      worstRating: 1,
    },
    review: reviews.slice(0, 10).map((r) => ({
      "@type": "Review",
      author: { "@type": "Person", name: r.name },
      reviewRating: {
        "@type": "Rating",
        ratingValue: Number(r.rating) || 5,
        bestRating: 5,
        worstRating: 1,
      },
      reviewBody: r.text,
      datePublished: new Date(r.createdAt).toISOString().slice(0, 10),
    })),
  };
}

// Организация для главной.
function organizationSchema({ name, url, logo, sameAs, email }) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name,
    url,
    logo,
    sameAs: sameAs || [],
    ...(email ? { email } : {}),
  };
}

module.exports = { reviewSchema, organizationSchema };
