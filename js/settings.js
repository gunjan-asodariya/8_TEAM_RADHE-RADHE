/* ==========================================================================
   BUILDFLOW — SETTINGS & CENTRALIZED DOWNLOADABLE REPORTS HUB
   Generates downloadable CSV reports for Audit Logs, Project Status,
   Approval History, and Security Incidents, plus Governance & Storage controls.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function computeLocalStorageMetrics() {
        const keys = Object.values(window.BuildFlowStore.KEYS);
        let totalBytes = 0;
        const breakdown = [];

        keys.forEach((k) => {
            const val = localStorage.getItem(k) || '';
            const bytes = (k.length + val.length) * 2; // UTF-16 estimation
            totalBytes += bytes;
            breakdown.push({
                key: k.replace('bf_', ''),
                kb: (bytes / 1024).toFixed(1)
            });
        });

        const quotaBytes = 5 * 1024 * 1024; // ~5 MB typical browser quota
        return {
            totalKb: (totalBytes / 1024).toFixed(1),
            percent: Math.min(100, Math.max(1, ((totalBytes / quotaBytes) * 100).toFixed(1))),
            breakdown
        };
    }

    function buildSecurityIncidentsRows() {
        const auditDenials = window.BuildFlowStore.getAuditLogs()
            .filter((l) => l.decision === 'DENY')
            .map((l) => [l.id, l.timestamp, 'Denied Action', 'HIGH', `${l.user} (${l.role})`, l.action, l.explanation]);

        const emergency = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.EMERGENCY_LOGS, [])
            .map((e) => [e.id, e.startTime, 'Emergency Protocol', 'CRITICAL', `${e.userName} (${e.userRole})`, `Break-Glass (${e.durationMinutes}m) — ${e.status}`, e.reason]);

        const permChanges = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.PERM_HISTORY, [])
            .map((h) => [h.id, h.timestamp, 'Permission Change', 'MEDIUM', h.changedBy, `${h.role}: ${h.permission}`, h.note]);

        const passes = window.BuildFlowPermissions.syncTempPasses()
            .map((p) => [p.id, p.startTime, 'Temporary Pass', 'MEDIUM', `${p.grantedBy} -> ${p.userName}`, `[${(p.permissions || []).join('; ')}] (${p.status})`, p.reason]);

        return [...auditDenials, ...emergency, ...permChanges, ...passes]
            .sort((a, b) => new Date(b[1]).getTime() - new Date(a[1]).getTime());
    }

    function initSettingsPage() {
        const root = document.getElementById('settingsPageRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'settings',
            pageTitle: 'Workspace Settings & Reports Hub',
            breadcrumb: 'Workspace / Settings & Reports'
        });
        if (!user) return;

        function downloadReport(type) {
            const dateStamp = new Date().toISOString().split('T')[0];

            if (type === 'audit') {
                const perm = window.BuildFlowPermissions.authorizeAction({
                    permission: 'view_audit_logs',
                    actionName: 'Download Audit Logs CSV Report',
                    resource: 'Reports Hub / Audit Logs',
                    showExplainerOnDeny: true
                });
                if (!perm.allowed) return;

                const logs = window.BuildFlowStore.getAuditLogs();
                const rows = logs.map((l) => [
                    l.id, l.timestamp, l.user, l.role, l.action, l.resource, l.permissionChecked, l.decision, l.explanation
                ]);
                window.BuildFlowApp.exportCSV(
                    `buildflow-audit-logs-${dateStamp}.csv`,
                    ['Log ID', 'Timestamp', 'User', 'Role', 'Action', 'Resource', 'Permission Checked', 'Decision', 'Explanation'],
                    rows
                );
                window.BuildFlowAuth.showToast('Audit Report Downloaded', `Exported ${rows.length} audit log records.`, 'success');
            }

            if (type === 'projects') {
                const projects = window.BuildFlowStore.getProjects();
                const today = dateStamp;
                const rows = projects.map((p) => {
                    const stages = p.stages || [];
                    const avg = stages.length ? Math.round(stages.reduce((a, s) => a + (s.progress || 0), 0) / stages.length) : 0;
                    const overdue = stages.filter((s) => s.status !== 'Completed' && s.dueDate && s.dueDate < today).length;
                    return [
                        p.id, p.code, p.name, p.client, p.location, p.status,
                        `${avg}%`, window.BuildFlowStore.calculateProjectHealth(p),
                        overdue, p.budget, p.spent, p.deadline
                    ];
                });
                window.BuildFlowApp.exportCSV(
                    `buildflow-project-status-${dateStamp}.csv`,
                    ['Project ID', 'Code', 'Name', 'Client', 'Location', 'Status', 'Completion', 'Health Score', 'Overdue Stages', 'Budget (INR)', 'Spent (INR)', 'Deadline'],
                    rows
                );
                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: 'Download Project Status CSV Report',
                    resource: `${rows.length} Construction Projects`,
                    permissionChecked: 'view',
                    decision: 'ALLOW',
                    explanation: 'Generated downloadable project status CSV from Reports Hub.'
                });
                window.BuildFlowAuth.showToast('Project Report Downloaded', `Exported ${rows.length} project status records.`, 'success');
            }

            if (type === 'approvals') {
                const approvals = window.BuildFlowStore.getApprovals();
                const rows = approvals.map((a) => {
                    const chain = a.chain || [];
                    const cleared = chain.filter((s) => s.status === 'Approved').length;
                    const pending = chain.find((s) => s.status === 'Pending');
                    return [
                        a.id, a.type, a.resourceId, a.title, a.priority, a.status,
                        a.submittedBy, a.submittedAt, `${cleared}/${chain.length}`,
                        pending ? `${pending.role} (${pending.approver})` : 'Resolved',
                        a.rejectionReason || ''
                    ];
                });
                window.BuildFlowApp.exportCSV(
                    `buildflow-approval-history-${dateStamp}.csv`,
                    ['Approval ID', 'Type', 'Resource ID', 'Title', 'Priority', 'Status', 'Submitted By', 'Submitted At', 'Chain Progress', 'Pending Approver', 'Rejection Reason'],
                    rows
                );
                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: 'Download Approval History CSV Report',
                    resource: `${rows.length} Approval Chains`,
                    permissionChecked: 'view',
                    decision: 'ALLOW',
                    explanation: 'Generated downloadable approval history CSV from Reports Hub.'
                });
                window.BuildFlowAuth.showToast('Approval Report Downloaded', `Exported ${rows.length} approval chain records.`, 'success');
            }

            if (type === 'incidents') {
                const perm = window.BuildFlowPermissions.authorizeAction({
                    permission: 'view_audit_logs',
                    actionName: 'Download Security Incidents CSV Report',
                    resource: 'Reports Hub / Security Incidents',
                    showExplainerOnDeny: true
                });
                if (!perm.allowed) return;

                const rows = buildSecurityIncidentsRows();
                window.BuildFlowApp.exportCSV(
                    `buildflow-security-incidents-${dateStamp}.csv`,
                    ['Incident Ref', 'Timestamp', 'Category', 'Severity', 'Actor', 'Event Title', 'Details'],
                    rows
                );
                window.BuildFlowAuth.showToast('Security Report Downloaded', `Exported ${rows.length} security incident records.`, 'success');
            }
        }

        function exportWorkspaceJsonBackup() {
            const snapshot = {};
            Object.entries(window.BuildFlowStore.KEYS).forEach(([label, storageKey]) => {
                if (label !== 'SESSION') {
                    snapshot[label] = window.BuildFlowStore.get(storageKey, null);
                }
            });
            const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `buildflow-workspace-backup-${new Date().toISOString().split('T')[0]}.json`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            window.BuildFlowAuth.showToast('JSON Snapshot Exported', 'Full LocalStorage workspace backup downloaded.', 'forest');
        }

        function render() {
            const settings = window.BuildFlowStore.getSettings();
            const storage = computeLocalStorageMetrics();
            const auditCount = window.BuildFlowStore.getAuditLogs().length;
            const projectCount = window.BuildFlowStore.getProjects().length;
            const approvalCount = window.BuildFlowStore.getApprovals().length;
            const incidentCount = buildSecurityIncidentsRows().length;

            root.innerHTML = `
        <!-- Centralized Downloadable Reports Hub -->
        <section class="panel" style="margin-bottom:22px;">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">Downloadable Reports Hub (CSV Compliance Suite)</h2>
              <p class="panel__subtitle">Generate real-time CSV exports calculated directly from live BUILDFLOW LocalStorage records</p>
            </div>
            <span class="badge badge-forest">4 Standard Reports</span>
          </div>
          <div class="panel__body">
            <div class="reports-grid">
              <article class="report-card">
                <div class="report-card__top">
                  <div>
                    <h3 style="font-size:1rem;margin-bottom:4px;">Audit Logs Report</h3>
                    <p style="font-size:0.82rem;color:var(--concrete-500);">Complete ledger of user actions, role checks, ALLOW/DENY verdicts, and rationale explanations.</p>
                  </div>
                  <div class="report-card__icon"><i data-lucide="scroll-text"></i></div>
                </div>
                <div class="report-card__footer">
                  <span class="mono" style="font-size:0.75rem;color:var(--concrete-500);">${auditCount} records • Requires view_audit_logs</span>
                  <button type="button" class="btn btn-primary btn-sm" data-download-report="audit">
                    <i data-lucide="download"></i> Download CSV
                  </button>
                </div>
              </article>

              <article class="report-card">
                <div class="report-card__top">
                  <div>
                    <h3 style="font-size:1rem;margin-bottom:4px;">Project Status & Health Report</h3>
                    <p style="font-size:0.82rem;color:var(--concrete-500);">Portfolio overview with 7-stage completion percentages, Health Scores, budgets, and overdue stages.</p>
                  </div>
                  <div class="report-card__icon"><i data-lucide="building-2"></i></div>
                </div>
                <div class="report-card__footer">
                  <span class="mono" style="font-size:0.75rem;color:var(--concrete-500);">${projectCount} projects • Live Health Index</span>
                  <button type="button" class="btn btn-primary btn-sm" data-download-report="projects">
                    <i data-lucide="download"></i> Download CSV
                  </button>
                </div>
              </article>

              <article class="report-card">
                <div class="report-card__top">
                  <div>
                    <h3 style="font-size:1rem;margin-bottom:4px;">Approval History Report</h3>
                    <p style="font-size:0.82rem;color:var(--concrete-500);">Multi-level plan revision and stage clearance chains, pending approvers, and rejection reasons.</p>
                  </div>
                  <div class="report-card__icon report-card__icon--amber"><i data-lucide="git-pull-request"></i></div>
                </div>
                <div class="report-card__footer">
                  <span class="mono" style="font-size:0.75rem;color:var(--concrete-500);">${approvalCount} workflows • Full chain trace</span>
                  <button type="button" class="btn btn-primary btn-sm" data-download-report="approvals">
                    <i data-lucide="download"></i> Download CSV
                  </button>
                </div>
              </article>

              <article class="report-card">
                <div class="report-card__top">
                  <div>
                    <h3 style="font-size:1rem;margin-bottom:4px;">Security Incidents Report</h3>
                    <p style="font-size:0.82rem;color:var(--concrete-500);">Unified export of refused access attempts, break-glass overrides, temp passes, and RBAC edits.</p>
                  </div>
                  <div class="report-card__icon report-card__icon--red"><i data-lucide="shield-alert"></i></div>
                </div>
                <div class="report-card__footer">
                  <span class="mono" style="font-size:0.75rem;color:var(--concrete-500);">${incidentCount} events • Requires view_audit_logs</span>
                  <button type="button" class="btn btn-primary btn-sm" data-download-report="incidents">
                    <i data-lucide="download"></i> Download CSV
                  </button>
                </div>
              </article>
            </div>
          </div>
        </section>

        <!-- Governance Preferences & LocalStorage Manager -->
        <section class="dashboard-grid dashboard-grid--equal">
          <!-- Governance Settings Form -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Workspace Governance & Display Settings</h3>
                <p class="panel__subtitle">Configure Bottleneck SLA thresholds, security alerting, and table density</p>
              </div>
            </div>
            <div class="panel__body">
              <form id="workspaceSettingsForm">
                <div class="form-group">
                  <label class="form-label" for="setOrgName">Organization Name</label>
                  <input type="text" id="setOrgName" class="form-control" value="${esc(settings.organizationName || 'BUILDFLOW Infrastructure Group')}" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="setBottleneckHours">Approval Bottleneck Detector Threshold (Hours)</label>
                  <input type="number" id="setBottleneckHours" class="form-control mono" min="4" max="240" value="${Number(settings.bottleneckThresholdHours) || 48}" />
                  <span class="form-hint">Approvals open longer than this SLA trigger Bottleneck warnings in Dashboard & Approval Center.</span>
                </div>

                <div class="setting-row">
                  <div>
                    <div class="setting-row__title">Require Multi-Level Approval for Critical Plans</div>
                    <div class="setting-row__desc">Enforces 3-tier Engineer → Project Manager → Owner sign-off on critical blueprints.</div>
                  </div>
                  <label class="bf-switch">
                    <input type="checkbox" id="setDualApproval" ${settings.requireDualApprovalForCriticalPlans !== false ? 'checked' : ''} />
                    <span class="bf-switch__track"></span>
                  </label>
                </div>

                <div class="setting-row">
                  <div>
                    <div class="setting-row__title">Auto-Alert Admins on Every Denied Action</div>
                    <div class="setting-row__desc">Pushes real-time security notifications whenever an RBAC check returns DENY.</div>
                  </div>
                  <label class="bf-switch">
                    <input type="checkbox" id="setAutoDenials" ${settings.autoLogAllDenials !== false ? 'checked' : ''} />
                    <span class="bf-switch__track"></span>
                  </label>
                </div>

                <div class="setting-row">
                  <div>
                    <div class="setting-row__title">Compact Data Tables Mode</div>
                    <div class="setting-row__desc">Increases row density across Projects, Audit Logs, and Team tables.</div>
                  </div>
                  <label class="bf-switch">
                    <input type="checkbox" id="setCompactTables" ${settings.compactTables ? 'checked' : ''} />
                    <span class="bf-switch__track"></span>
                  </label>
                </div>

                <div style="display:flex;justify-content:flex-end;margin-top:18px;">
                  <button type="submit" class="btn btn-primary btn-sm">
                    <i data-lucide="save"></i> Save Workspace Settings
                  </button>
                </div>
              </form>
            </div>
          </article>

          <!-- LocalStorage Health, Backup & Demo Data Reset -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Browser Storage & Demo State Recovery</h3>
                <p class="panel__subtitle">Inspect LocalStorage footprint, back up JSON state, or restore fresh seeded data</p>
              </div>
              <span class="badge badge-neutral mono">${storage.totalKb} KB Used</span>
            </div>
            <div class="panel__body">
              <div class="storage-meter-box">
                <div style="display:flex;justify-content:space-between;font-size:0.8rem;margin-bottom:6px;" class="mono">
                  <span>LocalStorage Quota Footprint</span>
                  <strong>${storage.totalKb} KB / 5,120 KB (${storage.percent}%)</strong>
                </div>
                <div class="progress-bar">
                  <div class="progress-bar__fill ${Number(storage.percent) > 75 ? 'progress-bar__fill--red' : ''}" style="width:${storage.percent}%"></div>
                </div>
                <div class="storage-keys-grid">
                  ${storage.breakdown.slice(0, 9).map((b) => `
                    <div class="storage-key-pill">
                      <span style="color:var(--concrete-500);">${esc(b.key)}</span>
                      <strong>${b.kb} KB</strong>
                    </div>
                  `).join('')}
                </div>
              </div>

              <div class="notice-box notice-box--amber" style="margin-bottom:16px;">
                <i data-lucide="shield-alert"></i>
                <div>
                  <strong>Frontend-Only Persistence:</strong> All records live inside your browser's LocalStorage. Use <strong>Reset Demo Data</strong> anytime before a hackathon presentation to restore clean initial projects, approvals, and RBAC baselines.
                </div>
              </div>

              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" id="exportJsonBackupBtn">
                  <i data-lucide="file-json"></i> Export JSON Snapshot
                </button>
                <button type="button" class="btn btn-danger btn-sm" id="resetDemoDataBtn">
                  <i data-lucide="rotate-ccw"></i> Reset All Demo Data
                </button>
              </div>
            </div>
          </article>
        </section>
      `;

            // Bind Report Downloads
            root.querySelectorAll('[data-download-report]').forEach((btn) => {
                btn.addEventListener('click', () => downloadReport(btn.getAttribute('data-download-report')));
            });

            // Bind Governance Settings Submit
            document.getElementById('workspaceSettingsForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const orgName = document.getElementById('setOrgName').value.trim() || 'BUILDFLOW Infrastructure Group';
                const bottleneckHours = Math.max(4, Math.min(240, Number(document.getElementById('setBottleneckHours').value) || 48));
                const dualApproval = document.getElementById('setDualApproval').checked;
                const autoDenials = document.getElementById('setAutoDenials').checked;
                const compactTables = document.getElementById('setCompactTables').checked;

                const current = window.BuildFlowStore.getSettings();
                const governanceChanged =
                    orgName !== current.organizationName ||
                    bottleneckHours !== current.bottleneckThresholdHours ||
                    dualApproval !== current.requireDualApprovalForCriticalPlans ||
                    autoDenials !== current.autoLogAllDenials;

                if (governanceChanged) {
                    const perm = window.BuildFlowPermissions.authorizeAction({
                        permission: 'manage_permissions',
                        actionName: 'Update Workspace Governance Settings',
                        resource: `SLA ${bottleneckHours}h / Governance Policy`,
                        showExplainerOnDeny: true
                    });
                    if (!perm.allowed) return;
                }

                window.BuildFlowStore.saveSettings({
                    organizationName: orgName,
                    bottleneckThresholdHours: bottleneckHours,
                    requireDualApprovalForCriticalPlans: dualApproval,
                    autoLogAllDenials: autoDenials,
                    compactTables
                });

                document.body.classList.toggle('compact-tables', compactTables);
                window.BuildFlowAuth.showToast('Settings Saved', 'Workspace governance and display preferences updated.', 'success');
            });

            // Bind JSON Export
            document.getElementById('exportJsonBackupBtn').addEventListener('click', exportWorkspaceJsonBackup);

            // Bind Reset Demo Data with Confirmation Modal
            document.getElementById('resetDemoDataBtn').addEventListener('click', () => {
                window.BuildFlowApp.openModal({
                    title: 'Reset BUILDFLOW Demo Workspace?',
                    bodyHtml: `
            <div class="notice-box notice-box--red" style="margin-bottom:14px;">
              <i data-lucide="alert-triangle"></i>
              <div>
                This will wipe custom projects, uploaded evidence, permission tweaks, and audit logs from LocalStorage and restore the original seeded dataset.
              </div>
            </div>
            <p style="font-size:0.86rem;color:var(--concrete-700);">
              You will be signed out and redirected to the Login page with all 6 demo roles ready.
            </p>
          `,
                    footerHtml: `
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
            <button type="button" class="btn btn-danger btn-sm" id="confirmResetWorkspaceBtn">
              <i data-lucide="rotate-ccw"></i> Confirm Full Reset
            </button>
          `
                });

                document.getElementById('confirmResetWorkspaceBtn').addEventListener('click', () => {
                    window.BuildFlowStore.resetDemoData();
                    window.BuildFlowApp.closeModal();
                    window.BuildFlowAuth.showToast('Workspace Reset Complete', 'Redirecting to Login with fresh demo records...', 'forest');
                    setTimeout(() => { window.location.href = 'login.html'; }, 700);
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initSettingsPage);
})();