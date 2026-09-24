import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole, requirePermission, AuthRequest, hashPassword } from '../lib/auth';
import { logAudit } from '../lib/audit';

const router = Router();
router.use(authenticate);

// GET /api/users
router.get('/users', async (req: AuthRequest, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        avatarUrl: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        userRoles: {
          include: {
            role: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.json({ success: true, users });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch users', error: error.message });
  }
});

// POST /api/users
router.post('/users', requirePermission('USER_MANAGE'), async (req: AuthRequest, res: Response) => {
  try {
    const { email, password, fullName, phone, role } = req.body;
    if (!email || !password || !fullName || !role) {
      return res.status(400).json({ success: false, message: 'Email, password, full name and role are required' });
    }

    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (existing) {
      return res.status(400).json({ success: false, message: 'User with this email already exists' });
    }

    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        email: email.toLowerCase().trim(),
        passwordHash,
        fullName,
        phone,
        role: role.toUpperCase(),
        status: 'ACTIVE'
      }
    });

    const roleRecord = await prisma.role.findUnique({ where: { code: role.toUpperCase() } });
    if (roleRecord) {
      await prisma.userRole.create({
        data: {
          userId: user.id,
          roleId: roleRecord.id
        }
      });
    }

    await logAudit({
      userId: req.user?.id,
      action: 'CREATE',
      entityType: 'USER',
      entityId: user.id,
      details: `Created new user account: ${user.fullName} (${user.role})`
    });

    const { passwordHash: _, ...safeUser } = user;
    return res.status(201).json({ success: true, user: safeUser });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create user', error: error.message });
  }
});

// GET /api/users/:id
router.get('/users/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        avatarUrl: true,
        status: true,
        createdAt: true,
        userRoles: {
          include: {
            role: true
          }
        }
      }
    });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    return res.json({ success: true, user });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch user' });
  }
});

// PUT /api/users/:id
router.put('/users/:id', requirePermission('USER_MANAGE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { fullName, phone, role, status } = req.body;
    const user = await prisma.user.update({
      where: { id },
      data: {
        fullName,
        phone,
        role: role ? role.toUpperCase() : undefined,
        status
      }
    });

    if (role) {
      const roleRecord = await prisma.role.findUnique({ where: { code: role.toUpperCase() } });
      if (roleRecord) {
        await prisma.userRole.deleteMany({ where: { userId: user.id } });
        await prisma.userRole.create({
          data: { userId: user.id, roleId: roleRecord.id }
        });
      }
    }

    await logAudit({
      userId: req.user?.id,
      action: 'UPDATE',
      entityType: 'USER',
      entityId: user.id,
      details: `Updated user profile: ${user.fullName}`
    });

    const { passwordHash, ...safeUser } = user;
    return res.json({ success: true, user: safeUser });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update user' });
  }
});

// PATCH /api/users/:id/status
router.patch('/users/:id/status', requirePermission('USER_MANAGE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status } = req.body;
    const user = await prisma.user.update({
      where: { id },
      data: { status }
    });

    await logAudit({
      userId: req.user?.id,
      action: 'STATUS_CHANGE',
      entityType: 'USER',
      entityId: user.id,
      details: `Changed status of ${user.fullName} to ${status}`
    });

    return res.json({ success: true, user });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update user status' });
  }
});

// GET /api/roles
router.get('/roles', async (req: AuthRequest, res: Response) => {
  try {
    const roles = await prisma.role.findMany({
      include: {
        permissions: {
          include: {
            permission: true
          }
        },
        _count: {
          select: { userRoles: true }
        }
      }
    });
    return res.json({ success: true, roles });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch roles' });
  }
});

// GET /api/permissions
router.get('/permissions', async (req: AuthRequest, res: Response) => {
  try {
    const permissions = await prisma.permission.findMany({
      orderBy: { category: 'asc' }
    });
    return res.json({ success: true, permissions });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch permissions' });
  }
});

export default router;
