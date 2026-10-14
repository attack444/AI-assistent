// =============================================================================
//  Хелпер для получения отзывов (SSR).
//  Используется в роутах /, /plans, /uslugi для подстановки отзывов
//  в HTML (Google видит контент без JS) + генерации Schema.org Review.
// =============================================================================
const prisma = require("../db");

async function getApprovedReviews(source = "uslugi", limit = 10) {
  try {
    return await prisma.review.findMany({
      where: { source, status: "approved" },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, name: true, rating: true, text: true, createdAt: true },
    });
  } catch (err) {
    console.error("[reviewsHelper] ошибка:", err.message);
    return [];
  }
}

// Средний рейтинг + количество (для AggregateRating в Schema.org).
function aggregateStats(reviews) {
  if (!reviews || !reviews.length) return { avg: 0, count: 0 };
  const sum = reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0);
  return {
    avg: Math.round((sum / reviews.length) * 10) / 10,
    count: reviews.length,
  };
}

module.exports = { getApprovedReviews, aggregateStats };
