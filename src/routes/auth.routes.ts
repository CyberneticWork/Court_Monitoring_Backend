import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { comparePassword, generateToken, authenticate, AuthRequest, hashPassword } from '../lib/auth';
import { logAudit } from '../lib/audit';

const router = Router();

// POST /api/auth/login
router.post('/login', async (req, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                permissions: {
                  include: {
                    permission: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({ success: false, message: 'Your account is suspended or inactive. Please contact the administrator.' });
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    const permissionSet = new Set<string>();
    user.userRoles.forEach(ur => {
      ur.role.permissions.forEach(rp => {
        permissionSet.add(rp.permission.code);
      });
    });

    const token = generateToken({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    });

    await logAudit({
      userId: user.id,
      action: 'LOGIN',
      entityType: 'USER',
      entityId: user.id,
      details: `User logged in successfully: ${user.fullName} (${user.role})`,
      ipAddress: req.ip
    });

    const { passwordHash, ...safeUser } = user;

    return res.json({
      success: true,
      token,
      user: {
        ...safeUser,
        permissions: Array.from(permissionSet)
      }
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Server error during login', error: error.message });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user?.id },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                permissions: {
                  include: {
                    permission: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const permissionSet = new Set<string>();
    user.userRoles.forEach(ur => {
      ur.role.permissions.forEach(rp => {
        permissionSet.add(rp.permission.code);
      });
    });

    const { passwordHash, ...safeUser } = user;
    return res.json({
      success: true,
      user: {
        ...safeUser,
        permissions: Array.from(permissionSet)
      }
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Server error fetching user profile' });
  }
});

// POST /api/auth/logout
router.post('/logout', authenticate, async (req: AuthRequest, res: Response) => {
  if (req.user) {
    await logAudit({
      userId: req.user.id,
      action: 'LOGOUT',
      entityType: 'USER',
      entityId: req.user.id,
      details: `User logged out: ${req.user.fullName}`
    });
  }
  return res.json({ success: true, message: 'Logged out successfully' });
});

// POST /api/auth/refresh
router.post('/refresh', authenticate, (req: AuthRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  const token = generateToken({
    id: req.user.id,
    email: req.user.email,
    fullName: req.user.fullName,
    role: req.user.role,
  });
  return res.json({ success: true, token });
});

// POST /api/auth/change-password
router.post('/change-password', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new password required' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user?.id } });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const isValid = await comparePassword(currentPassword, user.passwordHash);
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Incorrect current password' });
    }

    const hashed = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: hashed }
    });

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Error updating password' });
  }
});

export default router;
