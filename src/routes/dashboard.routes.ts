import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';

const router = Router();
router.use(authenticate);

// GET /api/dashboard/summary
router.get('/summary', async (req: AuthRequest, res: Response) => {
  try {
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const endOfToday = new Date(startOfToday.getTime() + 86400000);
    const in7Days = new Date(today.getTime() + 86400000 * 7);

    const [
      activeMattersCount,
      totalClientsCount,
      todayHearingsCount,
      upcomingHearingsCount,
      overdueTasksCount,
      pendingTasksCount,
      todayAppointmentsCount,
      invoicesAggregate,
      recentMatters,
      upcomingHearingsList,
      urgentTasksList
    ] = await Promise.all([
      prisma.matter.count({ where: { status: 'ACTIVE' } }),
      prisma.client.count({ where: { status: 'ACTIVE' } }),
      prisma.hearing.count({
        where: {
          hearingDate: { gte: startOfToday, lt: endOfToday }
        }
      }),
      prisma.hearing.count({
        where: {
          hearingDate: { gte: endOfToday, lte: in7Days },
          status: 'SCHEDULED'
        }
      }),
      prisma.task.count({
        where: {
          dueDate: { lt: startOfToday },
          status: { not: 'COMPLETED' }
        }
      }),
      prisma.task.count({
        where: { status: { in: ['PENDING', 'IN_PROGRESS'] } }
      }),
      prisma.appointment.count({
        where: {
          appointmentDate: { gte: startOfToday, lt: endOfToday },
          status: { in: ['SCHEDULED', 'CONFIRMED'] }
        }
      }),
      prisma.invoice.aggregate({
        _sum: {
          totalAmount: true,
          paidAmount: true,
          balanceDue: true
        }
      }),
      prisma.matter.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          client: { select: { id: true, name: true } },
          leadAttorney: { select: { id: true, fullName: true } }
        }
      }),
      prisma.hearing.findMany({
        take: 10,
        where: {
          hearingDate: { gte: startOfToday },
          status: 'SCHEDULED'
        },
        include: {
          courtCase: {
            include: {
              court: true,
              matter: {
                select: {
                  id: true,
                  matterNumber: true,
                  title: true,
                  category: true,
                  stage: true,
                  priority: true,
                  opposingCounsel: true,
                  client: { select: { id: true, name: true, phone: true, email: true } },
                  leadAttorney: { select: { id: true, fullName: true, email: true } }
                }
              }
            }
          }
        },
        orderBy: [
          { hearingDate: 'asc' },
          { hearingTime: 'asc' }
        ]
      }),

      prisma.task.findMany({
        take: 5,
        where: {
          status: { not: 'COMPLETED' }
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          assignedTo: { select: { id: true, fullName: true } }
        },
        orderBy: { dueDate: 'asc' }
      })
    ]);

    return res.json({
      success: true,
      summary: {
        activeMattersCount,
        totalClientsCount,
        todayHearingsCount,
        upcomingHearingsCount,
        overdueTasksCount,
        pendingTasksCount,
        todayAppointmentsCount,
        financials: {
          totalBilled: Number(invoicesAggregate._sum.totalAmount || 0),
          totalPaid: Number(invoicesAggregate._sum.paidAmount || 0),
          totalOutstanding: Number(invoicesAggregate._sum.balanceDue || 0)
        }
      },
      recentMatters,
      upcomingHearings: upcomingHearingsList,
      urgentTasks: urgentTasksList
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch dashboard summary', error: error.message });
  }
});

// GET /api/reports/matters
router.get('/reports/matters', requirePermission('REPORT_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const mattersByCategory = await prisma.matter.groupBy({
      by: ['category'],
      _count: { id: true }
    });

    const mattersByStage = await prisma.matter.groupBy({
      by: ['stage'],
      _count: { id: true }
    });

    const mattersByStatus = await prisma.matter.groupBy({
      by: ['status'],
      _count: { id: true }
    });

    return res.json({
      success: true,
      byCategory: mattersByCategory,
      byStage: mattersByStage,
      byStatus: mattersByStatus
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to generate matters report' });
  }
});

// GET /api/reports/finance
router.get('/reports/finance', requirePermission('REPORT_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const invoices = await prisma.invoice.findMany({
      include: {
        client: { select: { name: true } },
        matter: { select: { matterNumber: true, title: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const payments = await prisma.payment.findMany({
      include: {
        client: { select: { name: true } },
        invoice: { select: { invoiceNumber: true } }
      },
      orderBy: { paymentDate: 'desc' }
    });

    return res.json({ success: true, invoices, payments });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to generate financial report' });
  }
});

// GET /api/reports/attorney-workload
router.get('/reports/attorney-workload', requirePermission('REPORT_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const attorneys = await prisma.user.findMany({
      where: {
        role: { in: ['PARTNER', 'ATTORNEY', 'JUNIOR'] },
        status: 'ACTIVE'
      },
      select: {
        id: true,
        fullName: true,
        role: true,
        _count: {
          select: {
            leadMatters: true,
            juniorMatters: true,
            assignedTasks: { where: { status: { not: 'COMPLETED' } } },
            appointments: true
          }
        }
      }
    });

    return res.json({ success: true, workload: attorneys });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to generate attorney workload report' });
  }
});

export default router;
