import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';
import { logAudit, addTimelineEvent } from '../lib/audit';

const router = Router();
router.use(authenticate);

// Helper for generating next Matter ID (e.g. MAT-2026-0001)
const generateMatterNumber = async (): Promise<string> => {
  const currentYear = new Date().getFullYear();
  const count = await prisma.matter.count();
  const padded = String(count + 1).padStart(4, '0');
  return `MAT-${currentYear}-${padded}`;
};

// GET /api/matters
router.get('/matters', requirePermission('MATTER_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const { status, stage, category, priority, attorneyId, search } = req.query;

    const where: any = {};
    if (status) where.status = String(status);
    if (stage) where.stage = String(stage);
    if (category) where.category = String(category);
    if (priority) where.priority = String(priority);
    if (attorneyId) {
      where.OR = [
        { leadAttorneyId: String(attorneyId) },
        { juniorAttorneyId: String(attorneyId) },
        { staff: { some: { userId: String(attorneyId) } } }
      ];
    }
    if (search) {
      where.OR = [
        { matterNumber: { contains: String(search) } },
        { title: { contains: String(search) } },
        { client: { name: { contains: String(search) } } },
        { opposingParty: { contains: String(search) } },
        { officialCaseNumber: { contains: String(search) } }
      ];
    }

    const matters = await prisma.matter.findMany({
      where,
      include: {
        client: { select: { id: true, name: true, clientNumber: true, phone: true, email: true } },
        leadAttorney: { select: { id: true, fullName: true } },
        juniorAttorney: { select: { id: true, fullName: true } },
        courtCases: {
          select: { id: true, officialCaseNumber: true, caseType: true, currentStage: true, status: true }
        },
        _count: {
          select: { documents: true, physicalDocuments: true, tasks: true, invoices: true }
        }
      },
      orderBy: { updatedAt: 'desc' }
    });

    return res.json({ success: true, matters });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch matters', error: error.message });
  }
});

// POST /api/matters (Matter Intake)
router.post('/matters', requirePermission('MATTER_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const {
      title,
      category,
      description,
      clientId,
      leadAttorneyId,
      juniorAttorneyId,
      secretaryId,
      priority,
      clientRole,
      opposingParty,
      opposingCounsel,
      courtJurisdiction,
      officialCaseNumber,
      feeArrangement,
      agreedFee,
      notes
    } = req.body;

    if (!title || !category || !clientId || !leadAttorneyId) {
      return res.status(400).json({ success: false, message: 'Title, category, client and lead attorney are required' });
    }

    const matterNumber = await generateMatterNumber();

    const matter = await prisma.matter.create({
      data: {
        matterNumber,
        title,
        category,
        description,
        clientId,
        leadAttorneyId,
        juniorAttorneyId: juniorAttorneyId || undefined,
        secretaryId: secretaryId || undefined,
        stage: 'INTAKE',
        status: 'ACTIVE',
        priority: priority || 'MEDIUM',
        clientRole: clientRole || 'PLAINTIFF',
        opposingParty,
        opposingCounsel,
        courtJurisdiction,
        officialCaseNumber,
        feeArrangement: feeArrangement || 'FIXED',
        agreedFee: agreedFee ? Number(agreedFee) : null,
        notes,
      },
      include: {
        client: true,
        leadAttorney: { select: { id: true, fullName: true } },
        juniorAttorney: { select: { id: true, fullName: true } },
      }
    });

    // Add Lead Attorney to MatterStaff
    await prisma.matterStaff.create({
      data: {
        matterId: matter.id,
        userId: leadAttorneyId,
        roleInMatter: 'LEAD_COUNSEL'
      }
    });

    if (juniorAttorneyId) {
      await prisma.matterStaff.create({
        data: {
          matterId: matter.id,
          userId: juniorAttorneyId,
          roleInMatter: 'JUNIOR'
        }
      });
    }

    // Add Initial Timeline Event
    await addTimelineEvent({
      matterId: matter.id,
      title: 'Matter Intake Completed',
      description: `Matter ${matter.matterNumber} opened for client ${matter.client.name}. Assigned to ${matter.leadAttorney.fullName}.`,
      eventType: 'INTAKE',
      createdById: req.user?.id
    });

    await logAudit({
      userId: req.user?.id,
      action: 'CREATE',
      entityType: 'MATTER',
      entityId: matter.id,
      matterId: matter.id,
      details: `Created matter ${matter.matterNumber} - ${matter.title}`
    });

    return res.status(201).json({ success: true, matter });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create matter', error: error.message });
  }
});

// GET /api/matters/:id (Full Consolidated Detail Screen)
router.get('/matters/:id', requirePermission('MATTER_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const matter = await prisma.matter.findUnique({
      where: { id },
      include: {
        client: true,
        leadAttorney: { select: { id: true, fullName: true, email: true, phone: true } },
        juniorAttorney: { select: { id: true, fullName: true, email: true, phone: true } },
        staff: {
          include: {
            user: { select: { id: true, fullName: true, role: true, email: true } }
          }
        },
        parties: true,
        courtCases: {
          include: {
            court: true,
            hearings: {
              orderBy: { hearingDate: 'desc' }
            }
          }
        },
        documents: {
          include: {
            uploadedBy: { select: { id: true, fullName: true } },
            versions: {
              include: { uploadedBy: { select: { id: true, fullName: true } } },
              orderBy: { versionNumber: 'desc' }
            }
          },
          orderBy: { createdAt: 'desc' }
        },
        physicalDocuments: {
          include: {
            receivedBy: { select: { id: true, fullName: true } }
          },
          orderBy: { receivedDate: 'desc' }
        },
        tasks: {
          include: {
            assignedTo: { select: { id: true, fullName: true } },
            createdBy: { select: { id: true, fullName: true } }
          },
          orderBy: { dueDate: 'asc' }
        },
        communications: {
          include: {
            recordedBy: { select: { id: true, fullName: true } }
          },
          orderBy: { communicationDate: 'desc' }
        },
        fees: {
          include: { attorney: { select: { id: true, fullName: true } } },
          orderBy: { date: 'desc' }
        },
        expenses: {
          orderBy: { date: 'desc' }
        },
        invoices: {
          include: {
            items: true,
            payments: true
          },
          orderBy: { createdAt: 'desc' }
        },
        payments: {
          include: { receipt: true },
          orderBy: { paymentDate: 'desc' }
        },
        timelineEvents: {
          orderBy: { eventDate: 'desc' }
        }
      }
    });

    if (!matter) return res.status(404).json({ success: false, message: 'Matter not found' });
    return res.json({ success: true, matter });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch matter details', error: error.message });
  }
});

// PUT /api/matters/:id
router.put('/matters/:id', requirePermission('MATTER_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const {
      title,
      category,
      description,
      stage,
      status,
      priority,
      clientRole,
      opposingParty,
      opposingCounsel,
      courtJurisdiction,
      officialCaseNumber,
      feeArrangement,
      agreedFee,
      notes,
      archiveLocation
    } = req.body;

    const matter = await prisma.matter.update({
      where: { id },
      data: {
        title,
        category,
        description,
        stage,
        status,
        priority,
        clientRole,
        opposingParty,
        opposingCounsel,
        courtJurisdiction,
        officialCaseNumber,
        feeArrangement,
        agreedFee: agreedFee !== undefined ? Number(agreedFee) : undefined,
        notes,
        archiveLocation,
        closedDate: status === 'CLOSED' || status === 'ARCHIVED' ? new Date() : undefined
      },
      include: { client: true, leadAttorney: true }
    });

    await logAudit({
      userId: req.user?.id,
      action: 'UPDATE',
      entityType: 'MATTER',
      entityId: matter.id,
      matterId: matter.id,
      details: `Updated details for matter ${matter.matterNumber}`
    });

    return res.json({ success: true, matter });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update matter' });
  }
});

// PATCH /api/matters/:id/status
router.patch('/matters/:id/status', requirePermission('MATTER_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status, stage, notes } = req.body;
    const matter = await prisma.matter.update({
      where: { id },
      data: {
        status,
        stage: stage || undefined,
        closedDate: status === 'CLOSED' || status === 'ARCHIVED' ? new Date() : undefined
      }
    });

    await addTimelineEvent({
      matterId: matter.id,
      title: `Matter Status Updated to ${status}`,
      description: notes || `Stage is now ${matter.stage}`,
      eventType: 'STATUS_CHANGE',
      createdById: req.user?.id
    });

    return res.json({ success: true, matter });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to change matter status' });
  }
});

// POST /api/matters/:id/assign-staff
router.post('/matters/:id/assign-staff', requirePermission('MATTER_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { userId, roleInMatter } = req.body;
    if (!userId || !roleInMatter) {
      return res.status(400).json({ success: false, message: 'User ID and Role in matter are required' });
    }

    const staff = await prisma.matterStaff.upsert({
      where: {
        matterId_userId: {
          matterId: id,
          userId: String(userId)
        }
      },
      update: { roleInMatter },
      create: {
        matterId: id,
        userId: String(userId),
        roleInMatter
      },
      include: { user: { select: { id: true, fullName: true, role: true } } }
    });

    await addTimelineEvent({
      matterId: id,
      title: `Staff Assigned: ${staff.user.fullName}`,
      description: `Assigned as ${roleInMatter}`,
      eventType: 'INTAKE',
      createdById: req.user?.id
    });

    return res.status(201).json({ success: true, staff });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to assign staff' });
  }
});

// POST /api/matters/:id/parties
router.post('/matters/:id/parties', requirePermission('MATTER_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { name, role, contactInfo, notes } = req.body;
    if (!name || !role) {
      return res.status(400).json({ success: false, message: 'Name and role are required' });
    }

    const party = await prisma.matterParty.create({
      data: {
        matterId: id,
        name,
        role,
        contactInfo,
        notes
      }
    });

    return res.status(201).json({ success: true, party });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to add party' });
  }
});

// GET /api/matters/:id/timeline
router.get('/matters/:id/timeline', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const timeline = await prisma.matterTimeline.findMany({
      where: { matterId: id },
      orderBy: { eventDate: 'desc' }
    });
    return res.json({ success: true, timeline });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch timeline' });
  }
});

export default router;
