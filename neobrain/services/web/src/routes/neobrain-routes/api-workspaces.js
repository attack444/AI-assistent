// API: workspace, участники и роли.
const { express, workspaceC, requireAuth, validate, rateLimit, ah } = require("./_shared");
const router = express.Router();

router.get("/workspaces", requireAuth, ah(workspaceC.list));
router.post("/workspaces", requireAuth, rateLimit({ windowSec: 3600, max: 10 }), validate(workspaceC.createSchema), ah(workspaceC.create));
router.get("/workspaces/:id", requireAuth, ah(workspaceC.get));
router.post(
  "/workspaces/:id/members",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 30 }),
  validate(workspaceC.addMemberSchema),
  ah(workspaceC.addMember)
);
router.patch(
  "/workspaces/:id/members/:userId",
  requireAuth,
  validate(workspaceC.updateMemberSchema),
  ah(workspaceC.updateMember)
);
router.delete("/workspaces/:id/members/:userId", requireAuth, ah(workspaceC.removeMember));
router.post(
  "/workspaces/:id/invites",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 20 }),
  validate(workspaceC.inviteSchema),
  ah(workspaceC.createInvite)
);
router.post("/workspaces/invites/accept", requireAuth, ah(workspaceC.acceptInvite));

module.exports = router;
