// =============================================================================
//  Domain Service: slug, поддомены, свои домены.
//
//  Архитектура:
//   web (этот модуль) — не пишет Nginx напрямую (нет доступа к /etc/nginx/).
//   web создаёт "job" в /data/sites/.nginx-configs/ (shared volume).
//   host cron (scripts/process-pending-domains.sh, 1 мин) — применяет.
//
//  Job-файл: <slug>.meta.json { slug, host, projectId, type, status, error, ... }
//  Nginx-конфиг: <slug>.conf (готовый server-блок).
// =============================================================================

const fs = require("fs/promises");
const path = require("path");
const prisma = require("./db");
const net = require("net");
const { slugify } = require("./utils/slugify");

const DOMAIN_ROOT = "neobrain.site";
const SERVER_IP = process.env.SERVER_IP || "77.91.94.29";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@neobrain.site";
const JOBS_DIR = "/data/sites/.nginx-configs"; // shared volume (web <-> worker <-> host)

// --- Slug ---------------------------------------------------------------------

/**
 * Сгенерировать уникальный slug для проекта.
 * @param {string} name — название проекта (кириллица, пробелы, знаки)
 * @param {string} [exceptProjectId] — при обновлении исключаем текущий проект
 * @returns {Promise<string>}
 */
async function generateUniqueSlug(name, exceptProjectId = null) {
  let base = slugify(name || "site").slice(0, 40) || "site";
  if (base.length < 2) base = "site";
  
  // Резервируем системные slug'и
  const reserved = new Set([
    "www", "api", "admin", "mail", "smtp", "ftp", "ns1", "ns2",
    "static", "cdn", "assets", "app", "console", "neobrain",
  ]);
  if (reserved.has(base)) base = base + "-site";
  
  let slug = base;
  let attempt = 0;
  while (attempt < 100) {
    const existing = await prisma.project.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!existing || existing.id === exceptProjectId) return slug;
    attempt++;
    slug = `${base}-${attempt + 1}`.slice(0, 48);
  }
  throw new Error("Не удалось сгенерировать уникальный slug");
}

/**
 * Убедиться, что у проекта есть slug (генерирует, если нет).
 * @param {string} projectId
 * @returns {Promise<string|null>}
 */
async function ensureProjectSlug(projectId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, slug: true },
  });
  if (!project) return null;
  if (project.slug) return project.slug;
  
  const slug = await generateUniqueSlug(project.name, projectId);
  await prisma.project.update({
    where: { id: projectId },
    data: { slug },
  });
  return slug;
}

// --- Nginx config templates ---------------------------------------------------

function nginxSubdomainConfig(slug, projectId) {
  // Поддомен <slug>.neobrain.site → /p/<projectId>/ (Nginx alias на папку).
  return `# Auto-generated for project ${projectId} (<${slug}.${DOMAIN_ROOT}>).
server {
    listen 80;
    listen [::]:80;
    server_name ${slug}.${DOMAIN_ROOT};
    
    location /.well-known/acme-challenge/ {
        root /var/www/letsencrypt;
    }
    
    location / {
        return 301 https://$host$request_uri;
    }
}
`;
}

function nginxSubdomainSSLConfig(slug, projectId) {
  return `# Auto-generated (SSL) for project ${projectId} (<${slug}.${DOMAIN_ROOT}>).
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name ${slug}.${DOMAIN_ROOT};
    
    ssl_certificate /etc/letsencrypt/live/${slug}.${DOMAIN_ROOT}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${slug}.${DOMAIN_ROOT}/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
    
    client_max_body_size 16M;
    
    # Клиентский сайт не должен отдавать dotfiles/бэкапы и исполнять
    # произвольный inline-JS в контексте *.neobrain.site.
    location ~ /\\.(?!well-known) { deny all; }
    location ~* \\.(env|git|map|bak|sql|log)$ { deny all; }
    add_header Content-Security-Policy "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads" always;
    add_header X-Content-Type-Options "nosniff" always;
    
    location / {
        alias /opt/neobrain/deployed-sites/${projectId}/;
        index index.html;
        try_files $uri $uri/ =404;
        
        expires 1h;
        add_header Cache-Control "public, max-age=3600";
        add_header Strict-Transport-Security "max-age=31536000" always;
    }
}
`;
}

// --- Jobs ---------------------------------------------------------------------

async function ensureJobsDir() {
  await fs.mkdir(JOBS_DIR, { recursive: true }).catch(() => {});
}

async function writeMeta(slug, meta) {
  await ensureJobsDir();
  const file = path.join(JOBS_DIR, `${slug}.meta.json`);
  await fs.writeFile(file, JSON.stringify(meta, null, 2) + "\n", "utf8");
}

async function readMeta(slug) {
  try {
    const file = path.join(JOBS_DIR, `${slug}.meta.json`);
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Создать job: поддомен <slug>.neobrain.site для проекта.
 * @param {string} projectId
 * @returns {Promise<{ok: boolean, host?: string, slug?: string, status?: string, error?: string}>}
 */
async function provisionSubdomain(projectId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, slug: true, type: true, status: true },
  });
  if (!project) return { ok: false, error: "проект не найден" };
  if (project.status !== "live") {
    return { ok: false, error: "сначала опубликуйте сайт" };
  }
  
  const slug = project.slug || await ensureProjectSlug(projectId);
  if (!slug) return { ok: false, error: "не удалось сгенерировать slug" };
  
  const host = `${slug}.${DOMAIN_ROOT}`;
  
  // Пишем HTTP-конфиг (certbot добавит SSL при выпуске сертификата).
  await ensureJobsDir();
  await fs.writeFile(
    path.join(JOBS_DIR, `${slug}.conf`),
    nginxSubdomainConfig(slug, projectId),
    "utf8"
  );
  
  // Мета для cron-а.
  await writeMeta(slug, {
    slug,
    host,
    projectId,
    type: "subdomain",
    projectType: project.type, // static | dynamic
    status: "pending", // pending → ssl_pending → live → error
    email: ADMIN_EMAIL,
    serverIp: SERVER_IP,
    createdAt: new Date().toISOString(),
    error: null,
  });
  
  return { ok: true, slug, host, status: "pending" };
}

/**
 * Создать job: свой домен клиента (клиент настраивает A-запись сам).
 * @param {string} projectId
 * @param {string} domain — например "kofe.ru"
 */
async function provisionCustomDomain(projectId, domain) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, slug: true, type: true, status: true },
  });
  if (!project) return { ok: false, error: "проект не найден" };
  
  const clean = String(domain || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(clean)) {
    return { ok: false, error: "невалидный домен" };
  }
  if (clean.endsWith(".neobrain.site")) {
    return { ok: false, error: "используйте поддомен через provisionSubdomain" };
  }
  if (net.isIP(clean)) {
    return { ok: false, error: "укажите доменное имя, а не IP-адрес" };
  }
  
  const slug = project.slug || await ensureProjectSlug(projectId);
  const jobSlug = `custom-${slug}-${clean.replace(/\./g, "-")}`.slice(0, 64);
  
  await ensureJobsDir();
  await fs.writeFile(
    path.join(JOBS_DIR, `${jobSlug}.conf`),
    nginxCustomDomainConfig(clean, projectId),
    "utf8"
  );
  
  await writeMeta(jobSlug, {
    slug: jobSlug,
    host: clean,
    projectId,
    type: "custom",
    projectType: project.type, // static | dynamic
    status: "pending",
    email: ADMIN_EMAIL,
    serverIp: SERVER_IP,
    createdAt: new Date().toISOString(),
    error: null,
  });
  
  // Сохраняем домен в проекте
  await prisma.project.update({
    where: { id: projectId },
    data: { domain: clean },
  });
  
  return { ok: true, slug: jobSlug, host: clean, status: "pending" };
}

function nginxCustomDomainConfig(domain, projectId) {
  return `# Auto-generated (custom domain ${domain}) for project ${projectId}.
server {
    listen 80;
    listen [::]:80;
    server_name ${domain} www.${domain};
    
    location /.well-known/acme-challenge/ {
        root /var/www/letsencrypt;
    }
    
    location / {
        return 301 https://$host$request_uri;
    }
}
`;
}

/**
 * Прочитать статус job'а по slug.
 */
async function getJobStatus(slug) {
  return await readMeta(slug);
}

// Принудительный перевыпуск SSL: ставим задачу для cron (process-pending-domains).
async function findProjectMeta(projectId, host) {
  try {
    const files = await fs.readdir(JOBS_DIR);
    for (const f of files) {
      if (!f.endsWith(".meta.json")) continue;
      try {
        const meta = JSON.parse(await fs.readFile(path.join(JOBS_DIR, f), "utf8"));
        if (meta.projectId !== projectId) continue;
        if (host && meta.host !== host) continue;
        return { slug: f.replace(/\.meta\.json$/, ""), meta };
      } catch (e) { /* битый meta — пропускаем */ }
    }
  } catch (e) { /* нет папки */ }
  return null;
}

async function reissueSsl(projectId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, slug: true, domain: true },
  });
  if (!project || (!project.slug && !project.domain)) return { ok: false, error: "у проекта нет домена" };
  // У custom-домена job-файл называется custom-<slug>-<domain>, а не slug.
  const host = project.domain || (project.slug ? project.slug + ".neobrain.site" : null);
  const found = await findProjectMeta(project.id, host);
  if (!found) return { ok: false, error: "домен ещё не настроен (сначала опубликуйте сайт)" };
  found.meta.status = "pending";
  found.meta.action = "reissue_ssl";
  found.meta.error = null;
  await writeMeta(found.slug, found.meta);
  return { ok: true, status: "pending", host: found.meta.host };
}

module.exports = {
  reissueSsl,
  generateUniqueSlug,
  ensureProjectSlug,
  provisionSubdomain,
  provisionCustomDomain,
  getJobStatus,
  DOMAIN_ROOT,
  SERVER_IP,
  JOBS_DIR,
};
