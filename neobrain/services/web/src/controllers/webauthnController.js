// =============================================================================
//  WebAuthn (FIDO2): аппаратные ключи и platform-authenticator.
//
//  Используется только как ВТОРОЙ фактор для аккаунтов с включённой 2FA:
//  пароль → WebAuthn (Face ID/Touch ID/Windows Hello/YubiKey) или TOTP.
//  Приватные ключи/биометрия остаются на устройстве; в БД — публичный ключ.
// =============================================================================
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require("@simplewebauthn/server");
const prisma = require("../db");
const redis = require("../redis");
const auth = require("../middleware/auth");
const audit = require("../utils/audit");

const TTL_SEC = 300;
const RP_NAME = "NeoBrain";

function context(req) {
  const host = String(req.hostname || "").toLowerCase();
  const rpID = host === "localhost" ? "localhost" : host;
  const origin = `${req.protocol}://${req.get("host")}`;
  return { rpID, origin };
}

function transportsOf(c) {
  return String(c.transports || "").split(",").map((x) => x.trim()).filter(Boolean);
}

async function credentialsFor(userId) {
  return prisma.webAuthnCredential.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}

// Вызывается из login после проверки пароля и включённой 2FA.
// Возвращает options для navigator.credentials.get или null, если ключей нет.
async function loginOptionsForUser(user, req, challenge) {
  const creds = await credentialsFor(user.id);
  if (!creds.length) return null;
  const { rpID } = context(req);
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: creds.map((c) => ({ id: c.credentialId, transports: transportsOf(c) })),
    userVerification: "required",
    timeout: 60000,
  });
  await redis.set(
    `webauthn:login:${challenge}`,
    JSON.stringify({ userId: user.id, expectedChallenge: options.challenge }),
    "EX",
    TTL_SEC
  );
  return options;
}

async function registerOptions(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user.twoFactorEnabled) {
    return res.status(409).json({ error: "сначала включите 2FA (TOTP)" });
  }
  const creds = await credentialsFor(user.id);
  const { rpID } = context(req);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: user.email || user.id,
    userDisplayName: user.displayName || user.email || "NeoBrain",
    userID: Buffer.from(user.id),
    attestationType: "none",
    excludeCredentials: creds.map((c) => ({ id: c.credentialId, transports: transportsOf(c) })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
    timeout: 60000,
  });
  await redis.set(`webauthn:reg:${user.id}`, JSON.stringify({ expectedChallenge: options.challenge }), "EX", TTL_SEC);
  res.json({ ok: true, options });
}

async function registerVerify(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user.twoFactorEnabled) return res.status(409).json({ error: "2FA не включена" });
  const raw = await redis.get(`webauthn:reg:${user.id}`);
  if (!raw) return res.status(400).json({ error: "регистрация истекла, начните заново" });
  const stored = JSON.parse(raw);
  const { rpID, origin } = context(req);
  try {
    const result = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge: stored.expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    if (!result.verified || !result.registrationInfo) {
      return res.status(400).json({ error: "ключ не подтверждён" });
    }
    const c = result.registrationInfo.credential;
    await prisma.webAuthnCredential.create({
      data: {
        userId: user.id,
        credentialId: c.id,
        publicKey: Buffer.from(c.publicKey).toString("base64url"),
        counter: c.counter || 0,
        transports: (c.transports || []).join(","),
        deviceName: String(req.body.deviceName || "Ключ или биометрия").slice(0, 60),
      },
    });
    await redis.del(`webauthn:reg:${user.id}`);
    audit.recordAsync(req, {
      kind: "security",
      action: "webauthn_added",
      actorType: "user",
      actorId: user.id,
      details: { device: String(req.body.deviceName || "").slice(0, 60) },
    });
    res.json({ ok: true });
  } catch (e) {
    console.error("[webauthn] register:", e.message);
    res.status(400).json({ error: "не удалось проверить ключ" });
  }
}

async function listCredentials(req, res) {
  const list = await credentialsFor(req.user.id);
  res.json({
    ok: true,
    credentials: list.map((c) => ({
      id: c.id,
      deviceName: c.deviceName,
      transports: transportsOf(c),
      createdAt: c.createdAt,
      lastUsedAt: c.lastUsedAt,
    })),
  });
}

async function deleteCredential(req, res) {
  const row = await prisma.webAuthnCredential.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!row) return res.status(404).json({ error: "ключ не найден" });
  await prisma.webAuthnCredential.delete({ where: { id: row.id } });
  audit.recordAsync(req, {
    kind: "security",
    action: "webauthn_removed",
    actorType: "user",
    actorId: req.user.id,
  });
  res.json({ ok: true });
}

// Второй шаг входа: challenge (от /auth/login) + assertion.
async function loginVerify(req, res) {
  const challenge = String(req.body.challenge || "");
  const key = `2fa:login:${challenge}`;
  const userId = await redis.get(key);
  if (!userId) return res.status(400).json({ error: "код истёк, войдите заново" });

  const raw = await redis.get(`webauthn:login:${challenge}`);
  if (!raw) return res.status(400).json({ error: "ключ не был предложен, начните заново" });
  const stored = JSON.parse(raw);

  const response = req.body.response;
  if (!response || !response.id) return res.status(400).json({ error: "нет ответа ключа" });
  const credential = await prisma.webAuthnCredential.findFirst({
    where: { userId, credentialId: String(response.id) },
  });
  if (!credential) return res.status(400).json({ error: "ключ не найден" });

  const { rpID, origin } = context(req);
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: stored.expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: credential.credentialId,
        publicKey: Buffer.from(credential.publicKey, "base64url"),
        counter: credential.counter,
        transports: transportsOf(credential),
      },
      requireUserVerification: true,
    });
    if (!result.verified) return res.status(400).json({ error: "ключ не подтверждён" });

    await Promise.all([
      prisma.webAuthnCredential.update({
        where: { id: credential.id },
        data: { counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() },
      }),
      redis.del(key),
      redis.del(`webauthn:login:${challenge}`),
      redis.del(`2fa:try:${challenge}`),
    ]);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    await auth.createSession(user, req, res);
    audit.recordAsync(req, {
      kind: "security",
      action: "login_success",
      actorType: "user",
      actorId: user.id,
      details: { method: "webauthn" },
    });
    res.json({ ok: true, user: { id: user.id, email: user.email, displayName: user.displayName } });
  } catch (e) {
    console.error("[webauthn] login:", e.message);
    res.status(400).json({ error: "не удалось проверить ключ" });
  }
}

module.exports = {
  loginOptionsForUser,
  registerOptions,
  registerVerify,
  listCredentials,
  deleteCredential,
  loginVerify,
  context,
};
