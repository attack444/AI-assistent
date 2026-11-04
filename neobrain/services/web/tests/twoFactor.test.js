// TOTP/2FA utility: детерминированные коды, окно, шифрование секрета,
// recovery-коды без хранения открытых значений.
const crypto = require("crypto");
const tf = require("../src/utils/twoFactor");

describe("twoFactor", () => {
  test("TOTP совпадает с эталонным RFC-вектором", () => {
    // RFC 6238, SHA1, secret "12345678901234567890", T=59 → 94287082 (8 цифр).
    // У нас 6 цифр, поэтому проверяем последние 6.
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(tf.generateTotp(secret, 59_000)).toBe("287082");
  });

  test("verifyTotp принимает текущий и соседний шаг, но не далёкий", () => {
    const secret = tf.generateSecret();
    const now = 1_700_000_000_000;
    const code = tf.generateTotp(secret, now);
    expect(tf.verifyTotp(secret, code, { now })).toBe(true);
    expect(tf.verifyTotp(secret, code, { now: now + 30_000 })).toBe(true);
    expect(tf.verifyTotp(secret, code, { now: now + 3 * 60_000 })).toBe(false);
    expect(tf.verifyTotp(secret, "000000", { now })).toBe(false);
  });

  test("секрет шифруется и расшифровывается, порча отклоняется", () => {
    const secret = tf.generateSecret();
    const enc = tf.encryptSecret(secret);
    expect(enc).not.toContain(secret);
    expect(tf.decryptSecret(enc)).toBe(secret);
    expect(() => tf.decryptSecret(enc.slice(0, -2) + "AA")).toThrow();
  });

  test("recovery-код хранится хешем и проверяется один раз", () => {
    const codes = tf.generateRecoveryCodes(3);
    expect(codes).toHaveLength(3);
    const hashes = codes.map(tf.hashRecoveryCode);
    expect(hashes.join("")).not.toContain(codes[0].replace("-", ""));
    expect(tf.verifyRecoveryCode(codes[1], hashes)).toBe(1);
    expect(tf.verifyRecoveryCode("AAAA-BBBB", hashes)).toBe(-1);
    const left = tf.removeRecoveryCode(codes[1], hashes);
    expect(left).toHaveLength(2);
    expect(tf.verifyRecoveryCode(codes[1], left)).toBe(-1);
  });

  test("otpauth URI содержит issuer/secret", () => {
    const uri = tf.keyUri({ account: "u@example.com", secret: "ABCDEF" });
    expect(uri.startsWith("otpauth://totp/")).toBe(true);
    expect(uri).toContain("secret=ABCDEF");
    expect(uri).toContain("issuer=NeoBrain");
  });
});
