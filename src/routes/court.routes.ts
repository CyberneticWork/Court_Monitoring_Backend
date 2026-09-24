import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';
import { logAudit, addTimelineEvent } from '../lib/audit';

const router = Router();
router.use(authenticate);

// ---------------- COURTS MASTER DATA ----------------

// GET /api/courts
router.get('/courts', async (req: AuthRequest, res: Response) => {
  try {
    const courts = await prisma.court.findMany({
      include: {
        _count: { select: { courtCases: true } }
      },
      orderBy: { name: 'asc' }
    });
    return res.json({ success: true, courts });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch courts' });
  }
});

// POST /api/courts
router.post('/courts', requirePermission('SYSTEM_CONFIG'), async (req: AuthRequest, res: Response) => {
  try {
    const { name, location, jurisdiction, courtroomNo, judgeName, contactNumber, notes } = req.body;
    if (!name || !location || !jurisdiction) {
      return res.status(400).json({ success: false, message: 'Name, location, and jurisdiction are required' });
    }
    const court = await prisma.court.create({
      data: { name, location, jurisdiction, courtroomNo, judgeName, contactNumber, notes }
    });
    return res.status(201).json({ success: true, court });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create court', error: error.message });
  }
});

// ---------------- COURT CASES ----------------

// GET /api/court-cases
router.get('/court-cases', async (req: AuthRequest, res: Response) => {
  try {
    const { matterId, courtId, status } = req.query;
    const where: any = {};
    if (matterId) where.matterId = String(matterId);
    if (courtId) where.courtId = String(courtId);
    if (status) where.status = String(status);

    const courtCases = await prisma.courtCase.findMany({
      where,
      include: {
        court: true,
        matter: { select: { id: true, matterNumber: true, title: true, client: true } },
        hearings: {
          orderBy: { hearingDate: 'desc' }
        },
        _count: { select: { hearings: true, tasks: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.json({ success: true, courtCases });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch court cases' });
  }
});

// POST /api/court-cases
router.post('/court-cases', requirePermission('MATTER_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const {
      matterId,
      courtId,
      officialCaseNumber,
      caseType,
      clientRole,
      plaintiff,
      defendant,
      opposingParty,
      opposingCounsel,
      filingDate,
      currentStage,
      assignedAttorneyId,
      notes
    } = req.body;

    if (!matterId || !courtId || !officialCaseNumber || !caseType || !clientRole) {
      return res.status(400).json({ success: false, message: 'Matter, Court, Case number, Case type, and Client role are required' });
    }

    const courtCase = await prisma.courtCase.create({
      data: {
        matterId: String(matterId),
        courtId: String(courtId),
        officialCaseNumber,
        caseType,
        clientRole,
        plaintiff,
        defendant,
        opposingParty,
        opposingCounsel,
        filingDate: filingDate ? new Date(filingDate) : null,
        currentStage: currentStage || 'TRIAL',
        assignedAttorneyId: assignedAttorneyId ? String(assignedAttorneyId) : undefined,
        notes,
        status: 'ACTIVE'
      },
      include: { court: true, matter: true }
    });

    await addTimelineEvent({
      matterId: String(matterId),
      title: `Court Case Registered: ${officialCaseNumber}`,
      description: `Filed in ${courtCase.court.name} (${caseType})`,
      eventType: 'COURT_HEARING',
      createdById: req.user?.id
    });

    return res.status(201).json({ success: true, courtCase });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create court case', error: error.message });
  }
});

// GET /api/court-cases/:id
router.get('/court-cases/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const courtCase = await prisma.courtCase.findUnique({
      where: { id },
      include: {
        court: true,
        matter: { include: { client: true, leadAttorney: true } },
        hearings: {
          orderBy: { hearingDate: 'desc' }
        },
        tasks: {
          include: { assignedTo: { select: { id: true, fullName: true } } }
        }
      }
    });
    if (!courtCase) return res.status(404).json({ success: false, message: 'Court case not found' });
    return res.json({ success: true, courtCase });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch court case' });
  }
});

// ---------------- HEARINGS & OUTCOME TRACKER ----------------

// GET /api/hearings
router.get('/hearings', async (req: AuthRequest, res: Response) => {
  try {
    const { courtCaseId, status, fromDate, toDate } = req.query;
    const where: any = {};
    if (courtCaseId) where.courtCaseId = String(courtCaseId);
    if (status) where.status = String(status);
    if (fromDate || toDate) {
      where.hearingDate = {};
      if (fromDate) where.hearingDate.gte = new Date(String(fromDate));
      if (toDate) where.hearingDate.lte = new Date(String(toDate));
    }

    const hearings = await prisma.hearing.findMany({
      where,
      include: {
        courtCase: {
          include: {
            court: true,
            matter: { select: { id: true, matterNumber: true, title: true, client: true } }
          }
        },
        tasks: true
      },
      orderBy: { hearingDate: 'asc' }
    });

    return res.json({ success: true, hearings });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch hearings' });
  }
});

// POST /api/hearings (Schedule a Hearing)
router.post('/hearings', requirePermission('HEARING_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const {
      courtCaseId,
      hearingDate,
      hearingTime,
      purpose,
      appearingAttorneyId,
      courtroom,
      judgeName
    } = req.body;

    if (!courtCaseId || !hearingDate || !purpose) {
      return res.status(400).json({ success: false, message: 'Court case, hearing date and purpose are required' });
    }

    const courtCase = await prisma.courtCase.findUnique({
      where: { id: String(courtCaseId) },
      include: { court: true, matter: true }
    });

    if (!courtCase) return res.status(404).json({ success: false, message: 'Court case not found' });

    const hearing = await prisma.hearing.create({
      data: {
        courtCaseId: String(courtCaseId),
        hearingDate: new Date(hearingDate),
        hearingTime,
        purpose,
        appearingAttorneyId: appearingAttorneyId ? String(appearingAttorneyId) : courtCase.assignedAttorneyId || courtCase.matter.leadAttorneyId,
        courtroom: courtroom || courtCase.court.courtroomNo,
        judgeName: judgeName || courtCase.court.judgeName,
        status: 'SCHEDULED'
      },
      include: { courtCase: { include: { court: true, matter: true } } }
    });

    // Create Calendar Event for Hearing
    await prisma.calendarEvent.create({
      data: {
        title: `Hearing: ${courtCase.officialCaseNumber} (${purpose})`,
        eventType: 'COURT_HEARING',
        startDate: new Date(hearingDate),
        location: `${courtCase.court.name} - ${hearing.courtroom || 'Main Hall'}`,
        description: `Hearing purpose: ${purpose}`,
        matterId: courtCase.matterId,
        courtCaseId: courtCase.id,
        hearingId: hearing.id,
        userId: hearing.appearingAttorneyId
      }
    });

    await addTimelineEvent({
      matterId: courtCase.matterId,
      title: `Hearing Scheduled: ${new Date(hearingDate).toLocaleDateString()} (${purpose})`,
      description: `Case: ${courtCase.officialCaseNumber} at ${courtCase.court.name}`,
      eventType: 'COURT_HEARING',
      createdById: req.user?.id
    });

    return res.status(201).json({ success: true, hearing });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to schedule hearing', error: error.message });
  }
});

// POST /api/hearings/:id/outcome
router.post('/hearings/:id/outcome', requirePermission('HEARING_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const {
      outcomeSummary,
      courtDirections,
      clientActionsRequired,
      staffActionsRequired,
      nextHearingDate,
      nextHearingPurpose,
      createFollowUpTasks,
      followUpTaskAssigneeId,
      followUpTaskDueDate
    } = req.body;

    const hearing = await prisma.hearing.findUnique({
      where: { id },
      include: {
        courtCase: {
          include: { court: true, matter: true }
        }
      }
    });

    if (!hearing) return res.status(404).json({ success: false, message: 'Hearing not found' });

    // Update hearing record with outcome
    const updatedHearing = await prisma.hearing.update({
      where: { id },
      data: {
        outcomeSummary,
        courtDirections,
        clientActionsRequired,
        staffActionsRequired,
        nextHearingDate: nextHearingDate ? new Date(nextHearingDate) : null,
        nextHearingPurpose,
        status: 'COMPLETED'
      }
    });

    const matterId = hearing.courtCase.matterId;
    const courtCaseId = hearing.courtCaseId;

    // Add Timeline Event
    await addTimelineEvent({
      matterId,
      title: `Hearing Outcome Recorded: ${hearing.courtCase.officialCaseNumber}`,
      description: outcomeSummary || `Court directions: ${courtDirections || 'None'}`,
      eventType: 'COURT_HEARING',
      createdById: req.user?.id
    });

    // Auto-create Follow-up Task
    if (createFollowUpTasks || staffActionsRequired || clientActionsRequired) {
      const taskTitle = staffActionsRequired 
        ? `Hearing Follow-up: ${staffActionsRequired.slice(0, 80)}`
        : `Hearing Action Items for ${hearing.courtCase.officialCaseNumber}`;

      await prisma.task.create({
        data: {
          matterId,
          courtCaseId,
          hearingId: hearing.id,
          title: taskTitle,
          description: `Court Directions: ${courtDirections || 'N/A'}\n\nStaff Actions: ${staffActionsRequired || 'N/A'}\n\nClient Actions: ${clientActionsRequired || 'N/A'}`,
          priority: 'HIGH',
          status: 'PENDING',
          assignedToId: followUpTaskAssigneeId ? String(followUpTaskAssigneeId) : hearing.courtCase.matter.leadAttorneyId,
          createdById: req.user?.id || hearing.courtCase.matter.leadAttorneyId,
          dueDate: followUpTaskDueDate ? new Date(followUpTaskDueDate) : (nextHearingDate ? new Date(new Date(nextHearingDate).getTime() - 86400000 * 3) : new Date(Date.now() + 86400000 * 7))
        }
      });
    }

    // Auto-schedule Next Hearing if date given
    let nextHearing = null;
    if (nextHearingDate) {
      nextHearing = await prisma.hearing.create({
        data: {
          courtCaseId,
          hearingDate: new Date(nextHearingDate),
          purpose: nextHearingPurpose || 'NEXT_DATE',
          appearingAttorneyId: hearing.appearingAttorneyId,
          courtroom: hearing.courtroom,
          judgeName: hearing.judgeName,
          status: 'SCHEDULED'
        }
      });

      // Calendar event for next hearing
      await prisma.calendarEvent.create({
        data: {
          title: `Next Hearing: ${hearing.courtCase.officialCaseNumber} (${nextHearingPurpose || 'Continuation'})`,
          eventType: 'COURT_HEARING',
          startDate: new Date(nextHearingDate),
          location: `${hearing.courtCase.court.name} - ${hearing.courtroom || 'Courtroom'}`,
          description: `Scheduled continuation from previous hearing outcome.`,
          matterId,
          courtCaseId,
          hearingId: nextHearing.id,
          userId: hearing.appearingAttorneyId
        }
      });
    }

    await logAudit({
      userId: req.user?.id,
      action: 'HEARING_OUTCOME',
      entityType: 'HEARING',
      entityId: hearing.id,
      matterId,
      details: `Recorded hearing outcome for case ${hearing.courtCase.officialCaseNumber}`
    });

    return res.json({
      success: true,
      hearing: updatedHearing,
      nextHearing,
      message: 'Hearing outcome recorded and workflow updated.'
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record hearing outcome', error: error.message });
  }
});

export default router;
