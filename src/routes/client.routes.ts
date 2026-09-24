import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';
import { logAudit } from '../lib/audit';

const router = Router();
router.use(authenticate);

// Helper for generating next Client Number (e.g. CLI-2026-0005)
const generateClientNumber = async (): Promise<string> => {
  const currentYear = new Date().getFullYear();
  const count = await prisma.client.count();
  const padded = String(count + 1).padStart(4, '0');
  return `CLI-${currentYear}-${padded}`;
};

// GET /api/clients
router.get('/clients', requirePermission('CLIENT_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const { search, type, status } = req.query;

    const where: any = {};
    if (type) where.type = String(type);
    if (status) where.status = String(status);
    if (search) {
      where.OR = [
        { name: { contains: String(search) } },
        { clientNumber: { contains: String(search) } },
        { nicOrPassport: { contains: String(search) } },
        { phone: { contains: String(search) } },
        { email: { contains: String(search) } },
        { companyName: { contains: String(search) } },
      ];
    }

    const clients = await prisma.client.findMany({
      where,
      include: {
        contacts: true,
        _count: {
          select: { matters: true, appointments: true, invoices: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return res.json({ success: true, clients });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch clients', error: error.message });
  }
});

// POST /api/clients
router.post('/clients', requirePermission('CLIENT_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const {
      type,
      name,
      nicOrPassport,
      phone,
      email,
      address,
      city,
      companyName,
      companyRegNo,
      contactPerson,
      preferredContactMethod,
      notes,
      contacts
    } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: 'Client name and phone number are required' });
    }

    // Duplicate Check
    if (nicOrPassport || phone || email) {
      const duplicate = await prisma.client.findFirst({
        where: {
          OR: [
            ...(nicOrPassport ? [{ nicOrPassport }] : []),
            { phone },
            ...(email ? [{ email }] : [])
          ]
        }
      });
      if (duplicate && req.query.force !== 'true') {
        return res.status(409).json({
          success: false,
          isDuplicate: true,
          duplicateClient: duplicate,
          message: `A client with matching NIC/Passport, phone or email already exists (${duplicate.name} - ${duplicate.clientNumber}). Pass force=true to proceed.`
        });
      }
    }

    const clientNumber = await generateClientNumber();

    const client = await prisma.client.create({
      data: {
        clientNumber,
        type: type || 'INDIVIDUAL',
        name,
        nicOrPassport,
        phone,
        email,
        address,
        city,
        companyName,
        companyRegNo,
        contactPerson,
        preferredContactMethod: preferredContactMethod || 'PHONE',
        notes,
        status: 'ACTIVE',
        contacts: contacts && Array.isArray(contacts) ? {
          create: contacts.map((c: any) => ({
            name: c.name,
            designation: c.designation,
            phone: c.phone,
            email: c.email,
            isPrimary: !!c.isPrimary,
            notes: c.notes
          }))
        } : undefined
      },
      include: { contacts: true }
    });

    await logAudit({
      userId: req.user?.id,
      action: 'CREATE',
      entityType: 'CLIENT',
      entityId: client.id,
      details: `Registered new client: ${client.name} (${client.clientNumber})`
    });

    return res.status(201).json({ success: true, client });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create client', error: error.message });
  }
});

// GET /api/clients/:id
router.get('/clients/:id', requirePermission('CLIENT_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const client = await prisma.client.findUnique({
      where: { id },
      include: {
        contacts: true,
        matters: {
          include: {
            leadAttorney: { select: { id: true, fullName: true } },
            courtCases: true,
          },
          orderBy: { createdAt: 'desc' }
        },
        appointments: {
          include: {
            attorney: { select: { id: true, fullName: true } }
          },
          orderBy: { appointmentDate: 'desc' }
        },
        invoices: {
          orderBy: { createdAt: 'desc' }
        },
        communications: {
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });
    return res.json({ success: true, client });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch client details' });
  }
});

// PUT /api/clients/:id
router.put('/clients/:id', requirePermission('CLIENT_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const {
      type,
      name,
      nicOrPassport,
      phone,
      email,
      address,
      city,
      companyName,
      companyRegNo,
      contactPerson,
      preferredContactMethod,
      notes,
      status
    } = req.body;

    const client = await prisma.client.update({
      where: { id },
      data: {
        type,
        name,
        nicOrPassport,
        phone,
        email,
        address,
        city,
        companyName,
        companyRegNo,
        contactPerson,
        preferredContactMethod,
        notes,
        status
      },
      include: { contacts: true }
    });

    await logAudit({
      userId: req.user?.id,
      action: 'UPDATE',
      entityType: 'CLIENT',
      entityId: client.id,
      details: `Updated client details for ${client.name} (${client.clientNumber})`
    });

    return res.json({ success: true, client });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update client' });
  }
});

// DELETE /api/clients/:id
router.delete('/clients/:id', requirePermission('CLIENT_DELETE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const matterCount = await prisma.matter.count({ where: { clientId: id } });
    if (matterCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete client because they have ${matterCount} active/archived matters. Archive or deactivate client instead.`
      });
    }

    await prisma.client.delete({ where: { id } });
    return res.json({ success: true, message: 'Client deleted successfully' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to delete client' });
  }
});

// GET /api/clients/:id/financial-summary
router.get('/clients/:id/financial-summary', requirePermission('FINANCE_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const invoices = await prisma.invoice.findMany({
      where: { clientId: id }
    });

    const totalBilled = invoices.reduce((acc, inv) => acc + Number(inv.totalAmount), 0);
    const totalPaid = invoices.reduce((acc, inv) => acc + Number(inv.paidAmount), 0);
    const outstanding = invoices.reduce((acc, inv) => acc + Number(inv.balanceDue), 0);

    return res.json({
      success: true,
      summary: {
        totalInvoices: invoices.length,
        totalBilled,
        totalPaid,
        outstandingBalance: outstanding
      }
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch client financial summary' });
  }
});

// ---------------- APPOINTMENTS ----------------

const generateAppointmentNumber = async (): Promise<string> => {
  const currentYear = new Date().getFullYear();
  const count = await prisma.appointment.count();
  const padded = String(count + 1).padStart(4, '0');
  return `APT-${currentYear}-${padded}`;
};

// GET /api/appointments
router.get('/appointments', async (req: AuthRequest, res: Response) => {
  try {
    const { attorneyId, status, date } = req.query;
    const where: any = {};
    if (attorneyId) where.attorneyId = String(attorneyId);
    if (status) where.status = String(status);
    if (date) {
      const d = new Date(String(date));
      const nextD = new Date(d.getTime() + 86400000);
      where.appointmentDate = { gte: d, lt: nextD };
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: {
        client: true,
        attorney: { select: { id: true, fullName: true, email: true } }
      },
      orderBy: { appointmentDate: 'asc' }
    });

    return res.json({ success: true, appointments });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch appointments' });
  }
});

// POST /api/appointments
router.post('/appointments', async (req: AuthRequest, res: Response) => {
  try {
    const {
      clientId,
      clientName,
      clientPhone,
      clientEmail,
      attorneyId,
      appointmentDate,
      appointmentTime,
      durationMinutes,
      purpose,
      type,
      notes
    } = req.body;

    if (!attorneyId || !appointmentDate || !appointmentTime || !purpose) {
      return res.status(400).json({ success: false, message: 'Attorney, date, time and purpose are required' });
    }

    const appointmentNumber = await generateAppointmentNumber();

    let cName = clientName;
    let cPhone = clientPhone;
    let cEmail = clientEmail;

    if (clientId) {
      const client = await prisma.client.findUnique({ where: { id: String(clientId) } });
      if (client) {
        cName = client.name;
        cPhone = client.phone;
        cEmail = client.email || undefined;
      }
    }

    const appointment = await prisma.appointment.create({
      data: {
        appointmentNumber,
        clientId: clientId ? String(clientId) : undefined,
        clientName: cName,
        clientPhone: cPhone,
        clientEmail: cEmail,
        attorneyId: String(attorneyId),
        appointmentDate: new Date(appointmentDate),
        appointmentTime,
        durationMinutes: Number(durationMinutes) || 30,
        purpose,
        type: type || 'INITIAL_CONSULTATION',
        status: 'SCHEDULED',
        notes
      },
      include: {
        client: true,
        attorney: { select: { id: true, fullName: true } }
      }
    });

    // Create Calendar Event
    await prisma.calendarEvent.create({
      data: {
        title: `Consultation: ${cName}`,
        eventType: 'APPOINTMENT',
        startDate: new Date(appointmentDate),
        location: 'Chambers Consultation Room',
        description: purpose,
        appointmentId: appointment.id,
        userId: String(attorneyId)
      }
    });

    await logAudit({
      userId: req.user?.id,
      action: 'CREATE',
      entityType: 'APPOINTMENT',
      entityId: appointment.id,
      details: `Scheduled consultation ${appointment.appointmentNumber} with ${cName}`
    });

    return res.status(201).json({ success: true, appointment });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create appointment', error: error.message });
  }
});

// PUT /api/appointments/:id
router.put('/appointments/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { appointmentDate, appointmentTime, durationMinutes, purpose, type, status, notes, cancellationReason } = req.body;
    const appointment = await prisma.appointment.update({
      where: { id },
      data: {
        appointmentDate: appointmentDate ? new Date(appointmentDate) : undefined,
        appointmentTime,
        durationMinutes: durationMinutes ? Number(durationMinutes) : undefined,
        purpose,
        type,
        status,
        notes,
        cancellationReason
      },
      include: {
        client: true,
        attorney: { select: { id: true, fullName: true } }
      }
    });
    return res.json({ success: true, appointment });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update appointment' });
  }
});

// PATCH /api/appointments/:id/status
router.patch('/appointments/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status, cancellationReason } = req.body;
    const appointment = await prisma.appointment.update({
      where: { id },
      data: { status, cancellationReason }
    });
    return res.json({ success: true, appointment });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update appointment status' });
  }
});

export default router;
