import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';
import { logAudit, addTimelineEvent } from '../lib/audit';

const router = Router();
router.use(authenticate);

// GET /api/tasks
router.get('/tasks', async (req: AuthRequest, res: Response) => {
  try {
    const { status, priority, assignedToId, matterId, myTasks } = req.query;
    const where: any = {};
    if (status) where.status = String(status);
    if (priority) where.priority = String(priority);
    if (assignedToId) where.assignedToId = String(assignedToId);
    if (matterId) where.matterId = String(matterId);
    if (myTasks === 'true') where.assignedToId = req.user?.id;

    const tasks = await prisma.task.findMany({
      where,
      include: {
        matter: { select: { id: true, matterNumber: true, title: true, client: true } },
        courtCase: { select: { id: true, officialCaseNumber: true } },
        assignedTo: { select: { id: true, fullName: true, role: true } },
        createdBy: { select: { id: true, fullName: true } }
      },
      orderBy: { dueDate: 'asc' }
    });
    return res.json({ success: true, tasks });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch tasks' });
  }
});

// GET /api/tasks/due-today
router.get('/tasks/due-today', async (req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(startOfDay.getTime() + 86400000);

    const tasks = await prisma.task.findMany({
      where: {
        dueDate: { gte: startOfDay, lt: endOfDay },
        status: { not: 'COMPLETED' }
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        assignedTo: { select: { id: true, fullName: true } }
      },
      orderBy: { dueDate: 'asc' }
    });
    return res.json({ success: true, tasks });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch today tasks' });
  }
});

// GET /api/tasks/due-this-week
router.get('/tasks/due-this-week', async (req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const endOfWeek = new Date(now.getTime() + 86400000 * 7);

    const tasks = await prisma.task.findMany({
      where: {
        dueDate: { gte: now, lte: endOfWeek },
        status: { not: 'COMPLETED' }
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        assignedTo: { select: { id: true, fullName: true } }
      },
      orderBy: { dueDate: 'asc' }
    });
    return res.json({ success: true, tasks });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch weekly tasks' });
  }
});

// GET /api/tasks/overdue
router.get('/tasks/overdue', async (req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const tasks = await prisma.task.findMany({
      where: {
        dueDate: { lt: now },
        status: { not: 'COMPLETED' }
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        assignedTo: { select: { id: true, fullName: true } }
      },
      orderBy: { dueDate: 'asc' }
    });
    return res.json({ success: true, tasks });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch overdue tasks' });
  }
});

// POST /api/tasks
router.post('/tasks', requirePermission('TASK_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const { matterId, courtCaseId, hearingId, title, description, priority, assignedToId, dueDate } = req.body;
    if (!title || !assignedToId || !dueDate) {
      return res.status(400).json({ success: false, message: 'Title, assignee, and due date are required' });
    }

    const task = await prisma.task.create({
      data: {
        matterId: matterId ? String(matterId) : undefined,
        courtCaseId: courtCaseId ? String(courtCaseId) : undefined,
        hearingId: hearingId ? String(hearingId) : undefined,
        title,
        description,
        priority: priority || 'MEDIUM',
        status: 'PENDING',
        assignedToId: String(assignedToId),
        createdById: req.user!.id,
        dueDate: new Date(dueDate)
      },
      include: {
        assignedTo: { select: { id: true, fullName: true } },
        matter: true
      }
    });

    if (matterId) {
      await addTimelineEvent({
        matterId: String(matterId),
        title: `Task Created: ${title}`,
        description: `Assigned to ${task.assignedTo.fullName} (Due: ${new Date(dueDate).toLocaleDateString()})`,
        eventType: 'TASK_COMPLETED',
        createdById: req.user?.id
      });
    }

    return res.status(201).json({ success: true, task });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create task', error: error.message });
  }
});

// PATCH /api/tasks/:id/status
router.patch('/tasks/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status, notes } = req.body;
    const task = await prisma.task.update({
      where: { id },
      data: {
        status,
        completedDate: status === 'COMPLETED' ? new Date() : null,
        notes: notes || undefined
      },
      include: { matter: true }
    });

    if (task.matterId && status === 'COMPLETED') {
      await addTimelineEvent({
        matterId: task.matterId,
        title: `Task Completed: ${task.title}`,
        description: `Marked completed by ${req.user?.fullName}`,
        eventType: 'TASK_COMPLETED',
        createdById: req.user?.id
      });
    }

    return res.json({ success: true, task });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update task status' });
  }
});

// PATCH /api/tasks/:id/assign
router.patch('/tasks/:id/assign', requirePermission('TASK_ASSIGN'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { assignedToId } = req.body;
    const task = await prisma.task.update({
      where: { id },
      data: { assignedToId: String(assignedToId) },
      include: { assignedTo: { select: { id: true, fullName: true } } }
    });
    return res.json({ success: true, task });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to reassign task' });
  }
});

// PUT /api/tasks/:id
router.put('/tasks/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { title, description, priority, status, assignedToId, dueDate, notes } = req.body;
    const task = await prisma.task.update({
      where: { id },
      data: {
        title,
        description,
        priority,
        status,
        assignedToId: assignedToId ? String(assignedToId) : undefined,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        notes
      }
    });
    return res.json({ success: true, task });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update task' });
  }
});

export default router;
