/* ==========================================================================
   BUILDFLOW — AUDIT LOGS CONTROLLER
   Searchable, filterable compliance ledger with Permission Explainer drill-down
   and CSV export.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function initAuditLogsPage() {
        const root = document.getElementById('auditLogsRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'audit-logs',
            pageTitle: 'Security & Governance Audit Logs',
            breadcrumb: 'Access & Security / Audit Logs'
        });
        if (!user) return;

        if (!window.BuildFlowPermissions.hasPermission('view_audit_logs', user)) {
            window.BuildFlowPermissions.renderAccessDenied('#auditLogsRoot', 'view_audit_logs', 'Audit Logs');
            return;
        }

        const state = {
            query: '',
            decision: 'ALL',
            role: 'ALL',
            permission: 'ALL'
        };

        function getFilteredLogs() {
            const q = state.query.trim().toLowerCase();
            return window.BuildFlowStore.getAuditLogs().filter((log) => {
                const matchesQ = !q ||
                    (log.user || '').toLowerCase().includes(q) ||
                    (log.action || '').toLowerCase().includes(q) ||
                    (log.resource || '').toLowerCase().includes(q) ||
                    (log.explanation || '').toLowerCase().includes(q) ||
                    (log.id || '').toLowerCase().includes(q);
                const matchesDec = state.decision === 'ALL' || log.decision === state.decision;
                const matchesRole = state.role === 'ALL' || log.role === state.role;
                const matchesPerm = state.permission === 'ALL' || log.permissionChecked === state.permission;
                return matchesQ && matchesDec && matchesRole && matchesPerm;
            });
        }

        function renderShell() {
            const roles = window.BuildFlowStore.ROLES;
            const permKeys = [
                ...window.BuildFlowStore.PERMISSION_LIST.map((p) => p.key),
                'authentication',
                'public_signup',
                'emergency_protocol'
            ];

            root.innerHTML = `
        <section class="sec-kpi-strip" id="auditKpiStrip"></section>

        <section class="toolbar">
          <div class="toolbar__group">
            <div class="search-box">
              <i data-lucide="search"></i>
              <input type="search" id="auditSearchInput" placeholder="Search user, action, resource, explanation..." aria-label="Search audit logs" />
            </div>

            <select id="auditDecisionFilter" class="select-sm" aria-label="Filter by decision">
              <option value="ALL">All Decisions</option>
              <option value="ALLOW">Allowed (ALLOW)</option>
              <option value="DENY">Refused (DENY)</option>
            </select>

            <select id="auditRoleFilter" class="select-sm" aria-label="Filter by role">
              <option value="ALL">All Roles</option>
              ${roles.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}
              <option value="Unauthenticated">Unauthenticated</option>
            </select>

            <select id="auditPermFilter" class="select-sm" aria-label="Filter by permission">
              <option value="ALL">All Permissions</option>
              ${permKeys.map((pk) => `<option value="${esc(pk)}">${esc(pk)}</option>`).join('')}
            </select>
          </div>

          <div class="toolbar__group">
            <button type="button" class="btn btn-primary btn-sm" id="exportAuditCsvBtn">
              <i data-lucide="download"></i> Export Filtered CSV
            </button>
          </div>
        </section>

        <section class="panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">Immutable Access & Action Ledger</h2>
              <p class="panel__subtitle">Click any row to open its complete Permission Explainer breakdown</p>
            </div>
            <span class="badge badge-neutral mono" id="auditRowCountBadge">0 entries</span>
          </div>
          <div class="panel__body panel__body--flush" id="auditTableContainer"></div>
        </section>
      `;

            document.getElementById('auditSearchInput').addEventListener('input', (e) => {
                state.query = e.target.value;
                renderTableAndKpis();
            });
            document.getElementById('auditDecisionFilter').addEventListener('change', (e) => {
                state.decision = e.target.value;
                renderTableAndKpis();
            });
            document.getElementById('auditRoleFilter').addEventListener('change', (e) => {
                state.role = e.target.value;
                renderTableAndKpis();
            });
            document.getElementById('auditPermFilter').addEventListener('change', (e) => {
                state.permission = e.target.value;
                renderTableAndKpis();
            });

            document.getElementById('exportAuditCsvBtn').addEventListener('click', () => {
                const filtered = getFilteredLogs();
                const rows = filtered.map((l) => [
                    l.id,
                    l.timestamp,
                    l.user,
                    l.role,
                    l.action,
                    l.resource,
                    l.permissionChecked,
                    l.decision,
                    l.explanation
                ]);

                window.BuildFlowApp.exportCSV(
                    `buildflow-audit-logs-${new Date().toISOString().split('T')[0]}.csv`,
                    ['Log ID', 'Timestamp', 'User', 'Role', 'Action', 'Resource', 'Permission Checked', 'Decision', 'Explanation'],
                    rows
                );

                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: 'Export Audit Logs CSV',
                    resource: `${rows.length} Audit Records`,
                    permissionChecked: 'view_audit_logs',
                    decision: 'ALLOW',
                    explanation: 'Compliance ledger exported to downloadable CSV file.'
                });

                window.BuildFlowAuth.showToast('Audit Ledger Exported', `Downloaded ${rows.length} audit entries as CSV.`, 'forest');
                renderTableAndKpis();
            });
        }

        function renderTableAndKpis() {
            const allLogs = window.BuildFlowStore.getAuditLogs();
            const filtered = getFilteredLogs();
            const allowCount = allLogs.filter((l) => l.decision === 'ALLOW').length;
            const denyCount = allLogs.filter((l) => l.decision === 'DENY').length;
            const denyRate = allLogs.length ? Math.round((denyCount / allLogs.length) * 100) : 0;

            document.getElementById('auditKpiStrip').innerHTML = `
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Total Entries</span>
            <span class="kpi-card__icon"><i data-lucide="scroll-text"></i></span>
          </div>
          <div class="kpi-card__value">${String(allLogs.length).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Persisted in LocalStorage</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Allowed Actions</span>
            <span class="kpi-card__icon"><i data-lucide="check-circle-2"></i></span>
          </div>
          <div class="kpi-card__value">${String(allowCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Verified by RBAC or Pass</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Refused Attempts</span>
            <span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="shield-x"></i></span>
          </div>
          <div class="kpi-card__value">${String(denyCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">${denyRate}% refusal ratio</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Matching Filter</span>
            <span class="kpi-card__icon kpi-card__icon--neutral"><i data-lucide="filter"></i></span>
          </div>
          <div class="kpi-card__value">${String(filtered.length).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Ready for CSV export</div>
        </article>
      `;

            document.getElementById('auditRowCountBadge').textContent = `${filtered.length} entries`;

            const tableWrap = document.getElementById('auditTableContainer');
            if (!filtered.length) {
                tableWrap.innerHTML = `
          <div class="empty-state">
            <i data-lucide="search-x"></i>
            <h4>No Audit Entries Match Filter</h4>
            <p>Adjust search terms, role, or decision filters to inspect workspace history.</p>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            tableWrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date & Time</th>
                <th>User & Role</th>
                <th>Action & Resource</th>
                <th>Permission</th>
                <th>Decision</th>
                <th>Explanation</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map((log, idx) => {
                const isAllow = log.decision === 'ALLOW';
                return `
                  <tr class="audit-row-clickable" data-audit-idx="${idx}" title="Click to inspect full Permission Explainer">
                    <td class="mono" style="font-size:0.76rem;white-space:nowrap;">
                      <div style="font-weight:600;">${esc(log.id)}</div>
                      <div style="color:var(--concrete-500);">${window.BuildFlowApp.formatDateTime(log.timestamp)}</div>
                    </td>
                    <td>
                      <div style="font-weight:600;font-size:0.86rem;">${esc(log.user)}</div>
                      <span class="badge badge-neutral" style="margin-top:3px;">${esc(log.role)}</span>
                    </td>
                    <td>
                      <div style="font-weight:600;font-size:0.86rem;">${esc(log.action)}</div>
                      <div class="mono" style="font-size:0.74rem;color:var(--concrete-500);">${esc(log.resource)}</div>
                    </td>
                    <td class="mono" style="font-size:0.78rem;">${esc(log.permissionChecked || '—')}</td>
                    <td>
                      <span class="badge ${isAllow ? 'badge-success' : 'badge-red'}">${isAllow ? 'ALLOWED' : 'REFUSED'}</span>
                    </td>
                    <td class="audit-explanation-cell">${esc(log.explanation)}</td>
                  </tr>
                `;
            }).join('')}
            </tbody>
          </table>
        </div>
      `;

            tableWrap.querySelectorAll('[data-audit-idx]').forEach((row) => {
                row.addEventListener('click', () => {
                    const item = filtered[Number(row.getAttribute('data-audit-idx'))];
                    if (item) {
                        window.BuildFlowPermissions.openPermissionExplainerModal({
                            ...item,
                            source: `Audit Record ${item.id}`
                        });
                    }
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        renderShell();
        renderTableAndKpis();
    }

    document.addEventListener('DOMContentLoaded', initAuditLogsPage);
})();