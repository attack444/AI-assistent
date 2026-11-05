const { isPrivateIp } = require("../src/utils/ssrf");

test("IPv4-mapped IPv6 loopback нормализуется и блокируется", () => {
  for (const ip of ["::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:0:0", "::ffff:a9fe:a9fe"]) {
    expect(isPrivateIp(ip)).toBe(true);
  }
});

test("публичные адреса не блокируются", () => {
  for (const ip of ["8.8.8.8", "2001:4860:4860::8888"]) {
    expect(isPrivateIp(ip)).toBe(false);
  }
});

test("NAT64/6to4/loopback IPv6 блокируются", () => {
  for (const ip of ["64:ff9b::7f00:1", "2002:7f00:1::1", "::1", "fe80::1", "fd00::1"]) {
    expect(isPrivateIp(ip)).toBe(true);
  }
});
