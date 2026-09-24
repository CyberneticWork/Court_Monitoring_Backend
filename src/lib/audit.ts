import { prisma } from './prisma';

export interface AuditParams {
  userId?: string;
  action: string; // CREATE, UPDATE, DELETE, LOGIN, STATUS_CHANGE, OUTCOME_RECORDED
  entityType: string; // CLIENT, MATTER, COURT_CASE, HEARING, DOCUMENT, INVOICE, PAYMENT, USER
  entityId?: string;
  matterId?: string;
  details?: string;
  ipAddress?: string;
}

export const logAudit = async (params: AuditParams) => {
  try {
    await prisma.auditLog.create({
      data: {
        userId: params.userId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        matterId: params.matterId,
        details: params.details,
        ipAddress: params.ipAddress,
      }
    });
  } catch (err) {
    console.error('Failed to log audit event:', err);
  }
};

export interface TimelineParams {
  matterId: string;
  title: string;
  description?: string;
  eventType: string; // INTAKE, COURT_HEARING, DOCUMENT_UPLOAD, ORDER_ISSUED, PAYMENT_RECEIVED, TASK_COMPLETED, STATUS_CHANGE
  referenceId?: string;
  createdById?: string;
}

export const addTimelineEvent = async (params: TimelineParams) => {
  try {
    await prisma.matterTimeline.create({
      data: {
        matterId: params.matterId,
        title: params.title,
        description: params.description,
        eventType: params.eventType,
        referenceId: params.referenceId,
        createdById: params.createdById,
      }
    });
  } catch (err) {
    console.error('Failed to add timeline event:', err);
  }
};
