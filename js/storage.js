/* ==========================================================================
   BUILDFLOW — CENTRALIZED STORAGE & DATA ENGINE
   Handles LocalStorage/sessionStorage persistence, validation, quota safety,
   demo data seeding, and default state recovery.
   ========================================================================== */

(function (global) {
    'use strict';

    const SCHEMA_VERSION = '1.0.0';

    const KEYS = {
        VERSION: 'bf_schema_version',
        USERS: 'bf_users',
        PERMISSIONS: 'bf_permissions',
        PERM_HISTORY: 'bf_permission_history',
        PROJECTS: 'bf_projects',
        PAYMENTS: 'bf_payments',
        PLANS: 'bf_plans',
        APPROVALS: 'bf_approvals',
        AUDIT_LOGS: 'bf_audit_logs',
        NOTIFICATIONS: 'bf_notifications',
        TEMP_PASSES: 'bf_temp_passes',
        EMERGENCY_LOGS: 'bf_emergency_logs',
        HANDOVERS: 'bf_handovers',
        SETTINGS: 'bf_settings',
        SESSION: 'bf_active_session'
    };

    const PERMISSION_LIST = [
        { key: 'view', label: 'View Records', category: 'General' },
        { key: 'create', label: 'Create Records', category: 'Operations' },
        { key: 'edit', label: 'Edit Records', category: 'Operations' },
        { key: 'delete', label: 'Delete Records', category: 'Critical' },
        { key: 'approve', label: 'Approve Decisions', category: 'Governance' },
        { key: 'reject', label: 'Reject Decisions', category: 'Governance' },
        { key: 'manage_users', label: 'Manage Users', category: 'Administration' },
        { key: 'manage_permissions', label: 'Manage Permissions', category: 'Administration' },
        { key: 'view_audit_logs', label: 'View Audit Logs', category: 'Compliance' }
    ];

    const ROLES = [
        'Owner',
        'Project Manager',
        'Engineer',
        'Site Supervisor',
        'Worker',
        'Auditor'
    ];

    const STANDARD_STAGES = [
        'Foundation',
        'Structural Work',
        'Roofing',
        'Electrical',
        'Plumbing',
        'Finishing',
        'Final Inspection'
    ];

    function hoursAgo(h) {
        return new Date(Date.now() - h * 3600 * 1000).toISOString();
    }

    function daysFromNow(d) {
        const dt = new Date(Date.now() + d * 86400 * 1000);
        return dt.toISOString().split('T')[0];
    }

    /* ------------------------------------------------------------------------
       DEFAULT SEEDED DATASET (Realistic Construction Management Records)
       ------------------------------------------------------------------------ */
    function buildDefaultSeed() {
        const users = [
            {
                id: 'USR-001',
                name: 'Vikram Deshmukh',
                email: 'owner@buildflow.demo',
                password: 'Password@123',
                role: 'Owner',
                department: 'Executive Board',
                phone: '+91 98201 44100',
                status: 'Active',
                joinedAt: '2025-01-12',
                avatarInitials: 'VD'
            },
            {
                id: 'USR-002',
                name: 'Ananya Sharma',
                email: 'pm@buildflow.demo',
                password: 'Password@123',
                role: 'Project Manager',
                department: 'Capital Projects',
                phone: '+91 98201 44102',
                status: 'Active',
                joinedAt: '2025-02-04',
                avatarInitials: 'AS'
            },
            {
                id: 'USR-003',
                name: 'Rohan Kulkarni',
                email: 'engineer@buildflow.demo',
                password: 'Password@123',
                role: 'Engineer',
                department: 'Structural Engineering',
                phone: '+91 98201 44103',
                status: 'Active',
                joinedAt: '2025-03-19',
                avatarInitials: 'RK'
            },
            {
                id: 'USR-004',
                name: 'Mahesh Patel',
                email: 'supervisor@buildflow.demo',
                password: 'Password@123',
                role: 'Site Supervisor',
                department: 'Field Operations',
                phone: '+91 98201 44104',
                status: 'Active',
                joinedAt: '2025-04-08',
                avatarInitials: 'MP'
            },
            {
                id: 'USR-005',
                name: 'Suresh Verma',
                email: 'worker@buildflow.demo',
                password: 'Password@123',
                role: 'Worker',
                department: 'MEP & Concrete Crew',
                phone: '+91 98201 44105',
                status: 'Active',
                joinedAt: '2025-05-15',
                avatarInitials: 'SV'
            },
            {
                id: 'USR-006',
                name: 'Meera Nair',
                email: 'auditor@buildflow.demo',
                password: 'Password@123',
                role: 'Auditor',
                department: 'Compliance & Quality',
                phone: '+91 98201 44106',
                status: 'Active',
                joinedAt: '2025-06-01',
                avatarInitials: 'MN'
            }
        ];

        const permissions = {
            'Owner': {
                view: true, create: true, edit: true, delete: true,
                approve: true, reject: true, manage_users: true,
                manage_permissions: true, view_audit_logs: true
            },
            'Project Manager': {
                view: true, create: true, edit: true, delete: false,
                approve: true, reject: true, manage_users: true,
                manage_permissions: false, view_audit_logs: true
            },
            'Engineer': {
                view: true, create: true, edit: true, delete: false,
                approve: true, reject: true, manage_users: false,
                manage_permissions: false, view_audit_logs: false
            },
            'Site Supervisor': {
                view: true, create: true, edit: true, delete: false,
                approve: false, reject: false, manage_users: false,
                manage_permissions: false, view_audit_logs: false
            },
            'Worker': {
                view: true, create: false, edit: false, delete: false,
                approve: false, reject: false, manage_users: false,
                manage_permissions: false, view_audit_logs: false
            },
            'Auditor': {
                view: true, create: false, edit: false, delete: false,
                approve: false, reject: false, manage_users: false,
                manage_permissions: false, view_audit_logs: true
            }
        };

        const projects = [
            {
                id: 'PRJ-101',
                code: 'BF-MCT-26',
                name: 'Meridian Commercial Tower',
                client: 'Meridian Urban Realty',
                location: 'Ahmedabad, GJ',
                budget: 48500000,
                spent: 31200000,
                status: 'In Progress',
                startDate: '2026-01-15',
                deadline: daysFromNow(95),
                managerId: 'USR-002',
                teamIds: ['USR-001', 'USR-002', 'USR-003', 'USR-004', 'USR-005', 'USR-006'],
                description: '18-story LEED Gold commercial headquarters with twin basement parking and seismic-damped steel core.',
                stages: [
                    {
                        id: 'STG-101-1', name: 'Foundation', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-03-10', approvalStatus: 'Approved',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Soil bearing capacity test certified', done: true },
                            { label: 'Deep pile reinforcement cage inspected', done: true },
                            { label: 'M40 concrete slump & cube test passed', done: true }
                        ],
                        evidence: [{ name: 'Foundation_Cube_Report.pdf', type: 'application/pdf', uploadedBy: 'Mahesh Patel', date: '2026-03-08' }],
                        history: [{ date: '2026-03-09', note: 'Stage approved by Rohan Kulkarni & Ananya Sharma' }]
                    },
                    {
                        id: 'STG-101-2', name: 'Structural Work', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-06-20', approvalStatus: 'Approved',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Core shear wall rebar verified', done: true },
                            { label: 'Post-tensioned slab stressing complete', done: true },
                            { label: 'Laser plumb alignment within 4mm tolerance', done: true }
                        ],
                        evidence: [{ name: 'Slab_18_Inspection.jpg', type: 'image/jpeg', uploadedBy: 'Mahesh Patel', date: '2026-06-18' }],
                        history: [{ date: '2026-06-19', note: 'Structural sign-off recorded' }]
                    },
                    {
                        id: 'STG-101-3', name: 'Roofing', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-08-15', approvalStatus: 'Approved',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Waterproofing membrane ponding test (72h)', done: true },
                            { label: 'Solar array anchor pedestals bolted', done: true }
                        ],
                        evidence: [],
                        history: [{ date: '2026-08-14', note: 'Waterproofing certified' }]
                    },
                    {
                        id: 'STG-101-4', name: 'Electrical', status: 'In Progress', progress: 72,
                        supervisorId: 'USR-004', dueDate: daysFromNow(-4), approvalStatus: 'Pending Approval',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Main LT switchgear installed in utility vault', done: true },
                            { label: 'Floor 1-14 busbar risers insulated', done: true },
                            { label: 'Emergency generator ATS load test', done: false }
                        ],
                        evidence: [{ name: 'LT_Panel_ThermalScan.pdf', type: 'application/pdf', uploadedBy: 'Mahesh Patel', date: '2026-11-28' }],
                        history: [{ date: '2026-11-29', note: 'Submitted for mid-stage electrical clearance' }]
                    },
                    {
                        id: 'STG-101-5', name: 'Plumbing', status: 'In Progress', progress: 55,
                        supervisorId: 'USR-004', dueDate: daysFromNow(18), approvalStatus: 'Draft',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Hydrostatic pressure test on risers (10 bar)', done: true },
                            { label: 'Greywater treatment piping manifold', done: false }
                        ],
                        evidence: [],
                        history: []
                    },
                    {
                        id: 'STG-101-6', name: 'Finishing', status: 'Not Started', progress: 0,
                        supervisorId: 'USR-004', dueDate: daysFromNow(58), approvalStatus: 'Draft',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Curtain wall acoustic caulking', done: false },
                            { label: 'Lobby granite cladding', done: false }
                        ],
                        evidence: [],
                        history: []
                    },
                    {
                        id: 'STG-101-7', name: 'Final Inspection', status: 'Not Started', progress: 0,
                        supervisorId: 'USR-004', dueDate: daysFromNow(90), approvalStatus: 'Draft',
                        rejectionReason: '',
                        checklist: [
                            { label: 'Fire safety NOC & sprinkler discharge audit', done: false },
                            { label: 'Occupancy certificate dossier compiled', done: false }
                        ],
                        evidence: [],
                        history: []
                    }
                ]
            },
            {
                id: 'PRJ-102',
                code: 'BF-ALH-26',
                name: 'Apex Automated Logistics Hub',
                client: 'Apex Freight Corp',
                location: 'Sanand Industrial Corridor, GJ',
                budget: 27400000,
                spent: 19800000,
                status: 'In Progress',
                startDate: '2026-03-01',
                deadline: daysFromNow(45),
                managerId: 'USR-002',
                teamIds: ['USR-001', 'USR-002', 'USR-003', 'USR-004', 'USR-005'],
                description: '140,000 sq ft pre-engineered steel warehouse with laser-screeded superflat flooring and 24 automated loading docks.',
                stages: [
                    {
                        id: 'STG-102-1', name: 'Foundation', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-04-20', approvalStatus: 'Approved',
                        rejectionReason: '', checklist: [{ label: 'Subgrade compaction 98% Proctor', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-102-2', name: 'Structural Work', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-07-05', approvalStatus: 'Approved',
                        rejectionReason: '', checklist: [{ label: 'PEB portal frame torque verification', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-102-3', name: 'Roofing', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-08-30', approvalStatus: 'Approved',
                        rejectionReason: '', checklist: [{ label: 'Standing-seam skylight sealing', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-102-4', name: 'Electrical', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-10-12', approvalStatus: 'Approved',
                        rejectionReason: '', checklist: [{ label: 'High-bay LED grid & EV dock chargers', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-102-5', name: 'Plumbing', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-11-01', approvalStatus: 'Approved',
                        rejectionReason: '', checklist: [{ label: 'Stormwater harvesting retention pits', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-102-6', name: 'Finishing', status: 'In Progress', progress: 80,
                        supervisorId: 'USR-004', dueDate: daysFromNow(12), approvalStatus: 'Pending Approval',
                        rejectionReason: '', checklist: [{ label: 'Epoxy aisle striping & dock bumpers', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-102-7', name: 'Final Inspection', status: 'Not Started', progress: 0,
                        supervisorId: 'USR-004', dueDate: daysFromNow(40), approvalStatus: 'Draft',
                        rejectionReason: '', checklist: [{ label: 'FM2 floor flatness final laser scan', done: false }],
                        evidence: [], history: []
                    }
                ]
            },
            {
                id: 'PRJ-103',
                code: 'BF-GCH-26',
                name: 'Greenline Civic Hospital Wing',
                client: 'State Health Infrastructure Board',
                location: 'Gandhinagar, GJ',
                budget: 62000000,
                spent: 14500000,
                status: 'At Risk',
                startDate: '2026-07-10',
                deadline: daysFromNow(210),
                managerId: 'USR-002',
                teamIds: ['USR-001', 'USR-002', 'USR-003', 'USR-004', 'USR-006'],
                description: 'Critical-care surgical annex with negative-pressure HVAC corridors and medical gas redundancy.',
                stages: [
                    {
                        id: 'STG-103-1', name: 'Foundation', status: 'Completed', progress: 100,
                        supervisorId: 'USR-004', dueDate: '2026-09-25', approvalStatus: 'Approved',
                        rejectionReason: '', checklist: [{ label: 'Raft foundation thermal curing log', done: true }],
                        evidence: [], history: []
                    },
                    {
                        id: 'STG-103-2', name: 'Structural Work', status: 'In Progress', progress: 42,
                        supervisorId: 'USR-004', dueDate: daysFromNow(-8), approvalStatus: 'Rejected',
                        rejectionReason: 'Rebar spacing on Grid C4 deviated by 18mm from Rev 2.1 structural blueprint.',
                        checklist: [{ label: 'Grid C4 shear column rework', done: false }],
                        evidence: [], history: [{ date: '2026-11-26', note: 'Rejected by Rohan Kulkarni pending rebar correction' }]
                    },
                    { id: 'STG-103-3', name: 'Roofing', status: 'Not Started', progress: 0, supervisorId: 'USR-004', dueDate: daysFromNow(65), approvalStatus: 'Draft', rejectionReason: '', checklist: [], evidence: [], history: [] },
                    { id: 'STG-103-4', name: 'Electrical', status: 'Not Started', progress: 0, supervisorId: 'USR-004', dueDate: daysFromNow(105), approvalStatus: 'Draft', rejectionReason: '', checklist: [], evidence: [], history: [] },
                    { id: 'STG-103-5', name: 'Plumbing', status: 'Not Started', progress: 0, supervisorId: 'USR-004', dueDate: daysFromNow(120), approvalStatus: 'Draft', rejectionReason: '', checklist: [], evidence: [], history: [] },
                    { id: 'STG-103-6', name: 'Finishing', status: 'Not Started', progress: 0, supervisorId: 'USR-004', dueDate: daysFromNow(170), approvalStatus: 'Draft', rejectionReason: '', checklist: [], evidence: [], history: [] },
                    { id: 'STG-103-7', name: 'Final Inspection', status: 'Not Started', progress: 0, supervisorId: 'USR-004', dueDate: daysFromNow(205), approvalStatus: 'Draft', rejectionReason: '', checklist: [], evidence: [], history: [] }
                ]
            },
            {
                id: 'PRJ-104',
                code: 'BF-RBR-25',
                name: 'Riverfront Pedestrian Overpass',
                client: 'Municipal Urban Development',
                location: 'Vadodara, GJ',
                budget: 18200000,
                spent: 17900000,
                status: 'Completed',
                startDate: '2025-05-01',
                deadline: '2026-09-30',
                managerId: 'USR-002',
                teamIds: ['USR-001', 'USR-002', 'USR-003', 'USR-004', 'USR-006'],
                description: 'Architectural truss pedestrian bridge with integrated LED balustrade and ADA ramp access.',
                stages: STANDARD_STAGES.map((stageName, idx) => ({
                    id: `STG-104-${idx + 1}`,
                    name: stageName,
                    status: 'Completed',
                    progress: 100,
                    supervisorId: 'USR-004',
                    dueDate: '2026-09-15',
                    approvalStatus: 'Approved',
                    rejectionReason: '',
                    checklist: [{ label: `${stageName} sign-off verified`, done: true }],
                    evidence: [],
                    history: []
                }))
            }
        ];

        const plans = [
            {
                id: 'PLN-201',
                projectId: 'PRJ-101',
                code: 'STR-MCT-014',
                title: 'Seismic Core Bracing & Slab Load Redistribution',
                discipline: 'Structural',
                currentVersion: 'v2.2',
                status: 'Pending Approval',
                critical: true,
                updatedBy: 'Rohan Kulkarni',
                updatedAt: hoursAgo(38),
                revisions: [
                    {
                        version: 'v1.0',
                        date: '2026-02-10',
                        author: 'Rohan Kulkarni',
                        status: 'Approved',
                        summary: 'Initial structural drawing package for Floors 1-18.'
                    },
                    {
                        version: 'v2.1',
                        date: '2026-06-04',
                        author: 'Rohan Kulkarni',
                        status: 'Approved',
                        summary: 'Adjusted mechanical shaft clearance on Level 12.'
                    },
                    {
                        version: 'v2.2',
                        date: '2026-12-02',
                        author: 'Rohan Kulkarni',
                        status: 'Pending Approval',
                        summary: 'Added 12% steel reinforcement around rooftop HVAC chiller plinths.'
                    }
                ]
            },
            {
                id: 'PLN-202',
                projectId: 'PRJ-103',
                code: 'MEP-GCH-009',
                title: 'Negative-Pressure ICU Ductwork & Medical Gas Risers',
                discipline: 'MEP',
                currentVersion: 'v1.3',
                status: 'Pending Approval',
                critical: true,
                updatedBy: 'Rohan Kulkarni',
                updatedAt: hoursAgo(82),
                revisions: [
                    {
                        version: 'v1.0',
                        date: '2026-08-12',
                        author: 'Rohan Kulkarni',
                        status: 'Approved',
                        summary: 'Baseline ICU mechanical routing.'
                    },
                    {
                        version: 'v1.3',
                        date: '2026-11-30',
                        author: 'Rohan Kulkarni',
                        status: 'Pending Approval',
                        summary: 'Rerouted O2 isolation valves away from electrical shaft B.'
                    }
                ]
            },
            {
                id: 'PLN-203',
                projectId: 'PRJ-102',
                code: 'ARC-ALH-004',
                title: 'Automated Dock Leveler Concrete Pit Specifications',
                discipline: 'Architectural',
                currentVersion: 'v3.0',
                status: 'Approved',
                critical: false,
                updatedBy: 'Ananya Sharma',
                updatedAt: hoursAgo(140),
                revisions: [
                    {
                        version: 'v3.0',
                        date: '2026-11-22',
                        author: 'Ananya Sharma',
                        status: 'Approved',
                        summary: 'Finalized pit tolerances for 24 hydraulic levelers.'
                    }
                ]
            }
        ];

        const approvals = [
            {
                id: 'APR-301',
                type: 'Plan Revision',
                resourceId: 'PLN-201',
                projectId: 'PRJ-101',
                title: 'Meridian Tower — Plan v2.2 Rooftop Chiller Plinth Reinforcement',
                submittedBy: 'Rohan Kulkarni',
                submittedAt: hoursAgo(38),
                status: 'In Review',
                priority: 'High',
                chain: [
                    { step: 1, role: 'Engineer', approver: 'Rohan Kulkarni', status: 'Approved', timestamp: hoursAgo(38), comment: 'Structural calculations verified.' },
                    { step: 2, role: 'Project Manager', approver: 'Ananya Sharma', status: 'Pending', timestamp: null, comment: '' },
                    { step: 3, role: 'Owner', approver: 'Vikram Deshmukh', status: 'Waiting', timestamp: null, comment: '' }
                ]
            },
            {
                id: 'APR-302',
                type: 'Plan Revision',
                resourceId: 'PLN-202',
                projectId: 'PRJ-103',
                title: 'Greenline Hospital — MEP v1.3 Medical Gas Valve Rerouting',
                submittedBy: 'Rohan Kulkarni',
                submittedAt: hoursAgo(82),
                status: 'In Review',
                priority: 'Critical',
                chain: [
                    { step: 1, role: 'Engineer', approver: 'Rohan Kulkarni', status: 'Approved', timestamp: hoursAgo(82), comment: 'Code compliance verified.' },
                    { step: 2, role: 'Project Manager', approver: 'Ananya Sharma', status: 'Approved', timestamp: hoursAgo(64), comment: 'Budget variance acceptable.' },
                    { step: 3, role: 'Owner', approver: 'Vikram Deshmukh', status: 'Pending', timestamp: null, comment: '' }
                ]
            },
            {
                id: 'APR-303',
                type: 'Stage Clearance',
                resourceId: 'STG-101-4',
                projectId: 'PRJ-101',
                title: 'Meridian Tower — Electrical Stage Mid-Point Clearance',
                submittedBy: 'Mahesh Patel',
                submittedAt: hoursAgo(54),
                status: 'In Review',
                priority: 'Medium',
                chain: [
                    { step: 1, role: 'Engineer', approver: 'Rohan Kulkarni', status: 'Pending', timestamp: null, comment: '' },
                    { step: 2, role: 'Project Manager', approver: 'Ananya Sharma', status: 'Waiting', timestamp: null, comment: '' }
                ]
            }
        ];

        const auditLogs = [
            {
                id: 'AUD-9001',
                timestamp: hoursAgo(2),
                user: 'Suresh Verma',
                role: 'Worker',
                action: 'Approve Plan Revision',
                resource: 'PLN-201 (v2.2)',
                permissionChecked: 'approve',
                decision: 'DENY',
                explanation: 'Role "Worker" does not hold the "approve" permission in the active RBAC matrix.'
            },
            {
                id: 'AUD-9002',
                timestamp: hoursAgo(6),
                user: 'Ananya Sharma',
                role: 'Project Manager',
                action: 'Edit Project Budget',
                resource: 'PRJ-102 (Apex Logistics Hub)',
                permissionChecked: 'edit',
                decision: 'ALLOW',
                explanation: 'Role "Project Manager" holds active "edit" permission for assigned projects.'
            },
            {
                id: 'AUD-9003',
                timestamp: hoursAgo(12),
                user: 'Meera Nair',
                role: 'Auditor',
                action: 'Export Compliance Ledger',
                resource: 'Audit Logs (CSV)',
                permissionChecked: 'view_audit_logs',
                decision: 'ALLOW',
                explanation: 'Role "Auditor" is explicitly authorized for read-only audit inspection and export.'
            },
            {
                id: 'AUD-9004',
                timestamp: hoursAgo(19),
                user: 'Mahesh Patel',
                role: 'Site Supervisor',
                action: 'Delete Project Record',
                resource: 'PRJ-103 (Greenline Hospital)',
                permissionChecked: 'delete',
                decision: 'DENY',
                explanation: 'Destructive action blocked. Role "Site Supervisor" lacks the "delete" permission.'
            },
            {
                id: 'AUD-9005',
                timestamp: hoursAgo(38),
                user: 'Rohan Kulkarni',
                role: 'Engineer',
                action: 'Submit Plan Revision v2.2',
                resource: 'PLN-201',
                permissionChecked: 'create',
                decision: 'ALLOW',
                explanation: 'Role "Engineer" holds "create" permission; triggered 3-tier approval chain.'
            }
        ];

        const notifications = [
            {
                id: 'NTF-401',
                type: 'bottleneck',
                severity: 'amber',
                title: 'Approval Bottleneck Detected (>72h)',
                message: 'PLN-202 (Greenline Hospital MEP v1.3) has awaited Owner sign-off for 64+ hours.',
                targetRoles: ['Owner', 'Project Manager', 'Auditor'],
                timestamp: hoursAgo(3),
                read: false
            },
            {
                id: 'NTF-402',
                type: 'security',
                severity: 'red',
                title: 'Unauthorized Action Attempt Blocked',
                message: 'Worker account (Suresh Verma) attempted to approve Plan PLN-201. Access denied and logged.',
                targetRoles: ['Owner', 'Project Manager', 'Auditor'],
                timestamp: hoursAgo(2),
                read: false
            },
            {
                id: 'NTF-403',
                type: 'stage',
                severity: 'amber',
                title: 'Stage Rejected — Rework Required',
                message: 'Greenline Hospital Structural Work rejected due to Grid C4 rebar deviation.',
                targetRoles: ['Owner', 'Project Manager', 'Engineer', 'Site Supervisor'],
                timestamp: hoursAgo(24),
                read: false
            },
            {
                id: 'NTF-404',
                type: 'handover',
                severity: 'forest',
                title: 'Site Shift Handover Ready for Review',
                message: 'Evening safety checklist logged for Meridian Commercial Tower Electrical Wing.',
                targetRoles: ['Project Manager', 'Site Supervisor'],
                timestamp: hoursAgo(9),
                read: true
            }
        ];

        const tempPasses = [
            {
                id: 'TMP-501',
                userId: 'USR-004',
                userName: 'Mahesh Patel',
                grantedBy: 'Vikram Deshmukh',
                permissions: ['approve'],
                reason: 'Weekend concrete pour sign-off while Lead Engineer is offsite.',
                startTime: hoursAgo(4),
                expiryTime: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
                status: 'Active'
            }
        ];

        const handovers = [
            {
                id: 'HND-601',
                projectId: 'PRJ-101',
                projectName: 'Meridian Commercial Tower',
                fromSupervisor: 'Mahesh Patel',
                toSupervisor: 'Ananya Sharma (Acting Cover)',
                pendingTasks: 'Complete ATS load test sign-off on Floor 14; inspect crane wind-sensor calibration.',
                notes: 'All electrical isolation locks on Panel B-3 verified and tagged.',
                createdAt: hoursAgo(9),
                acknowledged: false
            }
        ];

        const settings = {
            organizationName: 'BUILDFLOW Infrastructure Group',
            bottleneckThresholdHours: 48,
            requireDualApprovalForCriticalPlans: true,
            autoLogAllDenials: true,
            compactTables: false
        };

        const payments = [
            {
                id: 'PAY-1001',
                projectId: 'PRJ-101',
                vendor: 'Apex Ready-Mix Concrete',
                description: 'M40 concrete supply — foundation works',
                amount: 1850000,
                dueDate: daysFromNow(-5),
                status: 'Overdue',
                method: '',
                reference: '',
                createdAt: hoursAgo(24 * 20),
                paidAt: null
            },
            {
                id: 'PAY-1002',
                projectId: 'PRJ-102',
                vendor: 'Northstar Electrical Systems',
                description: 'Main distribution panels — milestone 2',
                amount: 960000,
                dueDate: daysFromNow(5),
                status: 'Pending',
                method: '',
                reference: '',
                createdAt: hoursAgo(24 * 7),
                paidAt: null
            },
            {
                id: 'PAY-1003',
                projectId: 'PRJ-103',
                vendor: 'Civic Steel Fabricators',
                description: 'Structural steel fabrication — progress claim',
                amount: 2475000,
                dueDate: daysFromNow(14),
                status: 'Pending',
                method: '',
                reference: '',
                createdAt: hoursAgo(24 * 3),
                paidAt: null
            },
            {
                id: 'PAY-1004',
                projectId: 'PRJ-101',
                vendor: 'Surveyline Geomatics',
                description: 'Site survey and setting-out services',
                amount: 125000,
                dueDate: daysFromNow(-12),
                status: 'Paid',
                method: 'Bank Transfer',
                reference: 'DEMO-TRX-80421',
                createdAt: hoursAgo(24 * 28),
                paidAt: hoursAgo(24 * 10)
            }
        ];

        return {
            users,
            permissions,
            permHistory: [
                {
                    id: 'PMH-001',
                    timestamp: hoursAgo(72),
                    changedBy: 'Vikram Deshmukh',
                    role: 'Auditor',
                    permission: 'view_audit_logs',
                    previousValue: false,
                    newValue: true,
                    note: 'Enabled independent Q4 compliance review.'
                }
            ],
            projects,
            payments,
            plans,
            approvals,
            auditLogs,
            notifications,
            tempPasses,
            emergencyLogs: [],
            handovers,
            settings
        };
    }

    /* ------------------------------------------------------------------------
       SAFE LOCALSTORAGE READ / WRITE WITH QUOTA & RECOVERY HANDLING
       ------------------------------------------------------------------------ */
    function safeRead(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (raw === null || raw === undefined) return fallback;
            const parsed = JSON.parse(raw);
            if (parsed === null || parsed === undefined) return fallback;
            if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback;
            if (fallback && typeof fallback === 'object' && !Array.isArray(fallback)) {
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
            }
            return parsed;
        } catch (err) {
            console.warn(`[BuildFlowStore] Corrupted data in "${key}", restoring fallback.`, err);
            return fallback;
        }
    }

    function safeWrite(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return { ok: true };
        } catch (err) {
            if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
                console.error('[BuildFlowStore] LocalStorage quota exceeded.', err);
                return {
                    ok: false,
                    error: 'Browser storage quota exceeded. Remove large attachments or reset demo data.'
                };
            }
            console.error(`[BuildFlowStore] Write failed for "${key}".`, err);
            return { ok: false, error: 'Unable to save to browser storage.' };
        }
    }

    function init(forceReset = false) {
        const existingVersion = localStorage.getItem(KEYS.VERSION);
        const hasUsers = Boolean(localStorage.getItem(KEYS.USERS));
        let usersAreValid = false;
        if (hasUsers) {
            try {
                const parsedUsers = JSON.parse(localStorage.getItem(KEYS.USERS));
                usersAreValid = Array.isArray(parsedUsers);
            } catch {
                usersAreValid = false;
            }
        }

        if (forceReset || existingVersion !== SCHEMA_VERSION || !hasUsers || !usersAreValid) {
            const seed = buildDefaultSeed();
            safeWrite(KEYS.USERS, seed.users);
            safeWrite(KEYS.PERMISSIONS, seed.permissions);
            safeWrite(KEYS.PERM_HISTORY, seed.permHistory);
            safeWrite(KEYS.PROJECTS, seed.projects);
            safeWrite(KEYS.PAYMENTS, seed.payments);
            safeWrite(KEYS.PLANS, seed.plans);
            safeWrite(KEYS.APPROVALS, seed.approvals);
            safeWrite(KEYS.AUDIT_LOGS, seed.auditLogs);
            safeWrite(KEYS.NOTIFICATIONS, seed.notifications);
            safeWrite(KEYS.TEMP_PASSES, seed.tempPasses);
            safeWrite(KEYS.EMERGENCY_LOGS, seed.emergencyLogs);
            safeWrite(KEYS.HANDOVERS, seed.handovers);
            safeWrite(KEYS.SETTINGS, seed.settings);
            localStorage.setItem(KEYS.VERSION, SCHEMA_VERSION);
            if (forceReset) {
                localStorage.removeItem(KEYS.SESSION);
                sessionStorage.removeItem(KEYS.SESSION);
            }
        }
        if (!forceReset && !localStorage.getItem(KEYS.PAYMENTS)) {
            safeWrite(KEYS.PAYMENTS, buildDefaultSeed().payments);
        }
    }

    /* ------------------------------------------------------------------------
       AUDIT LOG HELPER & METRICS CALCULATOR
       ------------------------------------------------------------------------ */
    function appendAuditLog(entry) {
        const logs = safeRead(KEYS.AUDIT_LOGS, []);
        const record = {
            id: `AUD-${Date.now().toString().slice(-5)}`,
            timestamp: new Date().toISOString(),
            user: entry.user || 'Anonymous',
            role: entry.role || 'Guest',
            action: entry.action || 'Unknown Action',
            resource: entry.resource || 'System',
            permissionChecked: entry.permissionChecked || 'authentication',
            decision: entry.decision || 'ALLOW',
            explanation: entry.explanation || ''
        };
        logs.unshift(record);
        safeWrite(KEYS.AUDIT_LOGS, logs.slice(0, 500));
        return record;
    }

    function calculateProjectHealth(project) {
        if (!project || !Array.isArray(project.stages) || project.stages.length === 0) return 100;
        const avgProgress = project.stages.reduce((sum, s) => sum + (Number(s.progress) || 0), 0) / project.stages.length;
        const today = new Date().toISOString().split('T')[0];

        const overdueStages = project.stages.filter(
            (s) => s.status !== 'Completed' && s.dueDate && s.dueDate < today
        ).length;
        const rejectedStages = project.stages.filter((s) => s.approvalStatus === 'Rejected').length;
        const pendingStages = project.stages.filter((s) => s.approvalStatus === 'Pending Approval').length;

        let score = 100;
        score -= overdueStages * 14;
        score -= rejectedStages * 16;
        score -= pendingStages * 5;
        if (project.status === 'At Risk') score -= 8;
        if (project.status === 'Completed') score = 98;

        const blended = Math.round(Math.max(18, Math.min(100, score * 0.75 + avgProgress * 0.25)));
        return project.status === 'Completed' ? 100 : blended;
    }

    function getPortfolioMetrics() {
        const projects = safeRead(KEYS.PROJECTS, []);
        const approvals = safeRead(KEYS.APPROVALS, []);
        const auditLogs = safeRead(KEYS.AUDIT_LOGS, []);
        const today = new Date().toISOString().split('T')[0];

        let totalProgress = 0;
        let overdueStages = 0;

        projects.forEach((p) => {
            const stages = p.stages || [];
            const pAvg = stages.length
                ? stages.reduce((acc, s) => acc + (s.progress || 0), 0) / stages.length
                : 0;
            totalProgress += pAvg;
            overdueStages += stages.filter((s) => s.status !== 'Completed' && s.dueDate < today).length;
        });

        return {
            totalProjects: projects.length,
            activeProjects: projects.filter((p) => p.status !== 'Completed').length,
            completedProjects: projects.filter((p) => p.status === 'Completed').length,
            pendingApprovals: approvals.filter((a) => a.status === 'In Review').length,
            overdueStages,
            avgPortfolioProgress: projects.length ? Math.round(totalProgress / projects.length) : 0,
            deniedSecurityEvents: auditLogs.filter((l) => l.decision === 'DENY').length
        };
    }

    // Initialize immediately on load
    init(false);

    // Public API
    global.BuildFlowStore = {
        KEYS,
        ROLES,
        PERMISSION_LIST,
        STANDARD_STAGES,
        init,
        resetDemoData: () => init(true),
        get: safeRead,
        set: safeWrite,
        getUsers: () => safeRead(KEYS.USERS, []),
        saveUsers: (users) => safeWrite(KEYS.USERS, users),
        getPermissions: () => safeRead(KEYS.PERMISSIONS, {}),
        savePermissions: (perms) => safeWrite(KEYS.PERMISSIONS, perms),
        getProjects: () => safeRead(KEYS.PROJECTS, []),
        saveProjects: (projects) => safeWrite(KEYS.PROJECTS, projects),
        getPayments: () => safeRead(KEYS.PAYMENTS, []),
        savePayments: (payments) => safeWrite(KEYS.PAYMENTS, payments),
        getPlans: () => safeRead(KEYS.PLANS, []),
        savePlans: (plans) => safeWrite(KEYS.PLANS, plans),
        getApprovals: () => safeRead(KEYS.APPROVALS, []),
        saveApprovals: (approvals) => safeWrite(KEYS.APPROVALS, approvals),
        getAuditLogs: () => safeRead(KEYS.AUDIT_LOGS, []),
        appendAuditLog,
        getNotifications: () => safeRead(KEYS.NOTIFICATIONS, []),
        saveNotifications: (items) => safeWrite(KEYS.NOTIFICATIONS, items),
        getTempPasses: () => safeRead(KEYS.TEMP_PASSES, []),
        saveTempPasses: (passes) => safeWrite(KEYS.TEMP_PASSES, passes),
        getHandovers: () => safeRead(KEYS.HANDOVERS, []),
        saveHandovers: (items) => safeWrite(KEYS.HANDOVERS, items),
        getSettings: () => safeRead(KEYS.SETTINGS, {}),
        saveSettings: (settings) => safeWrite(KEYS.SETTINGS, settings),
        calculateProjectHealth,
        getPortfolioMetrics
    };
})(window);