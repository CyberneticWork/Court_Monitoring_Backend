import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../lib/auth';
import { addTimelineEvent } from '../lib/audit';

const router = Router();
router.use(authenticate);

// GET /api/matters/:id/communications
router.get('/matters/:id/communications', async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.id);
    const communications = await prisma.communication.findMany({
      where: { matterId },
      include: {
        recordedBy: { select: { id: true, fullName: true } },
        client: { select: { id: true, name: true } }
      },
      orderBy: { communicationDate: 'desc' }
    });
    return res.json({ success: true, communications });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch communications' });
  }
});

// POST /api/matters/:id/communications
router.post('/matters/:id/communications', async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.id);
    const { type, direction, subject, content, contactPerson, communicationDate, clientId } = req.body;
    if (!subject || !content) {
      return res.status(400).json({ success: false, message: 'Subject and content are required' });
    }

    const comm = await prisma.communication.create({
      data: {
        matterId,
        clientId: clientId ? String(clientId) : undefined,
        type: type || 'PHONE_CALL',
        direction: direction || 'OUTGOING',
        subject,
        content,
        contactPerson,
        communicationDate: communicationDate ? new Date(communicationDate) : new Date(),
        recordedById: req.user!.id
      },
      include: { recordedBy: { select: { id: true, fullName: true } } }
    });

    await addTimelineEvent({
      matterId,
      title: `Communication Logged: ${subject}`,
      description: `${type} (${direction}): ${content.slice(0, 100)}...`,
      eventType: 'COMMUNICATION',
      createdById: req.user?.id
    });

    return res.status(201).json({ success: true, communication: comm });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record communication' });
  }
});

export default router;
