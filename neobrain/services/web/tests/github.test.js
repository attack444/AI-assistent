jest.mock("../src/github", () => ({
  getToken: jest.fn(),
  oauthConfigured: jest.fn(() => true),
  authUrl: jest.fn(() => "https://github.com/login/oauth/authorize?x=1"),
  consumeState: jest.fn(),
  exchangeCode: jest.fn(),
  setToken: jest.fn(),
  clearToken: jest.fn(),
  listRepos: jest.fn(),
  listBranches: jest.fn(),
  createRepo: jest.fn(),
}));
jest.mock("../src/db", () => ({ project: { findFirst: jest.fn() } }));
jest.mock("../src/queue", () => ({ addJob: jest.fn() }));
jest.mock("../src/config", () => ({}));

const gh = require("../src/github");
const c = require("../src/controllers/githubController");

function res() {
  return {
    statusCode: 200,
    body: null,
    redirectTo: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    redirect(url) { this.redirectTo = url; return this; },
  };
}
const req = (params = {}, body = {}, query = {}) => ({
  user: { id: "u1" }, params, body, query,
});

beforeEach(() => {
  jest.clearAllMocks();
  gh.getToken.mockResolvedValue({ token: "t", login: "octo", name: "Octo", avatar: "a" });
  gh.oauthConfigured.mockReturnValue(true);
  gh.listRepos.mockResolvedValue([{ name: "r1" }]);
  gh.listBranches.mockResolvedValue(["main"]);
  gh.createRepo.mockResolvedValue({ id: 1, name: "r2" });
});

test("status returns connection metadata", async () => {
  const r = res();
  await c.status(req(), r);
  expect(r.body).toMatchObject({ connected: true, login: "octo", configured: true });
});

test("authUrl returns 400 when OAuth is not configured", async () => {
  gh.oauthConfigured.mockReturnValueOnce(false);
  const r = res();
  await c.authUrl(req(), r);
  expect(r.statusCode).toBe(400);
});

test("callback handles error, missing state, bad state and success", async () => {
  let r = res();
  await c.callback(req({}, {}, { error: "x" }), r);
  expect(r.redirectTo).toContain("github=error");

  gh.consumeState.mockResolvedValueOnce(null);
  r = res();
  await c.callback(req({}, {}, { code: "c", state: "s" }), r);
  expect(r.redirectTo).toContain("github=error");

  gh.consumeState.mockResolvedValueOnce("u1");
  gh.exchangeCode.mockResolvedValueOnce("token");
  r = res();
  await c.callback(req({}, {}, { code: "c", state: "s" }), r);
  expect(gh.setToken).toHaveBeenCalledWith("u1", "token");
  expect(r.redirectTo).toContain("github=connected");
});

test("saveToken rejects empty and malformed tokens", async () => {
  let r = res();
  await c.saveToken(req({}, {}), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await c.saveToken(req({}, { token: "bad" }), r);
  expect(r.statusCode).toBe(400);
});

test("saveToken stores a valid PAT and reports failure cleanly", async () => {
  gh.setToken.mockResolvedValueOnce({ login: "octo" });
  let r = res();
  await c.saveToken(req({}, { token: "ghp_" + "a".repeat(24) }), r);
  expect(r.body.ok).toBe(true);

  gh.setToken.mockRejectedValueOnce(new Error("bad token"));
  r = res();
  await c.saveToken(req({}, { token: "ghp_" + "b".repeat(24) }), r);
  expect(r.statusCode).toBe(400);
});

test("disconnect clears the token", async () => {
  const r = res();
  await c.disconnect(req(), r);
  expect(gh.clearToken).toHaveBeenCalledWith("u1");
  expect(r.body).toEqual({ ok: true });
});

test("repos and branches require a credential", async () => {
  gh.getToken.mockResolvedValueOnce(null);
  let r = res();
  await c.repos(req(), r);
  expect(r.statusCode).toBe(403);

  r = res();
  await c.repos(req({}, {}, { visibility: "private" }), r);
  expect(r.body.repos).toHaveLength(1);

  r = res();
  await c.branches(req({ owner: "o", repo: "r" }), r);
  expect(r.body.branches).toEqual(["main"]);
});

test("createRepo validates the name and creates a repo", async () => {
  let r = res();
  await c.createRepo(req({}, { name: "bad name" }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await c.createRepo(req({}, { name: "good-repo", private: true }), r);
  expect(r.statusCode).toBe(201);
  expect(gh.createRepo).toHaveBeenCalledWith("t", { name: "good-repo", description: "", private: true });
});
