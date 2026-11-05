// =============================================================================
//  API: интеграции (API-ключи + публичный API с Bearer-ключом).
// =============================================================================
const {
  express, apiKeyC, integC,
  requireAuth, requireBalance, validate, rateLimit, ah,
} = require("./_shared");
const router = express.Router();

// --- API-ключи (создаются/отзываются в кабинете) ---
router.post("/integrations/keys", requireAuth, validate(apiKeyC.createKeySchema), ah(apiKeyC.createKey));
router.get("/integrations/keys", requireAuth, ah(apiKeyC.listKeys));
router.post("/integrations/keys/:id/revoke", requireAuth, ah(apiKeyC.revokeKey));

// --- Публичный API для интеграций (Bearer-ключ вместо куки/CSRF) ---
// requireApiKey прикрепляет req.user по хэшу ключа. Rate-limit — по IP.
router.post("/integrations/audit", rateLimit({ windowSec: 3600, max: 60 }), integC.requireApiKey, validate(integC.auditSchema), ah(integC.audit));
router.post("/integrations/deploy", rateLimit({ windowSec: 3600, max: 60 }), integC.requireApiKey, validate(integC.deploySchema), ah(integC.deploy));
router.post("/integrations/fix", rateLimit({ windowSec: 3600, max: 120 }), integC.requireApiKey, requireBalance(0.01), validate(integC.fixSchema), ah(integC.fix));
router.get("/integrations/status/:queue/:id", integC.requireApiKey, ah(integC.taskStatus));

module.exports = router;
