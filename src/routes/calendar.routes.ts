import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../lib/auth';

const router = Router();
router.use(authenticate);

// GET /api/calendar
router.get('/calendar', async (req: AuthRequest, res: Response) => {
  try {
    const { start, end, userId, eventType, matterId } = req.query;
    const where: any = {};
    if (userId) where.userId = String(userId);
    if (eventType) where.eventType = String(eventType);
    if (matterId) where.matterId = String(matterId);
    if (start || end) {
      where.startDate = {};
      if (start) where.startDate.gte = new Date(String(start));
      if (end) where.startDate.lte = new Date(String(end));
    }

    const events = await prisma.calendarEvent.findMany({
      where,
      include: {
        matter: { select: { id: true, matterNumber: true, title: true, client: true } },
        courtCase: { select: { id: true, officialCaseNumber: true } },
        appointment: true,
        user: { select: { id: true, fullName: true } }
      },
      orderBy: { startDate: 'asc' }
    });

    return res.json({ success: true, events });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch calendar events' });
  }
});

// GET /api/calendar/clashes
router.get('/calendar/clashes', async (req: AuthRequest, res: Response) => {
  try {
    const { attorneyId, date } = req.query;
    if (!attorneyId || !date) {
      return res.status(400).json({ success: false, message: 'attorneyId and date are required' });
    }

    const d = new Date(String(date));
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const endOfDay = new Date(startOfDay.getTime() + 86400000);

    const events = await prisma.calendarEvent.findMany({
      where: {
        userId: String(attorneyId),
        startDate: { gte: startOfDay, lt: endOfDay },
        eventType: 'COURT_HEARING'
      },
      include: {
        matter: true,
        courtCase: { include: { court: true } }
      }
    });

    const hasClash = events.length > 1;
    return res.json({ success: true, hasClash, clashCount: events.length, events });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to check clashes' });
  }
});

// POST /api/calendar/events
router.post('/calendar/events', async (req: AuthRequest, res: Response) => {
  try {
    const { title, eventType, startDate, endDate, allDay, location, description, matterId, courtCaseId, userId } = req.body;
    if (!title || !startDate) {
      return res.status(400).json({ success: false, message: 'Title and start date are required' });
    }

    const event = await prisma.calendarEvent.create({
      data: {
        title,
        eventType: eventType || 'INTERNAL_MEETING',
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : null,
        allDay: !!allDay,
        location,
        description,
        matterId: matterId ? String(matterId) : undefined,
        courtCaseId: courtCaseId ? String(courtCaseId) : undefined,
        userId: userId ? String(userId) : req.user?.id
      }
    });

    return res.status(201).json({ success: true, event });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create event', error: error.message });
  }
});

// DELETE /api/calendar/events/:id
router.delete('/calendar/events/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    await prisma.calendarEvent.delete({ where: { id } });
    return res.json({ success: true, message: 'Event removed' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to delete event' });
  }
});

export default router;
