import { Router, Request, Response } from 'express';
import { prisma } from './prismaClient.js';
import { decryptSecret, encryptSecret } from './encryption.js';
import { getUserGroups, requireAuth, requireGroup, signUserToken } from './auth.js';
import { fetchJiraSummary } from './services/jira.js';

const router = Router();

const DEFAULT_GROUPS = ['viewer', 'editor', 'admin', 'super_admin'] as const;

async function ensureSeeded() {
  for (const name of DEFAULT_GROUPS) {
    await prisma.group.upsert({ where: { name }, create: { name }, update: {} });
  }
}

router.post('/auth/login', async (req: Request, res: Response) => {
  const { email, displayName } = req.body ?? {};
  if (!email) return res.status(400).json({ error: 'email required' });
  await ensureSeeded();

  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({ data: { email, displayName: displayName ?? null } });
    const viewer = await prisma.group.findUnique({ where: { name: 'viewer' } });
    if (viewer) {
      await prisma.userGroup.create({ data: { userId: user.id, groupId: viewer.id } });
    }
  }

  const superAdmins = (process.env.SUPER_ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (superAdmins.includes(email.toLowerCase())) {
    const group = await prisma.group.findUnique({ where: { name: 'super_admin' } });
    if (group) {
      await prisma.userGroup.upsert({
        where: { userId_groupId: { userId: user.id, groupId: group.id } },
        create: { userId: user.id, groupId: group.id },
        update: {},
      });
    }
  }

  const groups = await getUserGroups(user.id);
  const token = signUserToken({ userId: user.id, email: user.email, groups });
  res.json({ token, user: { id: user.id, email: user.email, groups } });
});

router.get('/me', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user as { userId: string; email: string; groups: string[] };
  res.json(user);
});

router.get('/profile', requireAuth, async (req: Request, res: Response) => {
  const { userId } = (req as any).user as { userId: string };
  const profile = await prisma.profile.findUnique({ where: { userId } });
  if (!profile) return res.json({ jiraBaseUrl: null, hasToken: false });
  res.json({ jiraBaseUrl: profile.jiraBaseUrl, hasToken: Boolean(profile.jiraApiToken) });
});

router.put('/profile', requireAuth, async (req: Request, res: Response) => {
  const { userId } = (req as any).user as { userId: string };
  const { jiraBaseUrl, jiraApiToken } = req.body ?? {};
  if (!jiraBaseUrl && !jiraApiToken) return res.status(400).json({ error: 'nothing to update' });
  const encrypted = jiraApiToken ? encryptSecret(jiraApiToken) : undefined;
  const profile = await prisma.profile.upsert({
    where: { userId },
    update: { jiraBaseUrl: jiraBaseUrl ?? undefined, jiraApiToken: encrypted },
    create: { userId, jiraBaseUrl: jiraBaseUrl ?? null, jiraApiToken: encrypted ?? null },
  });
  res.json({ jiraBaseUrl: profile.jiraBaseUrl, hasToken: Boolean(profile.jiraApiToken) });
});

router.get('/admin/users', requireAuth, requireGroup('super_admin'), async (_req: Request, res: Response) => {
  const users = await prisma.user.findMany({ include: { memberships: { include: { group: true } } } });
  const mapped = users.map((u) => ({ id: u.id, email: u.email, groups: u.memberships.map((m) => m.group.name) }));
  res.json(mapped);
});

router.post('/admin/users/add-to-group', requireAuth, requireGroup('super_admin'), async (req: Request, res: Response) => {
  const { email, groupName } = req.body ?? {};
  if (!email || !groupName) return res.status(400).json({ error: 'email and groupName required' });
  await ensureSeeded();
  const user = await prisma.user.upsert({ where: { email }, create: { email }, update: {} });
  const group = await prisma.group.findUnique({ where: { name: groupName } });
  if (!group) return res.status(404).json({ error: 'group not found' });
  await prisma.userGroup.upsert({
    where: { userId_groupId: { userId: user.id, groupId: group.id } },
    create: { userId: user.id, groupId: group.id },
    update: {},
  });
  const groups = await getUserGroups(user.id);
  res.json({ id: user.id, email: user.email, groups });
});

router.get('/dashboard/summary', requireAuth, async (req: Request, res: Response) => {
  const { userId } = (req as any).user as { userId: string };
  const profile = await prisma.profile.findUnique({ where: { userId } });
  if (!profile?.jiraBaseUrl || !profile?.jiraApiToken) {
    return res.status(400).json({ error: 'JIRA not configured for user' });
  }
  const token = decryptSecret(profile.jiraApiToken) as string;
  try {
    const summary = await fetchJiraSummary(profile.jiraBaseUrl, token);
    res.json(summary);
  } catch (e: any) {
    res.status(502).json({ error: 'Failed to fetch from JIRA', detail: e?.message });
  }
});

export default router;

