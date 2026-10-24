// =============================================================================
//  API: GitHub OAuth (ядро: чат → GitHub → деплой сайта).
// =============================================================================
const { express, githubC, requireAuth, rateLimit, enforceQuota, ah } = require("./_shared");
const router = express.Router();

// Публичный OAuth-колбэк — GitHub редиректит сюда после авторизации
// (без входа; state в Redis сопоставляет ответ с нашим пользователем).
router.get("/github/callback", ah(githubC.callback));
router.get("/github/status", requireAuth, ah(githubC.status));
router.get("/github/auth-url", requireAuth, ah(githubC.authUrl));
router.post("/github/token", requireAuth, rateLimit({ windowSec: 3600, max: 20 }), ah(githubC.saveToken));
router.post("/github/disconnect", requireAuth, ah(githubC.disconnect));
router.get("/github/repos", requireAuth, ah(githubC.repos));
router.post("/github/repos", requireAuth, rateLimit({ windowSec: 60, max: 30 }), ah(githubC.createRepo));
router.get("/github/repos/:owner/:repo/branches", requireAuth, ah(githubC.branches));
// «Запушить и развернуть»: файлы проекта → GitHub → деплой.
router.post("/github/push", requireAuth, enforceQuota(), ah(githubC.pushProject));

module.exports = router;
