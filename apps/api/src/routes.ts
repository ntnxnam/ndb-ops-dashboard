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

// Dashboard Config routes
router.get('/config', requireAuth, async (req: Request, res: Response) => {
  const { userId } = (req as any).user as { userId: string };
  const config = await prisma.dashboardConfig.findUnique({
    where: { userId },
    include: { customFields: { orderBy: { position: 'asc' } }, kpis: { orderBy: { position: 'asc' } } },
  });
  if (!config) return res.json(null);
  res.json(config);
});

router.put('/config', requireAuth, async (req: Request, res: Response) => {
  const { userId } = (req as any).user as { userId: string };
  const body = req.body as {
    baseFilter?: { type: 'ID' | 'NAME'; value: string } | null;
    customFields?: string[];
  };
  const base = body.baseFilter;
  const customFields = body.customFields ?? [];

  const upserted = await prisma.$transaction(async (tx) => {
    const cfg = await tx.dashboardConfig.upsert({
      where: { userId },
      create: {
        userId,
        baseFilterType: base?.type as any ?? null,
        baseFilterValue: base?.value ?? null,
      },
      update: {
        baseFilterType: base?.type as any ?? null,
        baseFilterValue: base?.value ?? null,
      },
    });
    await tx.customFieldConfig.deleteMany({ where: { configId: cfg.id } });
    if (customFields.length > 0) {
      await tx.customFieldConfig.createMany({
        data: customFields.map((name, idx) => ({ configId: cfg.id, name, position: idx })),
      });
    }
    return tx.dashboardConfig.findUnique({
      where: { id: cfg.id },
      include: { customFields: { orderBy: { position: 'asc' } }, kpis: { orderBy: { position: 'asc' } } },
    });
  });
  res.json(upserted);
});

router.post('/config/kpis', requireAuth, async (req: Request, res: Response) => {
  const { userId } = (req as any).user as { userId: string };
  const body = req.body as {
    label: string;
    filter?: { type: 'ID' | 'NAME'; value: string } | null;
    kpiType?: 'COUNT' | 'TREND';
  };
  if (!body.label) return res.status(400).json({ error: 'label required' });
  const cfg = await prisma.dashboardConfig.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
  const maxPos = await prisma.dashboardKPI.aggregate({ _max: { position: true }, where: { configId: cfg.id } });
  const position = (maxPos._max.position ?? -1) + 1;
  const kpi = await prisma.dashboardKPI.create({
    data: {
      configId: cfg.id,
      label: body.label,
      filterType: body.filter?.type as any ?? null,
      filterValue: body.filter?.value ?? null,
      kpiType: (body.kpiType as any) ?? 'COUNT',
      position,
    },
  });
  res.json(kpi);
});

router.put('/config/kpis/:id', requireAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  const body = req.body as Partial<{ label: string; filter: { type: 'ID' | 'NAME'; value: string } | null; kpiType: 'COUNT' | 'TREND'; position: number }>;
  const updateData: any = {};
  if (typeof body.label === 'string') updateData.label = body.label;
  if (body.filter !== undefined) {
    updateData.filterType = body.filter?.type ?? null;
    updateData.filterValue = body.filter?.value ?? null;
  }
  if (typeof body.kpiType === 'string') updateData.kpiType = body.kpiType;
  if (typeof (body as any).position === 'number') updateData.position = (body as any).position;
  const updated = await prisma.dashboardKPI.update({ where: { id }, data: updateData });
  res.json(updated);
});

router.delete('/config/kpis/:id', requireAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  await prisma.dashboardKPI.delete({ where: { id } });
  res.json({ ok: true });
});

