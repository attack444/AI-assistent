// =============================================================================
//  Оборачивает async route-хендлер так, чтобы отклонённый промис уходил в
//  Express-цепочку ошибок (next(err) -> общий error-handler в app.js), а НЕ
//  оставлял запрос висеть без ответа и НЕ ронял процесс через
//  unhandledRejection (см. комментарий в index.js — без этого один плохой
//  await валил web-контейнер целиком).
//
//  Использование: router.get("/x", asyncHandler(async (req, res) => {...}))
// =============================================================================
function asyncHandler(fn) {
  return function (req, res, next) {
    try {
      Promise.resolve(fn(req, res, next)).catch(next);
    } catch (err) {
      // fn может кинуть синхронно ДО того, как вернёт промис (напр. ошибка
      // прямо внутри res.render при синхронном шаблоне) — Promise.resolve()
      // такое не перехватит сам, нужен обычный try/catch снаружи.
      next(err);
    }
  };
}

module.exports = asyncHandler;
