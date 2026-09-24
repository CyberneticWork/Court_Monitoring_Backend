import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { prisma } from '../lib/prisma';
import { authenticate, requirePermission, AuthRequest } from '../lib/auth';
import { logAudit, addTimelineEvent } from '../lib/audit';

const router = Router();
router.use(authenticate);

// Multer Storage Configuration
const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, `${uniqueSuffix}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }
});

// ---------------- DIGITAL DOCUMENTS ----------------

// GET /api/matters/:matterId/documents
router.get('/matters/:matterId/documents', requirePermission('DOCUMENT_DOWNLOAD'), async (req: AuthRequest, res: Response) => {
  try {
    const matterId = String(req.params.matterId);
    const documents = await prisma.document.findMany({
      where: { matterId },
      include: {
        uploadedBy: { select: { id: true, fullName: true } },
        versions: {
          include: { uploadedBy: { select: { id: true, fullName: true } } },
          orderBy: { versionNumber: 'desc' }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.json({ success: true, documents });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch documents' });
  }
});

// POST /api/matters/:matterId/documents
router.post('/matters/:matterId/documents', requirePermission('DOCUMENT_UPLOAD'), upload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    const file = req.file;
    const { name, category, isConfidential, tags, notes } = req.body;
    const matterId = String(req.params.matterId);

    if (!file && !req.body.fileUrl) {
      return res.status(400).json({ success: false, message: 'File is required' });
    }

    const docName = name || (file ? file.originalname : 'Document');
    const fileUrl = file ? `/uploads/${file.filename}` : req.body.fileUrl;
    const originalFileName = file ? file.originalname : 'document.pdf';
    const fileSize = file ? file.size : 1024;
    const mimeType = file ? file.mimetype : 'application/pdf';

    const document = await prisma.document.create({
      data: {
        matterId,
        name: docName,
        originalFileName,
        fileUrl,
        fileSize,
        mimeType,
        category: category || 'EVIDENCE',
        isConfidential: isConfidential === 'true' || isConfidential === true,
        uploadedById: req.user!.id,
        currentVersion: 1,
        tags,
        notes,
      },
      include: { uploadedBy: { select: { id: true, fullName: true } } }
    });

    // Create Initial Version Record
    await prisma.documentVersion.create({
      data: {
        documentId: document.id,
        versionNumber: 1,
        fileUrl,
        fileSize,
        notes: notes || 'Initial version',
        uploadedById: req.user!.id
      }
    });

    await addTimelineEvent({
      matterId,
      title: `Document Uploaded: ${docName}`,
      description: `Category: ${category || 'Evidence'} (${(fileSize / (1024 * 1024)).toFixed(2)} MB)`,
      eventType: 'DOCUMENT_UPLOAD',
      createdById: req.user?.id
    });

    await logAudit({
      userId: req.user?.id,
      action: 'UPLOAD',
      entityType: 'DOCUMENT',
      entityId: document.id,
      matterId,
      details: `Uploaded document ${docName}`
    });

    return res.status(201).json({ success: true, document });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to upload document', error: error.message });
  }
});

// POST /api/documents/:id/versions
router.post('/documents/:id/versions', requirePermission('DOCUMENT_UPLOAD'), upload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const file = req.file;
    const { notes } = req.body;
    const document = await prisma.document.findUnique({
      where: { id }
    });

    if (!document) return res.status(404).json({ success: false, message: 'Document not found' });

    const newVersionNum = document.currentVersion + 1;
    const fileUrl = file ? `/uploads/${file.filename}` : document.fileUrl;
    const fileSize = file ? file.size : document.fileSize;

    const version = await prisma.documentVersion.create({
      data: {
        documentId: document.id,
        versionNumber: newVersionNum,
        fileUrl,
        fileSize,
        notes: notes || `Version ${newVersionNum}`,
        uploadedById: req.user!.id
      },
      include: { uploadedBy: { select: { id: true, fullName: true } } }
    });

    // Update main document pointer
    await prisma.document.update({
      where: { id: document.id },
      data: {
        currentVersion: newVersionNum,
        fileUrl,
        fileSize
      }
    });

    await addTimelineEvent({
      matterId: document.matterId,
      title: `New Version Uploaded: ${document.name} (v${newVersionNum})`,
      description: notes || 'Updated draft/copy uploaded',
      eventType: 'DOCUMENT_UPLOAD',
      createdById: req.user?.id
    });

    return res.status(201).json({ success: true, version });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to upload document version' });
  }
});

// DELETE /api/documents/:id
router.delete('/documents/:id', requirePermission('DOCUMENT_DELETE'), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    await prisma.document.delete({ where: { id } });

    await logAudit({
      userId: req.user?.id,
      action: 'DELETE',
      entityType: 'DOCUMENT',
      entityId: doc.id,
      matterId: doc.matterId,
      details: `Deleted document ${doc.name}`
    });

    return res.json({ success: true, message: 'Document removed successfully' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to delete document' });
  }
});

// ---------------- PHYSICAL ORIGINAL DOCUMENTS REGISTER ----------------

// GET /api/physical-documents
router.get('/physical-documents', async (req: AuthRequest, res: Response) => {
  try {
    const { matterId, status, documentType } = req.query;
    const where: any = {};
    if (matterId) where.matterId = String(matterId);
    if (status) where.status = String(status);
    if (documentType) where.documentType = String(documentType);

    const physicalDocs = await prisma.physicalDocumentRegister.findMany({
      where,
      include: {
        matter: { select: { id: true, matterNumber: true, title: true, client: true } },
        receivedBy: { select: { id: true, fullName: true } }
      },
      orderBy: { receivedDate: 'desc' }
    });
    return res.json({ success: true, physicalDocs });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to fetch physical document register' });
  }
});

// POST /api/physical-documents
router.post('/physical-documents', async (req: AuthRequest, res: Response) => {
  try {
    const {
      matterId,
      title,
      documentType,
      referenceNo,
      receivedDate,
      receivedFrom,
      physicalLocation,
      notes
    } = req.body;

    if (!matterId || !title || !documentType || !receivedFrom || !physicalLocation) {
      return res.status(400).json({ success: false, message: 'Matter, Title, Document type, Received From, and Physical Location are required' });
    }

    const doc = await prisma.physicalDocumentRegister.create({
      data: {
        matterId: String(matterId),
        title,
        documentType,
        referenceNo,
        receivedDate: receivedDate ? new Date(receivedDate) : new Date(),
        receivedFrom,
        receivedById: req.user!.id,
        physicalLocation,
        status: 'IN_CUSTODY',
        notes
      },
      include: {
        receivedBy: { select: { id: true, fullName: true } },
        matter: true
      }
    });

    await addTimelineEvent({
      matterId: String(matterId),
      title: `Physical Custody Accepted: ${title}`,
      description: `Stored at ${physicalLocation}. Received from ${receivedFrom}.`,
      eventType: 'DOCUMENT_UPLOAD',
      createdById: req.user?.id
    });

    await logAudit({
      userId: req.user?.id,
      action: 'CUSTODY_REGISTER',
      entityType: 'PHYSICAL_DOCUMENT',
      entityId: doc.id,
      matterId: String(matterId),
      details: `Accepted physical custody for ${title} (${referenceNo || 'No ref'})`
    });

    return res.status(201).json({ success: true, physicalDoc: doc });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to register physical document', error: error.message });
  }
});

// POST /api/physical-documents/:id/return
router.post('/physical-documents/:id/return', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { returnedTo, status, acknowledgementNote } = req.body;
    if (!returnedTo) {
      return res.status(400).json({ success: false, message: 'Person returned to is required' });
    }

    const doc = await prisma.physicalDocumentRegister.update({
      where: { id },
      data: {
        status: status || 'RETURNED',
        returnedDate: new Date(),
        returnedTo,
        acknowledgementNote
      },
      include: { matter: true }
    });

    await addTimelineEvent({
      matterId: doc.matterId,
      title: `Physical Document Handed Over: ${doc.title}`,
      description: `Returned to ${returnedTo}. Ack: ${acknowledgementNote || 'None'}`,
      eventType: 'DOCUMENT_UPLOAD',
      createdById: req.user?.id
    });

    return res.json({ success: true, physicalDoc: doc });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update return status' });
  }
});

export default router;
