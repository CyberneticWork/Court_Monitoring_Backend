import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';
import { logAudit, addTimelineEvent } from '../lib/audit';

const router = Router();
router.use(authenticate);

// Helper for next Invoice Number (e.g. INV-2026-0002)
const generateInvoiceNumber = async (): Promise<string> => {
  const currentYear = new Date().getFullYear();
  const count = await prisma.invoice.count();
  const padded = String(count + 1).padStart(4, '0');
  return `INV-${currentYear}-${padded}`;
};

// Helper for next Payment Number (e.g. PAY-2026-0002)
const generatePaymentNumber = async (): Promise<string> => {
  const currentYear = new Date().getFullYear();
  const count = await prisma.payment.count();
  const padded = String(count + 1).padStart(4, '0');
  return `PAY-${currentYear}-${padded}`;
};

// Helper for next Receipt Number (e.g. REC-2026-0002)
const generateReceiptNumber = async (): Promise<string> => {
  const currentYear = new Date().getFullYear();
  const count = await prisma.receipt.count();
  const padded = String(count + 1).padStart(4, '0');
  return `REC-${currentYear}-${padded}`;
};

// Helper to convert number to words (simple LKR currency converter)
const convertAmountToWords = (amount: number): string => {
  return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} Sri Lankan Rupees Only`;
};

// ---------------- FEES & EXPENSES ----------------

// GET /api/matters/:id/fees
router.get('/matters/:id/fees', requirePermission('FINANCE_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.id);
    const fees = await prisma.fee.findMany({
      where: { matterId },
      include: { attorney: { select: { id: true, fullName: true } } },
      orderBy: { date: 'desc' }
    });
    return res.json({ success: true, fees });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch fees' });
  }
});

// POST /api/matters/:id/fees
router.post('/matters/:id/fees', requirePermission('FINANCE_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.id);
    const { title, feeType, amount, ratePerHour, hoursSpent, date, attorneyId } = req.body;
    if (!title || !amount) {
      return res.status(400).json({ success: false, message: 'Title and amount are required' });
    }

    const fee = await prisma.fee.create({
      data: {
        matterId,
        title,
        feeType: feeType || 'APPEARANCE_FEE',
        amount: Number(amount),
        ratePerHour: ratePerHour ? Number(ratePerHour) : null,
        hoursSpent: hoursSpent ? Number(hoursSpent) : null,
        date: date ? new Date(date) : new Date(),
        attorneyId: attorneyId ? String(attorneyId) : req.user!.id,
      },
      include: { attorney: { select: { id: true, fullName: true } } }
    });

    return res.status(201).json({ success: true, fee });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record fee', error: error.message });
  }
});

// GET /api/matters/:id/expenses
router.get('/matters/:id/expenses', requirePermission('FINANCE_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.id);
    const expenses = await prisma.expense.findMany({
      where: { matterId },
      orderBy: { date: 'desc' }
    });
    return res.json({ success: true, expenses });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch expenses' });
  }
});

// POST /api/matters/:id/expenses
router.post('/matters/:id/expenses', requirePermission('FINANCE_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.id);
    const { title, category, amount, receiptRef, date, paidBy, isBillable } = req.body;
    if (!title || !amount || !category) {
      return res.status(400).json({ success: false, message: 'Title, category, and amount are required' });
    }

    const expense = await prisma.expense.create({
      data: {
        matterId,
        title,
        category,
        amount: Number(amount),
        receiptRef,
        date: date ? new Date(date) : new Date(),
        paidBy: paidBy || 'Chambers Petty Cash',
        isBillable: isBillable !== false,
      }
    });

    return res.status(201).json({ success: true, expense });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record expense', error: error.message });
  }
});

// ---------------- INVOICES ----------------

// GET /api/invoices
router.get('/invoices', requirePermission('FINANCE_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const { status, clientId, matterId } = req.query;
    const where: any = {};
    if (status) where.status = String(status);
    if (clientId) where.clientId = String(clientId);
    if (matterId) where.matterId = String(matterId);

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        client: { select: { id: true, name: true, clientNumber: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
        items: true,
        payments: true
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.json({ success: true, invoices });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch invoices' });
  }
});

// GET /api/invoices/:id
router.get('/invoices/:id', requirePermission('FINANCE_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        client: true,
        matter: { include: { leadAttorney: true } },
        items: {
          include: { fee: true, expense: true }
        },
        payments: {
          include: { receipt: true, recordedBy: { select: { id: true, fullName: true } } }
        },
        createdBy: { select: { id: true, fullName: true } }
      }
    });
    if (!invoice) return res.status(404).json({ success: false, message: 'Invoice not found' });
    return res.json({ success: true, invoice });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch invoice' });
  }
});

// POST /api/invoices
router.post('/invoices', requirePermission('FINANCE_CREATE'), async (req: AuthRequest, res: Response) => {
  try {
    const { matterId, clientId, issueDate, dueDate, items, taxAmount, discountAmount, notes, terms } = req.body;

    if (!matterId || !clientId || !items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Matter, Client and at least one item are required' });
    }

    const invoiceNumber = await generateInvoiceNumber();

    let subtotal = 0;
    const mappedItems = items.map((item: any) => {
      const qty = Number(item.quantity) || 1;
      const price = Number(item.unitPrice) || 0;
      const amt = Number(item.amount) || qty * price;
      subtotal += amt;
      return {
        description: item.description,
        itemType: item.itemType || 'FEE',
        quantity: qty,
        unitPrice: price,
        amount: amt,
        feeId: item.feeId ? String(item.feeId) : null,
        expenseId: item.expenseId ? String(item.expenseId) : null
      };
    });

    const tax = Number(taxAmount) || 0;
    const discount = Number(discountAmount) || 0;
    const totalAmount = subtotal + tax - discount;
    const balanceDue = totalAmount;

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber,
        matterId: String(matterId),
        clientId: String(clientId),
        issueDate: issueDate ? new Date(issueDate) : new Date(),
        dueDate: dueDate ? new Date(dueDate) : new Date(Date.now() + 86400000 * 14),
        subtotal,
        taxAmount: tax,
        discountAmount: discount,
        totalAmount,
        paidAmount: 0,
        balanceDue,
        status: 'ISSUED',
        notes,
        terms: terms || 'Payment due upon presentation. Direct bank transfer to Chambers account.',
        createdById: req.user!.id,
        items: {
          create: mappedItems
        }
      },
      include: { client: true, matter: true, items: true }
    });

    // Mark fees and expenses as billed
    for (const item of mappedItems) {
      if (item.feeId) {
        await prisma.fee.update({ where: { id: item.feeId }, data: { isBilled: true, invoiceId: invoice.id } }).catch(() => {});
      }
      if (item.expenseId) {
        await prisma.expense.update({ where: { id: item.expenseId }, data: { isBilled: true, invoiceId: invoice.id } }).catch(() => {});
      }
    }

    await addTimelineEvent({
      matterId: String(matterId),
      title: `Invoice Generated: ${invoice.invoiceNumber}`,
      description: `Amount: LKR ${totalAmount.toLocaleString()} (Due: ${new Date(invoice.dueDate).toLocaleDateString()})`,
      eventType: 'INVOICE_GENERATED',
      createdById: req.user?.id
    });

    await logAudit({
      userId: req.user?.id,
      action: 'CREATE',
      entityType: 'INVOICE',
      entityId: invoice.id,
      matterId: String(matterId),
      details: `Generated invoice ${invoice.invoiceNumber} for LKR ${totalAmount}`
    });

    return res.status(201).json({ success: true, invoice });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to create invoice', error: error.message });
  }
});

// PATCH /api/invoices/:id/status
router.patch('/invoices/:id/status', requirePermission('FINANCE_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status } = req.body;
    const invoice = await prisma.invoice.update({
      where: { id },
      data: { status }
    });
    return res.json({ success: true, invoice });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update invoice status' });
  }
});

// ---------------- PAYMENTS & RECEIPTS ----------------

// POST /api/invoices/:id/payments
router.post('/invoices/:id/payments', requirePermission('FINANCE_UPDATE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { amount, paymentDate, paymentMethod, transactionRef, notes } = req.body;
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid payment amount is required' });
    }

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: { client: true, matter: true }
    });

    if (!invoice) return res.status(404).json({ success: false, message: 'Invoice not found' });

    const paymentNumber = await generatePaymentNumber();
    const receiptNumber = await generateReceiptNumber();

    const payment = await prisma.payment.create({
      data: {
        paymentNumber,
        invoiceId: invoice.id,
        matterId: invoice.matterId,
        clientId: invoice.clientId,
        amount: numAmount,
        paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
        paymentMethod: paymentMethod || 'BANK_TRANSFER',
        transactionRef,
        notes,
        recordedById: req.user!.id,
        receipt: {
          create: {
            receiptNumber,
            receiptDate: paymentDate ? new Date(paymentDate) : new Date(),
            clientName: invoice.client.name,
            amount: numAmount,
            amountInWords: convertAmountToWords(numAmount),
            paymentMethod: paymentMethod || 'BANK_TRANSFER',
            issuedById: req.user!.id
          }
        }
      },
      include: { receipt: true }
    });

    // Update Invoice Paid Amount & Balance
    const newPaid = Number(invoice.paidAmount) + numAmount;
    const newBalance = Math.max(0, Number(invoice.totalAmount) - newPaid);
    const newStatus = newBalance <= 0 ? 'PAID' : 'PARTIALLY_PAID';

    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        paidAmount: newPaid,
        balanceDue: newBalance,
        status: newStatus
      }
    });

    await addTimelineEvent({
      matterId: invoice.matterId,
      title: `Payment Received: LKR ${numAmount.toLocaleString()}`,
      description: `Payment ${paymentNumber} on ${invoice.invoiceNumber}. Receipt ${receiptNumber} generated.`,
      eventType: 'PAYMENT_RECEIVED',
      createdById: req.user?.id
    });

    await logAudit({
      userId: req.user?.id,
      action: 'PAYMENT_RECORD',
      entityType: 'PAYMENT',
      entityId: payment.id,
      matterId: invoice.matterId,
      details: `Recorded payment of LKR ${numAmount} against invoice ${invoice.invoiceNumber}`
    });

    return res.status(201).json({ success: true, payment, newBalance, invoiceStatus: newStatus });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record payment', error: error.message });
  }
});

// GET /api/payments
router.get('/payments', requirePermission('FINANCE_VIEW'), async (req: AuthRequest, res: Response) => {
  try {
    const payments = await prisma.payment.findMany({
      include: {
        client: { select: { id: true, name: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
        invoice: { select: { id: true, invoiceNumber: true, totalAmount: true } },
        receipt: true,
        recordedBy: { select: { id: true, fullName: true } }
      },
      orderBy: { paymentDate: 'desc' }
    });
    return res.json({ success: true, payments });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch payments' });
  }
});

export default router;
