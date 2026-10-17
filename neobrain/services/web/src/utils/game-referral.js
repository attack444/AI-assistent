// =============================================================================
//  Реферальная программа для игроков 5mb2.
//
//  Логика:
//    1) При регистрации генерируем referralCode (8 символов base36).
//    2) Игрок делится ссылкой: /games/login?ref=КОД
//    3) Друг регистрируется → мы находим пригласившего по коду → начисляем:
//       - пригласившему +100 ₡
//       - новому игроку +50 ₡
//       - увеличиваем referralCount у пригласившего
//    4) Начисления идут через GameWallet (см. gameWalletController).
//
//  Защита:
//    - referralCode одноразовый: удаляется после успешной регистрации.
//    - cookie nb_game_ref expires через 7 дней (не «вечная» рефералка).
//    - нельзя пригласить себя (проверка в register).
// =============================================================================
const crypto = require("crypto");
const prisma = require("../db");

const BONUS_REFERRER = 100;  // пригласившему
const BONUS_REFERRED = 50;   // новому игроку
const REF_COOKIE = "nb_game_ref";

// Генерирует уникальный referralCode (8 символов base36).
// Проверяет уникальность в БД через retry (шанс коллизии крайне мал).
async function generateUniqueCode(maxRetries = 5) {
  for (let i = 0; i < maxRetries; i++) {
    const code = crypto.randomBytes(6).toString("hex").slice(0, 8);
    const exists = await prisma.gameUser.findUnique({ where: { referralCode: code } });
    if (!exists) return code;
  }
  // Резервный вариант: если 5 раз коллизия — используем длинный UUID.
  return crypto.randomUUID().slice(0, 12);
}

// Найти пригласившего по коду (не считая себя).
async function findReferrer(code, excludeUserId) {
  if (!code || typeof code !== "string") return null;
  const clean = code.trim().toLowerCase();
  if (clean.length < 4 || clean.length > 32) return null;
  const ref = await prisma.gameUser.findUnique({ where: { referralCode: clean } });
  if (!ref) return null;
  if (excludeUserId && ref.id === excludeUserId) return null;
  return ref;
}

module.exports = {
  BONUS_REFERRER,
  BONUS_REFERRED,
  REF_COOKIE,
  generateUniqueCode,
  findReferrer,
};
