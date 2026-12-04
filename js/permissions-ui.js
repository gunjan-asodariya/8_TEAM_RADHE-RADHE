/* ==========================================================================
   BUILDFLOW — ROLE & PERMISSION MANAGEMENT UI CONTROLLER
   Provides:
   - Interactive 6x9 Role-Permission Matrix
   - Access Impact Preview Modal before committing any change
   - Live Permission Conflict Radar
   - Side-by-Side Role Comparison
   - Permission Explanations & Policy Change History (CSV exportable)
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    const PERMISSION_CATALOG = {
        view: {
            description: 'Read-only visibility into assigned construction projects, dashboards, schedules, and approved plans.',
            actions: [
                'View Executive & Operational Dashboard',
                'Inspect Project Details & 7-Stage Progress',
                'View Construction Plans & Revision History',
                'Browse Team Directory & Notifications'
            ]
        },
        create: {
            description: 'Author new construction records including projects, blueprint packages, revisions, and clearance requests.',
            actions: [
                'Create New Construction Projects',
                'Register New Construction Plans (v1.0)',
                'Submit New Blueprint Revisions',
                'Submit Stage Clearance Approval Requests'
            ]
        },
        edit: {
            description: 'Modify active operational data, inspection checklists, Evidence Vault uploads, and shift handovers.',
            actions: [
                'Edit Project Budgets, Deadlines & Team',
                'Update Construction Stage Progress & Checklists',
                'Upload Site Inspection Photos to Evidence Vault',
                'Initiate & Acknowledge Digital Site Handovers'
            ]
        },
        delete: {
            description: 'Destructive authority to permanently erase projects or remove archived inspection evidence.',
            actions: [
                'Permanently Delete Construction Projects',
                'Delete Attachments from Construction Evidence Vault'
            ]
        },
        approve: {
            description: 'Governance sign-off authority to advance multi-level blueprint revisions and stage clearances.',
            actions: [
                'Approve Blueprint Revisions in Multi-Level Chains',
                'Approve Construction Stage Clearance Gates'
            ]
        },
        reject: {
            description: 'Authority to halt blueprint revisions or fail stage inspections with mandatory rework reasons.',
            actions: [
                'Reject Blueprint Modifications with Reason',
                'Reject Construction Stages & Flag Rework'
            ]
        },
        manage_users: {
            description: 'Workforce directory governance including role elevation, onboarding, and account suspension.',
            actions: [
                'Promote / Change User Roles in Team Management',
                'Add New Workspace Personnel Accounts',
                'Suspend or Reactivate User Accounts'
            ]
        },
        manage_permissions: {
            description: 'Root security administration over RBAC matrices, What-If simulations, and temporary privilege elevation.',
            actions: [
                'Modify Global Role-Permission Matrix',
                'Run What-If Permission Simulator',
                'Issue & Revoke Temporary Access Passes'
            ]
        },
        view_audit_logs: {
            description: 'Compliance inspection access to security refusals, incident timelines, and immutable audit ledgers.',
            actions: [
                'Inspect Immutable Security Audit Logs',
                'Access Security Center & Incident Timeline',
                'Export Audit & Security Incident CSV Reports'
            ]
        }
    };

    function cloneMatrix(matrix) {
        return JSON.parse(JSON.stringify(matrix));
    }

    function initPermissionsPage() {
        const root = document.getElementById('permissionsPageRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'permissions',
            pageTitle: 'Role & Permission Management',
            breadcrumb: 'Access & Security / Permissions'
        });
        if (!user) return;

        // Enforce page-level RBAC check
        if (!window.BuildFlowPermissions.hasPermission('manage_permissions', user)) {
            window.BuildFlowPermissions.renderAccessDenied('#permissionsPageRoot', 'manage_permissions', 'Role & Permission Management');
            return;
        }

        let compareRoleA = 'Project Manager';
        let compareRoleB = 'Site Supervisor';

        /* ----------------------------------------------------------------------
           ACCESS IMPACT PREVIEW MODAL (MANDATORY BEFORE APPLYING ANY TOGGLE)
           ---------------------------------------------------------------------- */
        function openAccessImpactPreview(role, permKey, nextValue, onCancel) {
            const currentMatrix = window.BuildFlowStore.getPermissions();
            const proposedMatrix = cloneMatrix(currentMatrix);
            if (!proposedMatrix[role]) proposedMatrix[role] = {};
            proposedMatrix[role][permKey] = nextValue;

            const permDef = window.BuildFlowStore.PERMISSION_LIST.find((p) => p.key === permKey);
            const catalog = PERMISSION_CATALOG[permKey] || { description: '', actions: [] };
            const affectedUsers = window.BuildFlowStore.getUsers().filter((u) => u.role === role);

            const currentConflicts = window.BuildFlowPermissions.detectPermissionConflicts(currentMatrix);
            const proposedConflicts = window.BuildFlowPermissions.detectPermissionConflicts(proposedMatrix);
            const currentKeys = new Set(currentConflicts.map((c) => `${c.role}:${c.title}`));
            const proposedKeys = new Set(proposedConflicts.map((c) => `${c.role}:${c.title}`));

            const newConflicts = proposedConflicts.filter((c) => !currentKeys.has(`${c.role}:${c.title}`));
            const resolvedConflicts = currentConflicts.filter((c) => !proposedKeys.has(`${c.role}:${c.title}`));

            const bodyHtml = `
        <div class="explainer-verdict ${nextValue ? 'explainer-verdict--allow' : 'explainer-verdict--deny'}">
          <div>
            <div style="font-weight:700;font-size:0.96rem;">
              ${nextValue ? 'Grant' : 'Revoke'} "${esc(permDef ? permDef.label : permKey)}" for ${esc(role)}
            </div>
            <div class="mono" style="font-size:0.73rem;opacity:0.85;">
              Affects ${affectedUsers.length} user(s) immediately upon confirmation
            </div>
          </div>
          <span class="badge ${nextValue ? 'badge-success' : 'badge-red'}">${nextValue ? 'GRANT' : 'REVOKE'}</span>
        </div>

        <div style="margin-bottom:16px;">
          <div class="mono" style="font-size:0.72rem;text-transform:uppercase;color:var(--concrete-500);">
            Actions That Become ${nextValue ? 'Available' : 'Unavailable'} (${catalog.actions.length})
          </div>
          <ul class="impact-list ${nextValue ? 'impact-list--gain' : 'impact-list--loss'}">
            ${catalog.actions.map((act) => `
              <li>
                <i data-lucide="${nextValue ? 'plus-circle' : 'minus-circle'}" style="width:16px;height:16px;flex-shrink:0;"></i>
                <span>${esc(act)}</span>
              </li>
            `).join('')}
          </ul>
        </div>

        <div style="margin-bottom:16px;">
          <div class="mono" style="font-size:0.72rem;text-transform:uppercase;color:var(--concrete-500);margin-bottom:6px;">
            Impacted Personnel (${affectedUsers.length})
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${affectedUsers.length
                    ? affectedUsers.map((u) => `<span class="badge badge-neutral">${esc(u.name)} (${esc(u.email)})</span>`).join('')
                    : '<span style="font-size:0.82rem;color:var(--concrete-500);">No users currently assigned to this role.</span>'
                }
          </div>
        </div>

        ${newConflicts.length ? `
          <div class="notice-box notice-box--red" style="margin-bottom:16px;">
            <i data-lucide="alert-triangle"></i>
            <div>
              <strong>Conflict Radar Warning (${newConflicts.length} New Conflict):</strong>
              ${newConflicts.map((c) => `<div style="margin-top:4px;"><strong>${esc(c.title)}:</strong> ${esc(c.detail)}</div>`).join('')}
            </div>
          </div>
        ` : ''}

        ${resolvedConflicts.length ? `
          <div class="notice-box notice-box--forest" style="margin-bottom:16px;">
            <i data-lucide="shield-check"></i>
            <div>
              <strong>Conflict Resolved:</strong> This change resolves <em>${esc(resolvedConflicts.map((c) => c.title).join(', '))}</em>.
            </div>
          </div>
        ` : ''}

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="permChangeReason">Governance Justification (Logged to History)</label>
          <input type="text" id="permChangeReason" class="form-control"
            placeholder="e.g., Aligning site delegation policy for Q4 commercial milestones" />
        </div>
      `;

            window.BuildFlowApp.openModal({
                title: 'Access Impact Preview — Confirm Policy Update',
                size: 'lg',
                bodyHtml,
                footerHtml: `
          <button type="button" class="btn btn-secondary btn-sm" id="cancelImpactPreviewBtn">Cancel</button>
          <button type="button" class="btn ${newConflicts.length ? 'btn-amber' : 'btn-primary'} btn-sm" id="applyPermissionChangeBtn">
            <i data-lucide="shield-check"></i>
            ${newConflicts.length ? 'Apply Despite Warning' : 'Apply Policy Change'}
          </button>
        `
            });

            document.getElementById('cancelImpactPreviewBtn').addEventListener('click', () => {
                window.BuildFlowApp.closeModal();
                if (typeof onCancel === 'function') onCancel();
            });

            document.getElementById('applyPermissionChangeBtn').addEventListener('click', () => {
                const note = document.getElementById('permChangeReason').value.trim() ||
                    `${nextValue ? 'Granted' : 'Revoked'} "${permKey}" for ${role} via Permission Matrix.`;

                // 1. Save updated permissions
                window.BuildFlowStore.savePermissions(proposedMatrix);

                // 2. Append to Permission History
                const history = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.PERM_HISTORY, []);
                history.unshift({
                    id: `PMH-${Date.now().toString().slice(-4)}`,
                    timestamp: new Date().toISOString(),
                    changedBy: user.name,
                    role,
                    permission: permKey,
                    previousValue: !nextValue,
                    newValue: nextValue,
                    note
                });
                window.BuildFlowStore.set(window.BuildFlowStore.KEYS.PERM_HISTORY, history.slice(0, 200));

                // 3. Log Audit Trail
                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: `${nextValue ? 'Grant' : 'Revoke'} Permission (${permKey})`,
                    resource: `Role: ${role}`,
                    permissionChecked: 'manage_permissions',
                    decision: 'ALLOW',
                    explanation: `${note} (${affectedUsers.length} user(s) impacted).`
                });

                // 4. Push Notification
                const notifs = window.BuildFlowStore.getNotifications();
                notifs.unshift({
                    id: `NTF-${Date.now().toString().slice(-4)}`,
                    type: 'permission',
                    severity: newConflicts.length ? 'red' : 'amber',
                    title: `Policy Updated: ${role} (${permKey} → ${nextValue ? 'ON' : 'OFF'})`,
                    message: `${user.name} updated RBAC matrix: ${note}`,
                    targetRoles: ['Owner', 'Project Manager', 'Auditor'],
                    timestamp: new Date().toISOString(),
                    read: false
                });
                window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));

                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast(
                    'RBAC Policy Updated',
                    `${role} now ${nextValue ? 'holds' : 'lacks'} "${permKey}". Subsequent checks updated live.`,
                    newConflicts.length ? 'amber' : 'success'
                );
                render();
            });
        }

        function restoreRecommendedBaseline() {
            const baseline = {
                'Owner': { view: true, create: true, edit: true, delete: true, approve: true, reject: true, manage_users: true, manage_permissions: true, view_audit_logs: true },
                'Project Manager': { view: true, create: true, edit: true, delete: false, approve: true, reject: true, manage_users: true, manage_permissions: false, view_audit_logs: true },
                'Engineer': { view: true, create: true, edit: true, delete: false, approve: true, reject: true, manage_users: false, manage_permissions: false, view_audit_logs: false },
                'Site Supervisor': { view: true, create: true, edit: true, delete: false, approve: false, reject: false, manage_users: false, manage_permissions: false, view_audit_logs: false },
                'Worker': { view: true, create: false, edit: false, delete: false, approve: false, reject: false, manage_users: false, manage_permissions: false, view_audit_logs: false },
                'Auditor': { view: true, create: false, edit: false, delete: false, approve: false, reject: false, manage_users: false, manage_permissions: false, view_audit_logs: true }
            };

            window.BuildFlowStore.savePermissions(baseline);
            const history = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.PERM_HISTORY, []);
            history.unshift({
                id: `PMH-${Date.now().toString().slice(-4)}`,
                timestamp: new Date().toISOString(),
                changedBy: user.name,
                role: 'All Roles',
                permission: 'baseline_reset',
                previousValue: true,
                newValue: true,
                note: 'Restored recommended least-privilege RBAC baseline.'
            });
            window.BuildFlowStore.set(window.BuildFlowStore.KEYS.PERM_HISTORY, history);

            window.BuildFlowStore.appendAuditLog({
                user: user.name,
                role: user.role,
                action: 'Restore Recommended RBAC Baseline',
                resource: 'Global Permission Matrix',
                permissionChecked: 'manage_permissions',
                decision: 'ALLOW',
                explanation: 'Reset all 6 roles to recommended least-privilege construction permissions.'
            });

            window.BuildFlowAuth.showToast('Baseline Restored', 'All 6 roles reset to least-privilege configuration.', 'forest');
            render();
        }

        function render() {
            const matrix = window.BuildFlowStore.getPermissions();
            const roles = window.BuildFlowStore.ROLES;
            const permDefs = window.BuildFlowStore.PERMISSION_LIST;
            const conflicts = window.BuildFlowPermissions.detectPermissionConflicts(matrix);
            const history = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.PERM_HISTORY, []);
            const totalGrants = roles.reduce((sum, r) => sum + permDefs.filter((p) => matrix[r] && matrix[r][p.key]).length, 0);

            root.innerHTML = `
        <!-- Governance KPIs -->
        <section class="perm-kpi-strip">
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Configured Roles</span>
              <span class="kpi-card__icon"><i data-lucide="users"></i></span>
            </div>
            <div class="kpi-card__value">0${roles.length}</div>
            <div class="kpi-card__meta">6 specialized operational tiers</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Active Grants</span>
              <span class="kpi-card__icon"><i data-lucide="key-round"></i></span>
            </div>
            <div class="kpi-card__value">${totalGrants}/${roles.length * permDefs.length}</div>
            <div class="kpi-card__meta">Live capabilities enabled</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Conflict Radar</span>
              <span class="kpi-card__icon ${conflicts.length ? 'kpi-card__icon--red' : ''}"><i data-lucide="radar"></i></span>
            </div>
            <div class="kpi-card__value">${String(conflicts.length).padStart(2, '0')}</div>
            <div class="kpi-card__meta">${conflicts.length ? 'Policy warnings require review' : 'Zero active conflicts'}</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Policy Revisions</span>
              <span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="history"></i></span>
            </div>
            <div class="kpi-card__value">${String(history.length).padStart(2, '0')}</div>
            <div class="kpi-card__meta">Logged matrix modifications</div>
          </article>
        </section>

        <!-- Interactive Role-Permission Matrix -->
        <section class="panel" style="margin-bottom:22px;">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">Interactive Role-Permission Matrix</h2>
              <p class="panel__subtitle">Toggle any switch to launch the <strong>Access Impact Preview</strong> before modifying live authorization rules</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a href="simulator.html" class="btn btn-amber btn-sm">
                <i data-lucide="sliders-horizontal"></i> Open What-If Simulator
              </a>
              <button type="button" class="btn btn-secondary btn-sm" id="restoreBaselineBtn">
                <i data-lucide="rotate-ccw"></i> Restore Least-Privilege Baseline
              </button>
            </div>
          </div>

          <div class="panel__body panel__body--flush">
            <div class="table-wrap">
              <table class="data-table matrix-table">
                <thead>
                  <tr>
                    <th>Permission & Category</th>
                    ${roles.map((r) => `<th>${esc(r)}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${permDefs.map((perm) => `
                    <tr>
                      <td>
                        <div class="perm-row-title">${esc(perm.label)}</div>
                        <div class="perm-row-meta">${esc(perm.key)} • ${esc(perm.category)}</div>
                      </td>
                      ${roles.map((role) => {
                const checked = Boolean(matrix[role] && matrix[role][perm.key]);
                const isProtectedOwnerAdmin = role === 'Owner' && (perm.key === 'manage_permissions' || perm.key === 'view');
                return `
                          <td>
                            <label class="bf-switch" title="${isProtectedOwnerAdmin ? 'Protected to prevent workspace lockout' : `Toggle ${perm.label} for ${role}`}">
                              <input type="checkbox"
                                data-matrix-role="${esc(role)}"
                                data-matrix-perm="${esc(perm.key)}"
                                ${checked ? 'checked' : ''}
                                ${isProtectedOwnerAdmin ? 'disabled' : ''} />
                              <span class="bf-switch__track"></span>
                            </label>
                          </td>
                        `;
            }).join('')}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="panel__footer">
            <span style="font-size:0.8rem;color:var(--concrete-500);">
              <i data-lucide="lock" style="width:13px;height:13px;display:inline;vertical-align:-2px;"></i>
              Owner retains <code>view</code> and <code>manage_permissions</code> to prevent accidental admin lockout.
            </span>
            <span class="mono" style="font-size:0.74rem;color:var(--forest-800);">Instant Effect on Next Action Check</span>
          </div>
        </section>

        <!-- Conflict Radar + Role Comparison -->
        <section class="dashboard-grid dashboard-grid--equal" style="margin-bottom:22px;">
          <!-- Permission Conflict Radar -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Permission Conflict Radar</h3>
                <p class="panel__subtitle">Automatic detection of segregation-of-duties & privilege escalation risks</p>
              </div>
              <span class="badge ${conflicts.length ? 'badge-red' : 'badge-success'}">
                ${conflicts.length ? `${conflicts.length} Warning(s)` : 'Clear'}
              </span>
            </div>
            <div class="panel__body">
              ${conflicts.length ? `
                <div class="conflict-radar-grid" style="grid-template-columns:1fr;">
                  ${conflicts.map((c) => `
                    <div class="conflict-card conflict-card--${c.severity}">
                      <div class="conflict-card__top">
                        <strong style="font-size:0.9rem;">${esc(c.title)}</strong>
                        <span class="badge ${c.severity === 'high' ? 'badge-red' : 'badge-amber'}">${esc(c.role)} • ${esc(c.severity)}</span>
                      </div>
                      <p style="font-size:0.82rem;color:var(--concrete-700);">${esc(c.detail)}</p>
                    </div>
                  `).join('')}
                </div>
              ` : `
                <div class="empty-state" style="padding:26px;">
                  <i data-lucide="shield-check" style="color:var(--forest-800);"></i>
                  <h4>No Active Policy Conflicts</h4>
                  <p>Try granting "Edit" to Auditor or "Approve" to Worker in the matrix above to watch Conflict Radar flag the risk in real time.</p>
                </div>
              `}
            </div>
          </article>

          <!-- Side-by-Side Role Comparison -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Side-by-Side Role Comparison</h3>
                <p class="panel__subtitle">Compare capability boundaries between any two roles</p>
              </div>
            </div>
            <div class="panel__body">
              <div class="compare-controls">
                <select id="compareRoleASelect" class="select-sm" aria-label="First role to compare">
                  ${roles.map((r) => `<option value="${esc(r)}" ${r === compareRoleA ? 'selected' : ''}>${esc(r)}</option>`).join('')}
                </select>
                <span class="compare-vs">VS</span>
                <select id="compareRoleBSelect" class="select-sm" aria-label="Second role to compare">
                  ${roles.map((r) => `<option value="${esc(r)}" ${r === compareRoleB ? 'selected' : ''}>${esc(r)}</option>`).join('')}
                </select>
              </div>

              <div style="border:1px solid var(--concrete-200);border-radius:var(--radius-sm);overflow:hidden;">
                ${permDefs.map((perm) => {
                const hasA = Boolean(matrix[compareRoleA] && matrix[compareRoleA][perm.key]);
                const hasB = Boolean(matrix[compareRoleB] && matrix[compareRoleB][perm.key]);
                const isDiff = hasA !== hasB;
                return `
                    <div class="compare-row ${isDiff ? 'compare-row--diff' : ''}">
                      <span style="font-weight:600;">${esc(perm.label)}</span>
                      <span>
                        <span class="badge ${hasA ? 'badge-success' : 'badge-neutral'}">${hasA ? 'Allow' : 'Deny'}</span>
                      </span>
                      <span>
                        <span class="badge ${hasB ? 'badge-success' : 'badge-neutral'}">${hasB ? 'Allow' : 'Deny'}</span>
                      </span>
                    </div>
                  `;
            }).join('')}
              </div>
            </div>
          </article>
        </section>

        <!-- Permission Explanations Glossary -->
        <section class="panel" style="margin-bottom:22px;">
          <div class="panel__header">
            <div>
              <h3 class="panel__title">Permission Dictionary & Governance Scope</h3>
              <p class="panel__subtitle">Plain-language definitions of every capability enforced by BUILDFLOW</p>
            </div>
          </div>
          <div class="panel__body">
            <div class="perm-glossary-grid">
              ${permDefs.map((perm) => {
                const info = PERMISSION_CATALOG[perm.key] || { description: '' };
                return `
                  <div class="glossary-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <strong style="font-size:0.9rem;">${esc(perm.label)}</strong>
                      <span class="badge badge-neutral mono">${esc(perm.key)}</span>
                    </div>
                    <p style="font-size:0.81rem;color:var(--concrete-700);">${esc(info.description)}</p>
                  </div>
                `;
            }).join('')}
            </div>
          </div>
        </section>

        <!-- Permission Change History Ledger -->
        <section class="panel">
          <div class="panel__header">
            <div>
              <h3 class="panel__title">Permission Policy Change History (${history.length})</h3>
              <p class="panel__subtitle">Chronological audit trail of every RBAC matrix modification</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="exportPermHistoryCsvBtn">
              <i data-lucide="download"></i> Export History CSV
            </button>
          </div>
          <div class="panel__body panel__body--flush">
            ${history.length ? `
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>ID & Time</th>
                      <th>Changed By</th>
                      <th>Role</th>
                      <th>Permission</th>
                      <th>Transition</th>
                      <th>Justification</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${history.map((h) => `
                      <tr>
                        <td class="mono" style="font-size:0.78rem;">
                          <div style="font-weight:600;">${esc(h.id)}</div>
                          <div style="color:var(--concrete-500);">${window.BuildFlowApp.formatDateTime(h.timestamp)}</div>
                        </td>
                        <td style="font-weight:600;">${esc(h.changedBy)}</td>
                        <td><span class="badge badge-neutral">${esc(h.role)}</span></td>
                        <td class="mono" style="font-size:0.8rem;">${esc(h.permission)}</td>
                        <td>
                          ${h.permission === 'baseline_reset'
                    ? '<span class="badge badge-forest">Baseline Reset</span>'
                    : `<span class="badge ${h.newValue ? 'badge-success' : 'badge-red'}">${h.previousValue ? 'ON' : 'OFF'} → ${h.newValue ? 'ON' : 'OFF'}</span>`
                }
                        </td>
                        <td style="font-size:0.83rem;color:var(--concrete-700);">${esc(h.note)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : `
              <div class="empty-state">
                <i data-lucide="history"></i>
                <h4>No Policy Modifications Yet</h4>
                <p>Toggle any permission in the matrix above to record your first audited policy update.</p>
              </div>
            `}
          </div>
        </section>
      `;

            // Bind Matrix Toggle Switches -> Launch Access Impact Preview
            root.querySelectorAll('input[data-matrix-role]').forEach((chk) => {
                chk.addEventListener('change', () => {
                    const role = chk.getAttribute('data-matrix-role');
                    const permKey = chk.getAttribute('data-matrix-perm');
                    const nextValue = chk.checked;

                    openAccessImpactPreview(role, permKey, nextValue, () => {
                        // Revert visual toggle if cancelled
                        chk.checked = !nextValue;
                    });
                });
            });

            document.getElementById('restoreBaselineBtn').addEventListener('click', restoreRecommendedBaseline);

            document.getElementById('compareRoleASelect').addEventListener('change', (e) => {
                compareRoleA = e.target.value;
                render();
            });

            document.getElementById('compareRoleBSelect').addEventListener('change', (e) => {
                compareRoleB = e.target.value;
                render();
            });

            document.getElementById('exportPermHistoryCsvBtn').addEventListener('click', () => {
                const rows = history.map((h) => [
                    h.id, h.timestamp, h.changedBy, h.role, h.permission,
                    h.previousValue ? 'ALLOW' : 'DENY',
                    h.newValue ? 'ALLOW' : 'DENY',
                    h.note
                ]);
                window.BuildFlowApp.exportCSV(
                    `buildflow-permission-history-${new Date().toISOString().split('T')[0]}.csv`,
                    ['Change ID', 'Timestamp', 'Changed By', 'Role', 'Permission', 'Previous', 'New', 'Justification'],
                    rows
                );
                window.BuildFlowAuth.showToast('History Exported', `Exported ${rows.length} permission change records.`, 'forest');
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initPermissionsPage);
})();