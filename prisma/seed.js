"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma = new client_1.PrismaClient();
async function main() {
    console.log('--- Starting LPMS Database Seeding ---');
    // 1. Clear existing data in reverse order of foreign keys
    await prisma.auditLog.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.receipt.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.invoiceItem.deleteMany();
    await prisma.invoice.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.fee.deleteMany();
    await prisma.communication.deleteMany();
    await prisma.calendarEvent.deleteMany();
    await prisma.task.deleteMany();
    await prisma.physicalDocumentRegister.deleteMany();
    await prisma.documentVersion.deleteMany();
    await prisma.document.deleteMany();
    await prisma.hearing.deleteMany();
    await prisma.courtCase.deleteMany();
    await prisma.court.deleteMany();
    await prisma.matterTimeline.deleteMany();
    await prisma.matterParty.deleteMany();
    await prisma.matterStaff.deleteMany();
    await prisma.matter.deleteMany();
    await prisma.appointment.deleteMany();
    await prisma.clientContact.deleteMany();
    await prisma.client.deleteMany();
    await prisma.rolePermission.deleteMany();
    await prisma.permission.deleteMany();
    await prisma.userRole.deleteMany();
    await prisma.role.deleteMany();
    await prisma.user.deleteMany();
    await prisma.systemSetting.deleteMany();
    // 2. Permissions from Blueprint
    const permissionsData = [
        // Client
        { code: 'CLIENT_CREATE', name: 'Create Client', category: 'CLIENT' },
        { code: 'CLIENT_VIEW', name: 'View Client Records', category: 'CLIENT' },
        { code: 'CLIENT_UPDATE', name: 'Update Client Records', category: 'CLIENT' },
        { code: 'CLIENT_DELETE', name: 'Delete Client Records', category: 'CLIENT' },
        // Matter
        { code: 'MATTER_CREATE', name: 'Create Matter', category: 'MATTER' },
        { code: 'MATTER_VIEW', name: 'View Matter Details', category: 'MATTER' },
        { code: 'MATTER_UPDATE', name: 'Update Matter Information', category: 'MATTER' },
        { code: 'MATTER_CLOSE', name: 'Close or Archive Matter', category: 'MATTER' },
        // Document
        { code: 'DOCUMENT_UPLOAD', name: 'Upload Documents', category: 'DOCUMENT' },
        { code: 'DOCUMENT_DOWNLOAD', name: 'Download Documents', category: 'DOCUMENT' },
        { code: 'DOCUMENT_DELETE', name: 'Delete Documents', category: 'DOCUMENT' },
        // Court & Hearing
        { code: 'HEARING_CREATE', name: 'Schedule Court Hearing', category: 'HEARING' },
        { code: 'HEARING_UPDATE', name: 'Record Hearing Outcome', category: 'HEARING' },
        // Task
        { code: 'TASK_CREATE', name: 'Create Task', category: 'TASK' },
        { code: 'TASK_ASSIGN', name: 'Assign Task', category: 'TASK' },
        // Finance
        { code: 'FINANCE_VIEW', name: 'View Financial Records', category: 'FINANCE' },
        { code: 'FINANCE_CREATE', name: 'Create Invoices & Fees', category: 'FINANCE' },
        { code: 'FINANCE_UPDATE', name: 'Record Payments & Adjustments', category: 'FINANCE' },
        // Management
        { code: 'REPORT_VIEW', name: 'View Management Reports', category: 'REPORT' },
        { code: 'USER_MANAGE', name: 'Manage System Users', category: 'ADMIN' },
        { code: 'AUDIT_VIEW', name: 'View Security Audit Logs', category: 'ADMIN' },
        { code: 'SYSTEM_CONFIG', name: 'Configure System Settings', category: 'ADMIN' },
    ];
    const createdPermissions = await Promise.all(permissionsData.map(p => prisma.permission.create({ data: p })));
    const permMap = new Map(createdPermissions.map(p => [p.code, p.id]));
    // 3. Roles
    const rolesData = [
        { name: 'System Administrator', code: 'ADMIN', description: 'Full system configuration and user management access', isSystem: true },
        { name: 'Senior Partner / Counsel', code: 'PARTNER', description: 'Senior law firm leadership with full practice and financial authority', isSystem: true },
        { name: 'Lead Attorney-at-Law', code: 'ATTORNEY', description: 'Handling matters, court hearings, clients, documents and fee logs', isSystem: true },
        { name: 'Junior Associate', code: 'JUNIOR', description: 'Assists with assigned matters, drafting, and hearing follow-up tasks', isSystem: true },
        { name: 'Legal Secretary', code: 'SECRETARY', description: 'Handles client intake, appointment scheduling, filing, and registry', isSystem: true },
        { name: 'Financial Accountant', code: 'ACCOUNTS', description: 'Billing, invoicing, receipts, disbursement tracking and ledger', isSystem: true },
        { name: 'Read Only Auditor', code: 'READONLY', description: 'Read only access for compliance or external oversight', isSystem: true },
    ];
    const createdRoles = {};
    for (const r of rolesData) {
        createdRoles[r.code] = await prisma.role.create({ data: r });
    }
    // Map permissions to roles
    const rolePermMap = {
        ADMIN: permissionsData.map(p => p.code),
        PARTNER: permissionsData.map(p => p.code).filter(c => c !== 'SYSTEM_CONFIG'),
        ATTORNEY: [
            'CLIENT_CREATE', 'CLIENT_VIEW', 'CLIENT_UPDATE',
            'MATTER_CREATE', 'MATTER_VIEW', 'MATTER_UPDATE',
            'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD',
            'HEARING_CREATE', 'HEARING_UPDATE',
            'TASK_CREATE', 'TASK_ASSIGN',
            'FINANCE_VIEW', 'FINANCE_CREATE',
            'REPORT_VIEW'
        ],
        JUNIOR: [
            'CLIENT_VIEW',
            'MATTER_VIEW', 'MATTER_UPDATE',
            'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD',
            'HEARING_UPDATE',
            'TASK_CREATE', 'TASK_ASSIGN'
        ],
        SECRETARY: [
            'CLIENT_CREATE', 'CLIENT_VIEW', 'CLIENT_UPDATE',
            'MATTER_CREATE', 'MATTER_VIEW',
            'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD',
            'TASK_CREATE', 'TASK_ASSIGN'
        ],
        ACCOUNTS: [
            'CLIENT_VIEW',
            'MATTER_VIEW',
            'FINANCE_VIEW', 'FINANCE_CREATE', 'FINANCE_UPDATE',
            'REPORT_VIEW'
        ],
        READONLY: [
            'CLIENT_VIEW', 'MATTER_VIEW', 'FINANCE_VIEW', 'REPORT_VIEW'
        ]
    };
    for (const [roleCode, permCodes] of Object.entries(rolePermMap)) {
        const roleId = createdRoles[roleCode].id;
        for (const pCode of permCodes) {
            const permId = permMap.get(pCode);
            if (permId) {
                await prisma.rolePermission.create({
                    data: { roleId, permissionId: permId }
                });
            }
        }
    }
    // 4. Create Users
    const defaultPasswordHash = await bcryptjs_1.default.hash('Admin@123', 10);
    const usersData = [
        {
            email: 'admin@lpms.law',
            fullName: 'Advocate Rohan Perera, PC',
            phone: '+94 77 123 4567',
            role: 'ADMIN',
            status: 'ACTIVE',
            passwordHash: defaultPasswordHash
        },
        {
            email: 'partner@lpms.law',
            fullName: 'Devinda Wickramaratne, PC',
            phone: '+94 77 234 5678',
            role: 'PARTNER',
            status: 'ACTIVE',
            passwordHash: defaultPasswordHash
        },
        {
            email: 'attorney@lpms.law',
            fullName: 'Dilshan Gunasekara, Attorney-at-Law',
            phone: '+94 71 345 6789',
            role: 'ATTORNEY',
            status: 'ACTIVE',
            passwordHash: defaultPasswordHash
        },
        {
            email: 'junior@lpms.law',
            fullName: 'Shanuki Silva, LL.B',
            phone: '+94 76 456 7890',
            role: 'JUNIOR',
            status: 'ACTIVE',
            passwordHash: defaultPasswordHash
        },
        {
            email: 'secretary@lpms.law',
            fullName: 'Nimna Fernando',
            phone: '+94 70 567 8901',
            role: 'SECRETARY',
            status: 'ACTIVE',
            passwordHash: defaultPasswordHash
        },
        {
            email: 'accounts@lpms.law',
            fullName: 'Kamal Jayasinghe, ACMA',
            phone: '+94 72 678 9012',
            role: 'ACCOUNTS',
            status: 'ACTIVE',
            passwordHash: defaultPasswordHash
        }
    ];
    const users = {};
    for (const u of usersData) {
        const user = await prisma.user.create({ data: u });
        users[u.role] = user;
        await prisma.userRole.create({
            data: {
                userId: user.id,
                roleId: createdRoles[u.role].id
            }
        });
    }
    // 5. Create Master Courts
    const courtsData = [
        { name: 'Supreme Court of Sri Lanka', location: 'Hulftsdorp, Colombo 12', jurisdiction: 'APPELLATE', courtroomNo: 'Court No. 501', judgeName: 'Chief Justice Bench' },
        { name: 'Court of Appeal', location: 'Superior Courts Complex, Colombo 12', jurisdiction: 'APPELLATE', courtroomNo: 'Court No. 302', judgeName: 'President of Court of Appeal' },
        { name: 'Commercial High Court of Western Province', location: 'Colombo 12', jurisdiction: 'COMMERCIAL', courtroomNo: 'Court No. 04', judgeName: 'Hon. High Court Judge S. Jayasinghe' },
        { name: 'District Court of Colombo', location: 'New Court Complex, Colombo 12', jurisdiction: 'CIVIL', courtroomNo: 'Court No. 07', judgeName: 'Hon. Additional District Judge' },
        { name: 'District Court of Kandy', location: 'Court Complex, Kandy', jurisdiction: 'CIVIL', courtroomNo: 'Court No. 02', judgeName: 'Hon. District Judge' }
    ];
    const courts = await Promise.all(courtsData.map(c => prisma.court.create({ data: c })));
    // 6. Create Clients
    const clientsData = [
        {
            clientNumber: 'CLI-2026-0001',
            type: 'CORPORATE',
            name: 'Apex Global Logistics (Pvt) Ltd',
            companyName: 'Apex Global Logistics (Pvt) Ltd',
            companyRegNo: 'PV-98742',
            contactPerson: 'Mr. Rohan Wijethunga (Managing Director)',
            nicOrPassport: '751294821V',
            phone: '+94 11 234 5678',
            email: 'legal@apexlogistics.lk',
            address: 'Level 14, World Trade Center, Echelon Square, Colombo 01',
            city: 'Colombo',
            preferredContactMethod: 'EMAIL',
            notes: 'Key corporate client. Retainer agreement signed Jan 2026.',
            status: 'ACTIVE'
        },
        {
            clientNumber: 'CLI-2026-0002',
            type: 'INDIVIDUAL',
            name: 'Dr. Kanchana Wijesinghe',
            nicOrPassport: '846193820V',
            phone: '+94 77 987 6543',
            email: 'kanchana.w@medicare.lk',
            address: 'No. 45/2, Alfred House Gardens, Colombo 03',
            city: 'Colombo',
            preferredContactMethod: 'PHONE',
            notes: 'Consultant Neurosurgeon. Land partition dispute in Cinnamon Gardens.',
            status: 'ACTIVE'
        },
        {
            clientNumber: 'CLI-2026-0003',
            type: 'CORPORATE',
            name: 'Ceylon Heritage Tea Exporters PLC',
            companyName: 'Ceylon Heritage Tea Exporters PLC',
            companyRegNo: 'PQ-11029',
            contactPerson: 'Ms. Nelum Senanayake (Director - Compliance)',
            phone: '+94 11 456 7890',
            email: 'n.senanayake@ceylontea.com',
            address: 'No. 88, Braybrooke Place, Colombo 02',
            city: 'Colombo',
            preferredContactMethod: 'EMAIL',
            notes: 'Trademark dispute against counterfeit packaging in overseas markets.',
            status: 'ACTIVE'
        },
        {
            clientNumber: 'CLI-2026-0004',
            type: 'INDIVIDUAL',
            name: 'Mr. Sunil Shantha Dharmasena',
            nicOrPassport: '621098453V',
            phone: '+94 71 889 9001',
            email: 'sunil.dharmasena@yahoo.com',
            address: 'No. 12, Temple Road, Mount Lavinia',
            city: 'Dehiwala-Mount Lavinia',
            preferredContactMethod: 'WHATSAPP',
            notes: 'Commercial lease agreement drafting & tenant eviction proceeding.',
            status: 'ACTIVE'
        }
    ];
    const clients = await Promise.all(clientsData.map(c => prisma.client.create({ data: c })));
    // Client Contacts
    await prisma.clientContact.create({
        data: {
            clientId: clients[0].id,
            name: 'Rohan Wijethunga',
            designation: 'Managing Director',
            phone: '+94 77 111 2233',
            email: 'rohan.w@apexlogistics.lk',
            isPrimary: true
        }
    });
    await prisma.clientContact.create({
        data: {
            clientId: clients[0].id,
            name: 'Tharushi Alwis',
            designation: 'Head of Finance',
            phone: '+94 77 333 4455',
            email: 'finance@apexlogistics.lk',
            isPrimary: false
        }
    });
    // 7. Appointments
    const today = new Date();
    const appointment1 = await prisma.appointment.create({
        data: {
            appointmentNumber: 'APT-2026-0001',
            clientId: clients[1].id,
            clientName: clients[1].name,
            clientPhone: clients[1].phone,
            clientEmail: clients[1].email,
            attorneyId: users.ATTORNEY.id,
            appointmentDate: new Date(today.getTime() + 86400000 * 2), // 2 days from now
            appointmentTime: '10:30 AM',
            durationMinutes: 45,
            purpose: 'Review of surveyor partition plan and draft statement of claim.',
            type: 'CASE_DISCUSSION',
            status: 'CONFIRMED'
        }
    });
    const appointment2 = await prisma.appointment.create({
        data: {
            appointmentNumber: 'APT-2026-0002',
            clientId: clients[2].id,
            clientName: clients[2].name,
            clientPhone: clients[2].phone,
            clientEmail: clients[2].email,
            attorneyId: users.PARTNER.id,
            appointmentDate: new Date(today.getTime() + 86400000 * 4), // 4 days from now
            appointmentTime: '02:00 PM',
            durationMinutes: 60,
            purpose: 'Injunction strategy meeting regarding counterfeit trademark exports.',
            type: 'INITIAL_CONSULTATION',
            status: 'SCHEDULED'
        }
    });
    // 8. Create Matters (Central Hub)
    const matter1 = await prisma.matter.create({
        data: {
            matterNumber: 'MAT-2026-0045',
            title: 'Land Partition & Title Dispute - Colombo 07 (Albert Crescent Property)',
            category: 'LAND_DISPUTE',
            description: 'Partition suit involving 40-perch prime commercial property at Albert Crescent, Colombo 07. Dispute over co-ownership shares and unregistered testamentary disposition.',
            clientId: clients[1].id,
            leadAttorneyId: users.ATTORNEY.id,
            juniorAttorneyId: users.JUNIOR.id,
            secretaryId: users.SECRETARY.id,
            stage: 'TRIAL',
            status: 'ACTIVE',
            priority: 'HIGH',
            clientRole: 'PLAINTIFF',
            opposingParty: 'Mahesh Senaratne & 3 Others',
            opposingCounsel: 'Saliya Pieris, PC',
            courtJurisdiction: 'District Court of Colombo',
            officialCaseNumber: 'DSP/0124/2026',
            feeArrangement: 'FIXED',
            agreedFee: 650000.00,
            notes: 'Next trial date requires chief surveyor cross-examination preparation.'
        }
    });
    const matter2 = await prisma.matter.create({
        data: {
            matterNumber: 'MAT-2026-0061',
            title: 'Commercial Breach of Sea-Freight Agreement & Liquidated Damages',
            category: 'COMMERCIAL',
            description: 'Action for recovery of USD 85,000 equivalent in LKR against carrier for delayed refrigerated container cargo causing spoilage.',
            clientId: clients[0].id,
            leadAttorneyId: users.PARTNER.id,
            juniorAttorneyId: users.ATTORNEY.id,
            secretaryId: users.SECRETARY.id,
            stage: 'PLEADINGS',
            status: 'ACTIVE',
            priority: 'HIGH',
            clientRole: 'PLAINTIFF',
            opposingParty: 'Pacific Ocean Shipping Lines Inc.',
            opposingCounsel: 'F. J. & G. de Saram',
            courtJurisdiction: 'Commercial High Court of Western Province',
            officialCaseNumber: 'HC (Comm) 48/2026',
            feeArrangement: 'HOURLY',
            agreedFee: 1200000.00,
            notes: 'Preliminary objections raised on jurisdiction clause.'
        }
    });
    const matter3 = await prisma.matter.create({
        data: {
            matterNumber: 'MAT-2026-0088',
            title: 'Trademark Infringement Appeal - Pure Ceylon Lion Logo Protection',
            category: 'COMMERCIAL',
            description: 'Appeal in Court of Appeal against interim refusal of ex-parte enjoining order.',
            clientId: clients[2].id,
            leadAttorneyId: users.PARTNER.id,
            juniorAttorneyId: users.JUNIOR.id,
            stage: 'APPEAL',
            status: 'ACTIVE',
            priority: 'MEDIUM',
            clientRole: 'APPELLANT',
            opposingParty: 'Golden Leaves Packaging Ltd',
            opposingCounsel: 'Neelakandan & Neelakandan',
            courtJurisdiction: 'Court of Appeal',
            officialCaseNumber: 'CA (PHC) 19/2026',
            feeArrangement: 'FIXED',
            agreedFee: 450000.00,
        }
    });
    // Matter Staff assignments
    await prisma.matterStaff.create({
        data: { matterId: matter1.id, userId: users.ATTORNEY.id, roleInMatter: 'LEAD_COUNSEL' }
    });
    await prisma.matterStaff.create({
        data: { matterId: matter1.id, userId: users.JUNIOR.id, roleInMatter: 'JUNIOR' }
    });
    await prisma.matterStaff.create({
        data: { matterId: matter2.id, userId: users.PARTNER.id, roleInMatter: 'LEAD_COUNSEL' }
    });
    await prisma.matterStaff.create({
        data: { matterId: matter2.id, userId: users.ATTORNEY.id, roleInMatter: 'CO_COUNSEL' }
    });
    // Matter Parties
    await prisma.matterParty.create({
        data: {
            matterId: matter1.id,
            name: 'Mahesh Senaratne',
            role: 'OPPOSING_PARTY',
            contactInfo: '1st Defendant, Residing at Colombo 07'
        }
    });
    await prisma.matterParty.create({
        data: {
            matterId: matter1.id,
            name: 'Saliya Pieris, PC',
            role: 'OPPOSING_COUNSEL',
            contactInfo: 'Senior Chambers, Colombo 12'
        }
    });
    // 9. Court Cases & Hearings
    const courtCase1 = await prisma.courtCase.create({
        data: {
            matterId: matter1.id,
            courtId: courts[3].id, // District Court Colombo
            officialCaseNumber: 'DSP/0124/2026',
            caseType: 'LAND_PARTITION',
            clientRole: 'PLAINTIFF',
            plaintiff: 'Dr. Kanchana Wijesinghe',
            defendant: 'Mahesh Senaratne & 3 Others',
            opposingCounsel: 'Saliya Pieris, PC',
            filingDate: new Date('2026-02-15'),
            currentStage: 'TRIAL',
            assignedAttorneyId: users.ATTORNEY.id,
            status: 'ACTIVE'
        }
    });
    const courtCase2 = await prisma.courtCase.create({
        data: {
            matterId: matter2.id,
            courtId: courts[2].id, // Commercial High Court
            officialCaseNumber: 'HC (Comm) 48/2026',
            caseType: 'MONEY_RECOVERY',
            clientRole: 'PLAINTIFF',
            plaintiff: 'Apex Global Logistics (Pvt) Ltd',
            defendant: 'Pacific Ocean Shipping Lines Inc.',
            opposingCounsel: 'F. J. & G. de Saram',
            filingDate: new Date('2026-04-10'),
            currentStage: 'ARGUMENT',
            assignedAttorneyId: users.PARTNER.id,
            status: 'ACTIVE'
        }
    });
    // Hearings for CourtCase 1
    const hearingPast = await prisma.hearing.create({
        data: {
            courtCaseId: courtCase1.id,
            hearingDate: new Date(today.getTime() - 86400000 * 14), // 14 days ago
            hearingTime: '09:45 AM',
            purpose: 'TRIAL',
            appearingAttorneyId: users.ATTORNEY.id,
            courtroom: 'Court No. 07',
            judgeName: 'Hon. Additional District Judge',
            outcomeSummary: 'Plaintiff evidence continued. Marked Documents P1 through P14. Cross examination part-heard.',
            courtDirections: 'Court directed Plaintiff to produce original registered Title Deed No. 4481 by next trial date. Issued summons on Licensed Surveyor.',
            clientActionsRequired: 'Client to retrieve original 1984 Title Deed from bank safe deposit locker.',
            staffActionsRequired: 'File motion tendering surveyor fee and serve court summons to Land Registry official.',
            nextHearingDate: new Date(today.getTime() + 86400000 * 7), // 7 days from now
            nextHearingPurpose: 'FURTHER_TRIAL',
            status: 'COMPLETED'
        }
    });
    const hearingUpcoming = await prisma.hearing.create({
        data: {
            courtCaseId: courtCase1.id,
            hearingDate: new Date(today.getTime() + 86400000 * 7), // In 7 days
            hearingTime: '10:00 AM',
            purpose: 'FURTHER_TRIAL',
            appearingAttorneyId: users.ATTORNEY.id,
            courtroom: 'Court No. 07',
            judgeName: 'Hon. Additional District Judge',
            status: 'SCHEDULED'
        }
    });
    const hearingComm = await prisma.hearing.create({
        data: {
            courtCaseId: courtCase2.id,
            hearingDate: new Date(today.getTime() + 86400000 * 12), // In 12 days
            hearingTime: '11:00 AM',
            purpose: 'ARGUMENT',
            appearingAttorneyId: users.PARTNER.id,
            courtroom: 'Court No. 04',
            judgeName: 'Hon. High Court Judge S. Jayasinghe',
            status: 'SCHEDULED'
        }
    });
    // 10. Documents & Versions
    const doc1 = await prisma.document.create({
        data: {
            matterId: matter1.id,
            name: 'Plaint and Statement of Claim (Signed & Stamped)',
            originalFileName: 'Plaint_DSP_0124_2026.pdf',
            fileUrl: '/uploads/matters/MAT-2026-0045/Plaint_DSP_0124_2026.pdf',
            fileSize: 2450000,
            mimeType: 'application/pdf',
            category: 'PLEADING',
            isConfidential: false,
            uploadedById: users.ATTORNEY.id,
            currentVersion: 1,
            tags: 'Plaint, Statement of Claim, Colombo 07',
            notes: 'Initial stamped plaint filed in District Court.'
        }
    });
    await prisma.documentVersion.create({
        data: {
            documentId: doc1.id,
            versionNumber: 1,
            fileUrl: doc1.fileUrl,
            fileSize: doc1.fileSize,
            notes: 'Original filed copy with court seal',
            uploadedById: users.ATTORNEY.id
        }
    });
    const doc2 = await prisma.document.create({
        data: {
            matterId: matter1.id,
            name: 'Survey Plan No. 892/2025 - Boundary Demarcation',
            originalFileName: 'Survey_Plan_892_2025.pdf',
            fileUrl: '/uploads/matters/MAT-2026-0045/Survey_Plan_892_2025.pdf',
            fileSize: 5600000,
            mimeType: 'application/pdf',
            category: 'EVIDENCE',
            isConfidential: false,
            uploadedById: users.JUNIOR.id,
            currentVersion: 1,
            tags: 'Survey Plan, Boundary, Court Commissioner'
        }
    });
    // 11. Physical Document Custody Register (Originals custody)
    await prisma.physicalDocumentRegister.create({
        data: {
            matterId: matter1.id,
            title: 'Original Title Deed No. 4481 attested by S. K. Wickramasinghe, N.P.',
            documentType: 'TITLE_DEED',
            referenceNo: 'DEED-4481-1984',
            receivedDate: new Date(today.getTime() - 86400000 * 30),
            receivedFrom: 'Dr. Kanchana Wijesinghe (Client)',
            receivedById: users.SECRETARY.id,
            physicalLocation: 'Safe Vault Alpha - Box #04 (Deeds Compartment)',
            status: 'IN_CUSTODY',
            notes: 'Primary title deed for 40 perches. Pristine condition with original revenue stamps.'
        }
    });
    await prisma.physicalDocumentRegister.create({
        data: {
            matterId: matter1.id,
            title: 'Original Surveyor Field Book & Superimposition Blueprint No. 340',
            documentType: 'SURVEY_PLAN',
            referenceNo: 'PLAN-340-2025',
            receivedDate: new Date(today.getTime() - 86400000 * 20),
            receivedFrom: 'Licensed Surveyor K. Gunawardena',
            receivedById: users.JUNIOR.id,
            physicalLocation: 'Cabinet C - Drawer 2 (Plans Roll)',
            status: 'IN_CUSTODY',
            notes: 'Required for examination on next hearing date.'
        }
    });
    // 12. Tasks (Legal Workflow Engine)
    await prisma.task.create({
        data: {
            matterId: matter1.id,
            courtCaseId: courtCase1.id,
            hearingId: hearingPast.id,
            title: 'Prepare List of Witness Questions for Chief Surveyor Cross-Examination',
            description: 'Draft cross-examination outline targeting discrepancies in boundary superimposition between 1984 deed plan and 2025 court commission plan.',
            priority: 'HIGH',
            status: 'IN_PROGRESS',
            assignedToId: users.JUNIOR.id,
            createdById: users.ATTORNEY.id,
            dueDate: new Date(today.getTime() + 86400000 * 3), // Due in 3 days
        }
    });
    await prisma.task.create({
        data: {
            matterId: matter1.id,
            courtCaseId: courtCase1.id,
            hearingId: hearingPast.id,
            title: 'Retrieve Deed No. 4481 from Vault and Certify Copy with Registrar',
            description: 'Take deed from Safe Box #04, prepare motion and submit certified copies to District Court Registry.',
            priority: 'HIGH',
            status: 'PENDING',
            assignedToId: users.SECRETARY.id,
            createdById: users.ATTORNEY.id,
            dueDate: new Date(today.getTime() + 86400000 * 1), // Due tomorrow
        }
    });
    await prisma.task.create({
        data: {
            matterId: matter2.id,
            courtCaseId: courtCase2.id,
            title: 'Draft Written Submissions on Maritime Jurisdiction Clause',
            description: 'Prepare concise skeleton argument with precedents from Supreme Court maritime appeal judgments.',
            priority: 'HIGH',
            status: 'PENDING',
            assignedToId: users.ATTORNEY.id,
            createdById: users.PARTNER.id,
            dueDate: new Date(today.getTime() + 86400000 * 5),
        }
    });
    await prisma.task.create({
        data: {
            matterId: matter3.id,
            title: 'Send reminder notice to Registrar of Patents & Trademarks',
            description: 'Follow up on notice of appeal service verification receipt.',
            priority: 'MEDIUM',
            status: 'COMPLETED',
            completedDate: new Date(today.getTime() - 86400000 * 2),
            assignedToId: users.SECRETARY.id,
            createdById: users.PARTNER.id,
            dueDate: new Date(today.getTime() - 86400000 * 3),
        }
    });
    // 13. Calendar Events
    await prisma.calendarEvent.create({
        data: {
            title: 'Court Trial: DSP/0124/2026 (Wijesinghe v. Senaratne)',
            eventType: 'COURT_HEARING',
            startDate: new Date(today.getTime() + 86400000 * 7),
            endDate: new Date(today.getTime() + 86400000 * 7 + 7200000),
            allDay: false,
            location: 'District Court Colombo - Court No. 07',
            description: 'Further trial and surveyor examination.',
            matterId: matter1.id,
            courtCaseId: courtCase1.id,
            hearingId: hearingUpcoming.id,
            userId: users.ATTORNEY.id
        }
    });
    await prisma.calendarEvent.create({
        data: {
            title: 'Commercial Argument: HC (Comm) 48/2026',
            eventType: 'COURT_HEARING',
            startDate: new Date(today.getTime() + 86400000 * 12),
            endDate: new Date(today.getTime() + 86400000 * 12 + 7200000),
            allDay: false,
            location: 'Commercial High Court - Court No. 04',
            description: 'Argument on Preliminary Objections.',
            matterId: matter2.id,
            courtCaseId: courtCase2.id,
            hearingId: hearingComm.id,
            userId: users.PARTNER.id
        }
    });
    await prisma.calendarEvent.create({
        data: {
            title: 'Consultation: Dr. Kanchana Wijesinghe',
            eventType: 'APPOINTMENT',
            startDate: appointment1.appointmentDate,
            allDay: false,
            location: 'Main Conference Room, Law Chambers',
            description: 'Trial preparation and document review.',
            matterId: matter1.id,
            appointmentId: appointment1.id,
            userId: users.ATTORNEY.id
        }
    });
    // 14. Communications
    await prisma.communication.create({
        data: {
            matterId: matter1.id,
            clientId: clients[1].id,
            type: 'PHONE_CALL',
            direction: 'OUTGOING',
            subject: 'Briefing client on hearing outcome & original deed requirement',
            content: 'Called Dr. Wijesinghe to inform that court directed the production of the 1984 deed. Client agreed to deliver deed by Thursday morning.',
            contactPerson: 'Dr. Kanchana Wijesinghe',
            recordedById: users.ATTORNEY.id
        }
    });
    await prisma.communication.create({
        data: {
            matterId: matter2.id,
            clientId: clients[0].id,
            type: 'EMAIL',
            direction: 'INCOMING',
            subject: 'Updated container bill of lading and customs clearance certificate',
            content: 'Apex Logistics legal team forwarded signed bills of lading for shipment ref APX-2025-9921.',
            contactPerson: 'Rohan Wijethunga',
            recordedById: users.SECRETARY.id
        }
    });
    // 15. Financials: Fees, Expenses, Invoices, Payments, Receipts
    const fee1 = await prisma.fee.create({
        data: {
            matterId: matter1.id,
            title: 'Senior Counsel & Attorney Trial Appearance Fee (14-Aug-2026)',
            feeType: 'APPEARANCE_FEE',
            amount: 150000.00,
            date: new Date(today.getTime() - 86400000 * 14),
            attorneyId: users.ATTORNEY.id,
            isBilled: true
        }
    });
    const fee2 = await prisma.fee.create({
        data: {
            matterId: matter1.id,
            title: 'Pleadings & Statement of Claim Comprehensive Drafting Fee',
            feeType: 'DRAFTING',
            amount: 100000.00,
            date: new Date(today.getTime() - 86400000 * 25),
            attorneyId: users.ATTORNEY.id,
            isBilled: true
        }
    });
    const expense1 = await prisma.expense.create({
        data: {
            matterId: matter1.id,
            title: 'District Court Stamp Duty & Plaint Registration Fee',
            category: 'STAMP_DUTY',
            amount: 25000.00,
            receiptRef: 'STAMP-COL-9982',
            date: new Date(today.getTime() - 86400000 * 25),
            paidBy: 'Chambers Petty Cash',
            isBillable: true,
            isBilled: true
        }
    });
    const expense2 = await prisma.expense.create({
        data: {
            matterId: matter1.id,
            title: 'Court Process Server & Summons Execution to Defendants',
            category: 'PROCESS_SERVER',
            amount: 15000.00,
            receiptRef: 'PROC-SRV-4410',
            date: new Date(today.getTime() - 86400000 * 20),
            paidBy: 'Chambers Petty Cash',
            isBillable: true,
            isBilled: true
        }
    });
    // Invoice 1 (Issued and partially paid)
    const invoice1 = await prisma.invoice.create({
        data: {
            invoiceNumber: 'INV-2026-0001',
            matterId: matter1.id,
            clientId: clients[1].id,
            issueDate: new Date(today.getTime() - 86400000 * 10),
            dueDate: new Date(today.getTime() + 86400000 * 10),
            subtotal: 290000.00,
            taxAmount: 0.00,
            discountAmount: 0.00,
            totalAmount: 290000.00,
            paidAmount: 200000.00,
            balanceDue: 90000.00,
            status: 'PARTIALLY_PAID',
            notes: 'First interim invoice for Land Partition Plaint drafting, court filings, and initial trial appearance.',
            terms: 'Payment due within 20 days of invoice date. Bank transfer to Commercial Bank Chambers Account.',
            createdById: users.ACCOUNTS.id
        }
    });
    await prisma.invoiceItem.create({
        data: {
            invoiceId: invoice1.id,
            description: fee1.title,
            itemType: 'FEE',
            quantity: 1,
            unitPrice: 150000.00,
            amount: 150000.00,
            feeId: fee1.id
        }
    });
    await prisma.invoiceItem.create({
        data: {
            invoiceId: invoice1.id,
            description: fee2.title,
            itemType: 'FEE',
            quantity: 1,
            unitPrice: 100000.00,
            amount: 100000.00,
            feeId: fee2.id
        }
    });
    await prisma.invoiceItem.create({
        data: {
            invoiceId: invoice1.id,
            description: expense1.title,
            itemType: 'EXPENSE',
            quantity: 1,
            unitPrice: 25000.00,
            amount: 25000.00,
            expenseId: expense1.id
        }
    });
    await prisma.invoiceItem.create({
        data: {
            invoiceId: invoice1.id,
            description: expense2.title,
            itemType: 'EXPENSE',
            quantity: 1,
            unitPrice: 15000.00,
            amount: 15000.00,
            expenseId: expense2.id
        }
    });
    // Payment for Invoice 1
    const payment1 = await prisma.payment.create({
        data: {
            paymentNumber: 'PAY-2026-0001',
            invoiceId: invoice1.id,
            matterId: matter1.id,
            clientId: clients[1].id,
            amount: 200000.00,
            paymentDate: new Date(today.getTime() - 86400000 * 5),
            paymentMethod: 'BANK_TRANSFER',
            transactionRef: 'CEFT-TXN-8849102',
            notes: 'Initial advance payment via online bank transfer.',
            recordedById: users.ACCOUNTS.id
        }
    });
    // Receipt for Payment 1
    await prisma.receipt.create({
        data: {
            paymentId: payment1.id,
            receiptNumber: 'REC-2026-0001',
            receiptDate: payment1.paymentDate,
            clientName: clients[1].name,
            amount: 200000.00,
            amountInWords: 'Two Hundred Thousand Sri Lankan Rupees Only',
            paymentMethod: 'BANK_TRANSFER',
            issuedById: users.ACCOUNTS.id
        }
    });
    // 16. Matter Timeline Events
    await prisma.matterTimeline.create({
        data: {
            matterId: matter1.id,
            title: 'Matter Opened & Client Intake Complete',
            description: 'Matter MAT-2026-0045 registered. Lead Counsel assigned: Dilshan Gunasekara, AAL.',
            eventType: 'INTAKE',
            eventDate: matter1.openedDate,
            createdById: users.SECRETARY.id
        }
    });
    await prisma.matterTimeline.create({
        data: {
            matterId: matter1.id,
            title: 'Court Case Filed: DSP/0124/2026',
            description: 'Plaint registered in District Court Colombo. Court seal received.',
            eventType: 'COURT_HEARING',
            eventDate: courtCase1.filingDate || new Date(),
            createdById: users.ATTORNEY.id
        }
    });
    await prisma.matterTimeline.create({
        data: {
            matterId: matter1.id,
            title: 'Trial Hearing Outcome Recorded',
            description: 'Plaintiff evidence presented (Docs P1-P14). Next trial scheduled with Surveyor summons.',
            eventType: 'COURT_HEARING',
            eventDate: hearingPast.hearingDate,
            createdById: users.ATTORNEY.id
        }
    });
    await prisma.matterTimeline.create({
        data: {
            matterId: matter1.id,
            title: 'Interim Payment Received: LKR 200,000',
            description: 'Payment PAY-2026-0001 recorded against INV-2026-0001. Receipt REC-2026-0001 issued.',
            eventType: 'PAYMENT_RECEIVED',
            eventDate: payment1.paymentDate,
            createdById: users.ACCOUNTS.id
        }
    });
    // 17. System Settings
    const settingsData = [
        { key: 'PRACTICE_NAME', value: 'Perera & Wickramaratne Associates - Attorneys-at-Law & Notaries Public', category: 'PRACTICE', description: 'Official legal chambers name' },
        { key: 'PRACTICE_ADDRESS', value: 'Chambers No. 24, Hulftsdorp Street, Colombo 12, Sri Lanka', category: 'PRACTICE', description: 'Chambers official address' },
        { key: 'PRACTICE_PHONE', value: '+94 11 234 5678 / +94 77 123 4567', category: 'PRACTICE', description: 'Official phone contact' },
        { key: 'PRACTICE_EMAIL', value: 'contact@lpms.law', category: 'PRACTICE', description: 'Primary correspondence email' },
        { key: 'CURRENCY_CODE', value: 'LKR', category: 'BILLING', description: 'Default billing currency symbol' },
        { key: 'MATTER_PREFIX', value: 'MAT-2026-', category: 'PRACTICE', description: 'Prefix for generating new matter IDs' },
        { key: 'CLIENT_PREFIX', value: 'CLI-2026-', category: 'PRACTICE', description: 'Prefix for generating new client IDs' },
        { key: 'INVOICE_PREFIX', value: 'INV-2026-', category: 'BILLING', description: 'Prefix for generating invoice numbers' },
        { key: 'DEFAULT_PAYMENT_TERMS_DAYS', value: '14', category: 'BILLING', description: 'Default invoice payment due period in days' }
    ];
    for (const s of settingsData) {
        await prisma.systemSetting.create({ data: s });
    }
    // 18. Audit Log
    await prisma.auditLog.create({
        data: {
            userId: users.ADMIN.id,
            action: 'SYSTEM_INIT',
            entityType: 'SYSTEM',
            details: 'LPMS Core Platform database initialization and seeding completed successfully.'
        }
    });
    console.log('--- LPMS Database Seeding Completed Successfully! ---');
}
main()
    .catch((e) => {
    console.error('Error during seeding:', e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
