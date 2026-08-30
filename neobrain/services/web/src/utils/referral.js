// =============================================================================
//  РЕФ-ПРОГРАММА «Приведи друга — получи 100 задач» (Волна 10, §4.3).
//
//  Механика:
//    - у каждого клиента есть персональный referralCode (короткий, из букв и
//      цифр) и referralUrl вида /neobrain/login?ref=КОД;
//    - друг регистрируется по такой ссылке (ref в query) → при регистрации
//      создаём аккаунт со стартовым балансом 100 ₽ (как обычно) и привязываем
//      referredById = пригласивший;
//    - пригласившему начисляем +100 ₽ (≈ «100 задач») и +1 к referralCount.
//
//  Защита от абуза:
//    - код, которого нет в БД, просто игнорируется (регистрация проходит
//      как обычная, без реф-связи);
//    - пригласить сам себя нельзя — referrer определяется ПО созданию
//      нового аккаунта, а не по входящим данным, поэтому подмена id исключена;
//    - бонус начисляем один раз за регистрацию (новая регистрация всегда
//      создаёт новый User, повторной «той же» регистрации нет).
// =============================================================================
const prisma = require("../db");

// Публичный бонус за приглашение (рублей, ≈ «задач»).
const REFERRAL_BONUS = 100;
// База URL, на которую указывает реф-ссылка (SSO — один аккаунт на оба сайта).
const REFERRAL_PATH = "/neobrain/login";

// Короткий код из букв и цифр без неоднозначных символов (0/O, 1/I/L).
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

function randomCode() {
  let s = "";
  const bytes = require("crypto").randomBytes(CODE_LENGTH);
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}

// Сгенерировать гарантированно уникальный код (коллизия маловероятна, но
// проверяем и перегенерируем, если вдруг такой уже занят).
async function generateUniqueCode() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const clash = await prisma.user.findUnique({ where: { referralCode: code } });
    if (!clash) return code;
  }
  throw new Error("не удалось сгенерировать уникальный реф-код");
}

// Подготовить данные для создания пользователя: код + реф-ссылка.
// baseUrl — протокол+хост запроса (чтобы ссылка вела на тот же домен).
async function referralDataForCreate(baseUrl) {
  const code = await generateUniqueCode();
  return {
    referralCode: code,
    referralUrl: `${baseUrl}${REFERRAL_PATH}?ref=${code}`,
  };
}

// Довыдать код/ссылку существующему пользователю (например, пришёл через
// OAuth, где код при регистрации не создавался). Возвращает обновлённого юзера.
async function ensureReferral(user, baseUrl) {
  if (user.referralCode && user.referralUrl) return user;
  const code = await generateUniqueCode();
  return prisma.user.update({
    where: { id: user.id },
    data: {
      referralCode: code,
      referralUrl: `${baseUrl}${REFERRAL_PATH}?ref=${code}`,
    },
  });
}

// Найти пригласившего по коду из ссылки (ref). Возвращает null, если код
// не найден — тогда регистрация идёт без реф-связи.
async function findReferrer(refCode) {
  if (!refCode || typeof refCode !== "string") return null;
  const code = refCode.trim().toUpperCase();
  if (!code) return null;
  return prisma.user.findUnique({ where: { referralCode: code } });
}

// Начислить бонус пригласившему (транзакция: +баланс и +счётчик приглашённых).
// Вызывается ПОСЛЕ создания нового аккаунта (у нас уже есть referrer id).
async function creditReferrer(referrerId) {
  if (!referrerId) return;
  await prisma.user.update({
    where: { id: referrerId },
    data: {
      balanceRub: { increment: REFERRAL_BONUS },
      referralCount: { increment: 1 },
    },
  });
}

module.exports = {
  REFERRAL_BONUS,
  REFERRAL_PATH,
  randomCode,
  generateUniqueCode,
  referralDataForCreate,
  ensureReferral,
  findReferrer,
  creditReferrer,
};
