import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';

const router = Router();
router.use(authenticate);

// GET /api/settings
router.get('/settings', async (req: AuthRequest, res: Response) => {
  try {
    const settings = await prisma.systemSetting.findMany();
    const settingsMap: Record<string, string> = {};
    settings.forEach(s => {
      settingsMap[s.key] = s.value;
    });
    return res.json({ success: true, settings: settingsMap, all: settings });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch settings' });
  }
});

// PUT /api/settings
router.put('/settings', requirePermission('SYSTEM_CONFIG'), async (req: AuthRequest, res: Response) => {
  try {
    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') {
      return res.status(400).json({ success: false, message: 'Settings object required' });
    }

    for (const [key, value] of Object.entries(settings)) {
      await prisma.systemSetting.upsert({
        where: { key },
        update: { value: String(value) },
        create: {
          key,
          value: String(value),
          category: 'GENERAL'
        }
      });
    }

    return res.json({ success: true, message: 'Settings updated successfully' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update settings' });
  }
});

// GET /api/audit-logs
router.get('/audit-logs', requirePermission('AUDIT_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const { action, entityType, limit } = req.query;
    const where: any = {};
    if (action) where.action = String(action);
    if (entityType) where.entityType = String(entityType);

    const logs = await prisma.auditLog.findMany({
      where,
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } }
      },
      take: Number(limit) || 100,
      orderBy: { createdAt: 'desc' }
    });

    return res.json({ success: true, logs });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch audit logs' });
  }
});

// GET /api/notifications
router.get('/notifications', async (req: AuthRequest, res: Response) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 20
    });
    return res.json({ success: true, notifications });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch notifications' });
  }
});

// PATCH /api/notifications/:id/read
router.patch('/notifications/:id/read', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const notification = await prisma.notification.update({
      where: { id },
      data: { isRead: true }
    });
    return res.json({ success: true, notification });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update notification' });
  }
});

export default router;
