// Старые страницы уровня сайта (/s/<slug>/dashboard|analytics|settings)
// относились к хостингу, который убран из продукта. Оставляем редирект,
// чтобы старые закладки не открывали мёртвый дашборд.
const express = require("express");
const router = express.Router();

router.get("*", (req, res) => res.redirect(302, "/neobrain/projects"));

module.exports = router;