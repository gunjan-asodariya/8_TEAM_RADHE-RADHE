/* ==========================================================================
   BUILDFLOW — WHAT-IF PERMISSION SIMULATOR CONTROLLER
   Non-destructive sandbox: selects any user, simulates permission changes
   in memory without altering LocalStorage, and previews exact actions & pages
   that become available or unavailable.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    const WORKSPACE_ACTIONS = [
        { perm: 'view', action: 'View Portfolio Dashboard & Project Health', module: 'Dashboard' },
        { perm: 'view', action: 'Inspect 7-Stage Progress & Approved Plans', module: 'Projects' },
        { perm: 'create', action: 'Create New Construction Projects', module: 'Projects' },
        { perm: 'create', action: 'Author Blueprints & Submit Plan Revisions', module: 'Plans' },
        { perm: 'create', action: 'Submit Stage Clearance Requests', module: 'Stages' },
        { perm: 'edit', action: 'Edit Project Budgets, Deadlines & Teams', module: 'Projects' },
        { perm: 'edit', action: 'Update Stage Checklists & Evidence Vault', module: 'Stages' },
        { perm: 'edit', action: 'Initiate & Acknowledge Site Handovers', module: 'Handover' },
        { perm: 'delete', action: 'Permanently Delete Construction Projects', module: 'Projects' },
        { perm: 'delete', action: 'Remove Evidence Vault Attachments', module: 'Stages' },
        { perm: 'approve', action: 'Approve Multi-Level Blueprint Revisions', module: 'Approvals' },
        { perm: 'approve', action: 'Approve Construction Stage Clearances', module: 'Approvals' },
        { perm: 'reject', action: 'Reject Blueprints & Flag Stage Rework', module: 'Approvals' },
        { perm: 'manage_users', action: 'Reassign Roles & Manage Team Accounts', module: 'Team' },
        { perm: 'manage_permissions', action: 'Edit Role-Permission Matrix & Temp Passes', module: 'Governance' },
        { perm: 'view_audit_logs', action: 'Inspect Security Center & Audit Logs CSV', module: 'Security' }
    ];

    const WORKSPACE_PAGES = [
        { name: 'Dashboard', perm: 'view' },
        { name: 'Projects Portfolio', perm: 'view' },
        { name: 'Construction Plans', perm: 'view' },
        { name: 'Construction Stages', perm: 'view' },
        { name: 'Approval Center', perm: 'view' },
        { name: 'Role & Permissions', perm: 'manage_permissions' },
        { name: 'Permission Simulator', perm: 'manage_permissions' },
        { name: 'Security Center', perm: 'view_audit_logs' },
        { name: 'Audit Logs', perm: 'view_audit_logs' }
    ];

    function getUserEffectivePermissions(targetUser) {
        const result = {};
        window.BuildFlowStore.PERMISSION_LIST.forEach((p) => {
            result[p.key] = window.BuildFlowPermissions.evaluatePermission(targetUser, p.key).allowed;
        });
        return result;
    }

    function initSimulatorPage() {
        const root = document.getElementById('simulatorPageRoot');
        if (!root) return;

        const currentUser = window.BuildFlowApp.initShell({
            activeNav: 'simulator',
            pageTitle: 'What-If Permission Simulator',
            breadcrumb: 'Access & Security / Simulator'
        });
        if (!currentUser) return;

        if (!window.BuildFlowPermissions.hasPermission('manage_permissions', currentUser)) {
            window.BuildFlowPermissions.renderAccessDenied('#simulatorPageRoot', 'manage_permissions', 'What-If Permission Simulator');
            return;
        }

        const users = window.BuildFlowStore.getUsers();
        let selectedUserId = users[3] ? users[3].id : users[0].id; // Default to Site Supervisor for a vivid demo
        let simulatedPerms = {};

        function resetSimulationForUser(userId) {
            selectedUserId = userId;
            const targetUser = users.find((u) => u.id === selectedUserId) || users[0];
            simulatedPerms = getUserEffectivePermissions(targetUser);
        }

        resetSimulationForUser(selectedUserId);

        function render() {
            const targetUser = users.find((u) => u.id === selectedUserId) || users[0];
            const baselinePerms = getUserEffectivePermissions(targetUser);
            const activePasses = window.BuildFlowPermissions.getActiveTempPassesForUser(targetUser.id);
            const permDefs = window.BuildFlowStore.PERMISSION_LIST;

            // Compute Action Deltas
            const gainedActions = [];
            const lostActions = [];
            const unchangedAllowed = [];
            const unchangedDenied = [];

            WORKSPACE_ACTIONS.forEach((item) => {
                const before = Boolean(baselinePerms[item.perm]);
                const after = Boolean(simulatedPerms[item.perm]);
                if (!before && after) gainedActions.push(item);
                else if (before && !after) lostActions.push(item);
                else if (before && after) unchangedAllowed.push(item);
                else unchangedDenied.push(item);
            });

            const changedKeys = permDefs.filter((p) => Boolean(baselinePerms[p.key]) !== Boolean(simulatedPerms[p.key]));

            // Simulate Conflict Radar on a cloned matrix where targetUser's role has the simulated permissions
            const clonedMatrix = JSON.parse(JSON.stringify(window.BuildFlowStore.getPermissions()));
            clonedMatrix[targetUser.role] = { ...simulatedPerms };
            const simConflicts = window.BuildFlowPermissions
                .detectPermissionConflicts(clonedMatrix)
                .filter((c) => c.role === targetUser.role);

            root.innerHTML = `
        <!-- Non-Destructive Sandbox Guarantee Banner -->
        <section class="sim-sandbox-banner">
          <div style="display:flex;align-items:center;gap:12px;">
            <i data-lucide="flask-conical" style="color:#f59e0b;width:22px;height:22px;flex-shrink:0;"></i>
            <div>
              <strong style="font-size:0.96rem;">Non-Destructive Simulation Mode Active</strong>
              <div style="font-size:0.8rem;color:rgba(255,255,255,0.74);">
                Toggle permissions freely for any user. Live RBAC settings in LocalStorage remain completely untouched.
              </div>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-amber btn-sm" id="resetSimBtn">
              <i data-lucide="rotate-ccw"></i> Reset to Live Policy
            </button>
            <a href="permissions.html" class="btn btn-secondary btn-sm">
              <i data-lucide="key-round"></i> Live Matrix
            </a>
          </div>
        </section>

        <!-- Two-Column Simulator Workspace -->
        <section class="simulator-layout">
          <!-- Left Controls Panel -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h2 class="panel__title">1. Select User & Toggle Policies</h2>
                <p class="panel__subtitle">Baseline includes base role + active Temporary Passes</p>
              </div>
            </div>

            <div class="panel__body">
              <div class="form-group">
                <label class="form-label" for="simUserSelect">Target Personnel Account</label>
                <select id="simUserSelect" class="form-control">
                  ${users.map((u) => `
                    <option value="${u.id}" ${u.id === targetUser.id ? 'selected' : ''}>
                      ${esc(u.name)} — ${esc(u.role)} (${esc(u.department)})
                    </option>
                  `).join('')}
                </select>
              </div>

              <div class="notice-box notice-box--forest" style="margin-bottom:16px;padding:12px 14px;">
                <i data-lucide="user-check"></i>
                <div style="font-size:0.81rem;">
                  <strong>${esc(targetUser.name)}</strong> (${esc(targetUser.role)})<br/>
                  ${activePasses.length
                    ? `<span style="color:var(--amber-700);">Has ${activePasses.length} active Temporary Access Pass (${activePasses.map((p) => p.permissions.join(', ')).join('; ')}).</span>`
                    : 'No active temporary elevation passes.'
                }
                </div>
              </div>

              <div class="mono" style="font-size:0.7rem;text-transform:uppercase;color:var(--concrete-500);margin-bottom:8px;">
                Quick What-If Scenarios
              </div>
              <div class="preset-btn-row" style="margin-bottom:18px;">
                <button type="button" class="btn btn-secondary btn-sm" data-sim-preset="pm">As Project Manager</button>
                <button type="button" class="btn btn-secondary btn-sm" data-sim-preset="auditor">As Read-Only Auditor</button>
                <button type="button" class="btn btn-secondary btn-sm" data-sim-preset="elevated">Grant Approve + Audit</button>
                <button type="button" class="btn btn-secondary btn-sm" data-sim-preset="minimal">View Only</button>
              </div>

              <div class="mono" style="font-size:0.7rem;text-transform:uppercase;color:var(--concrete-500);margin-bottom:8px;">
                Simulated Permission Toggles (${changedKeys.length} modified)
              </div>
              <div class="sim-toggle-list">
                ${permDefs.map((perm) => {
                    const base = Boolean(baselinePerms[perm.key]);
                    const sim = Boolean(simulatedPerms[perm.key]);
                    const stateCls = !base && sim ? 'sim-toggle-row--gained' : base && !sim ? 'sim-toggle-row--lost' : '';
                    const deltaTag = !base && sim
                        ? '<span class="badge badge-success">+ Gained</span>'
                        : base && !sim
                            ? '<span class="badge badge-red">- Lost</span>'
                            : `<span class="badge badge-neutral">${base ? 'Active' : 'Off'}</span>`;

                    return `
                    <div class="sim-toggle-row ${stateCls}">
                      <div>
                        <div style="font-weight:600;font-size:0.85rem;">${esc(perm.label)}</div>
                        <div class="mono" style="font-size:0.69rem;color:var(--concrete-500);">${esc(perm.key)}</div>
                      </div>
                      <div style="display:flex;align-items:center;gap:10px;">
                        ${deltaTag}
                        <label class="bf-switch bf-switch--amber">
                          <input type="checkbox" data-sim-perm="${esc(perm.key)}" ${sim ? 'checked' : ''} />
                          <span class="bf-switch__track"></span>
                        </label>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </article>

          <!-- Right Impact Results Column -->
          <div>
            <!-- Live Delta Counters -->
            <section class="sim-delta-grid">
              <article class="kpi-card">
                <div class="kpi-card__top">
                  <span class="kpi-card__label">Actions Gained</span>
                  <span class="kpi-card__icon"><i data-lucide="plus-circle"></i></span>
                </div>
                <div class="kpi-card__value" style="color:var(--success-700);">+${gainedActions.length}</div>
                <div class="kpi-card__meta">Newly unlocked workflows</div>
              </article>
              <article class="kpi-card">
                <div class="kpi-card__top">
                  <span class="kpi-card__label">Actions Lost</span>
                  <span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="minus-circle"></i></span>
                </div>
                <div class="kpi-card__value" style="color:var(--red-600);">-${lostActions.length}</div>
                <div class="kpi-card__meta">Newly blocked workflows</div>
              </article>
              <article class="kpi-card">
                <div class="kpi-card__top">
                  <span class="kpi-card__label">Total Allowed</span>
                  <span class="kpi-card__icon kpi-card__icon--neutral"><i data-lucide="check-square"></i></span>
                </div>
                <div class="kpi-card__value">${gainedActions.length + unchangedAllowed.length}/${WORKSPACE_ACTIONS.length}</div>
                <div class="kpi-card__meta">Under simulated policy</div>
              </article>
              <article class="kpi-card">
                <div class="kpi-card__top">
                  <span class="kpi-card__label">Risk Warnings</span>
                  <span class="kpi-card__icon ${simConflicts.length ? 'kpi-card__icon--red' : ''}"><i data-lucide="shield-alert"></i></span>
                </div>
                <div class="kpi-card__value">${String(simConflicts.length).padStart(2, '0')}</div>
                <div class="kpi-card__meta">${simConflicts.length ? 'Simulated conflict detected' : 'Safe configuration'}</div>
              </article>
            </section>

            <!-- Simulated Conflict Warnings -->
            ${simConflicts.length ? `
              <div class="notice-box notice-box--red" style="margin-bottom:20px;">
                <i data-lucide="radar"></i>
                <div>
                  <strong>Simulated Conflict Radar Warning for ${esc(targetUser.role)}:</strong>
                  ${simConflicts.map((c) => `<div style="margin-top:4px;"><strong>${esc(c.title)}:</strong> ${esc(c.detail)}</div>`).join('')}
                </div>
              </div>
            ` : ''}

            <!-- Actions Gained vs Actions Lost -->
            <section class="sim-actions-columns">
              <article class="panel">
                <div class="panel__header">
                  <div>
                    <h3 class="panel__title">Actions Newly Available (${gainedActions.length})</h3>
                    <p class="panel__subtitle">Capabilities ${esc(targetUser.name)} would gain</p>
                  </div>
                  <span class="badge badge-success">Unlocked</span>
                </div>
                <div class="panel__body">
                  ${gainedActions.length ? `
                    <ul class="impact-list impact-list--gain" style="margin-top:0;">
                      ${gainedActions.map((a) => `
                        <li>
                          <i data-lucide="check-circle-2" style="width:15px;height:15px;flex-shrink:0;"></i>
                          <div>
                            <div style="font-weight:600;">${esc(a.action)}</div>
                            <div class="mono" style="font-size:0.68rem;opacity:0.8;">${esc(a.module)} • perm:${esc(a.perm)}</div>
                          </div>
                        </li>
                      `).join('')}
                    </ul>
                  ` : `
                    <div class="empty-state" style="padding:22px;">
                      <i data-lucide="sliders-horizontal"></i>
                      <h4>No Additional Actions Unlocked</h4>
                      <p>Toggle OFF permissions to ON on the left to preview newly unlocked capabilities.</p>
                    </div>
                  `}
                </div>
              </article>

              <article class="panel">
                <div class="panel__header">
                  <div>
                    <h3 class="panel__title">Actions Newly Unavailable (${lostActions.length})</h3>
                    <p class="panel__subtitle">Capabilities ${esc(targetUser.name)} would lose</p>
                  </div>
                  <span class="badge badge-red">Blocked</span>
                </div>
                <div class="panel__body">
                  ${lostActions.length ? `
                    <ul class="impact-list impact-list--loss" style="margin-top:0;">
                      ${lostActions.map((a) => `
                        <li>
                          <i data-lucide="x-circle" style="width:15px;height:15px;flex-shrink:0;"></i>
                          <div>
                            <div style="font-weight:600;">${esc(a.action)}</div>
                            <div class="mono" style="font-size:0.68rem;opacity:0.8;">${esc(a.module)} • perm:${esc(a.perm)}</div>
                          </div>
                        </li>
                      `).join('')}
                    </ul>
                  ` : `
                    <div class="empty-state" style="padding:22px;">
                      <i data-lucide="shield-check"></i>
                      <h4>No Existing Actions Revoked</h4>
                      <p>Toggle active permissions OFF on the left to preview restricted workflows.</p>
                    </div>
                  `}
                </div>
              </article>
            </section>

            <!-- Simulated Workspace Page Access Preview -->
            <article class="panel" style="margin-bottom:20px;">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Simulated Navigation & Module Access</h3>
                  <p class="panel__subtitle">Which BUILDFLOW pages ${esc(targetUser.name)} can enter under this hypothetical configuration</p>
                </div>
              </div>
              <div class="panel__body">
                <div class="sim-page-grid">
                  ${WORKSPACE_PAGES.map((pg) => {
                    const ok = Boolean(simulatedPerms[pg.perm]);
                    const wasOk = Boolean(baselinePerms[pg.perm]);
                    const changed = ok !== wasOk;
                    return `
                      <div class="sim-page-chip ${ok ? 'sim-page-chip--allowed' : 'sim-page-chip--blocked'}">
                        <span>${esc(pg.name)}</span>
                        <span class="mono" style="font-size:0.7rem;font-weight:700;">
                          ${ok ? 'OPEN' : '403'}${changed ? ' *' : ''}
                        </span>
                      </div>
                    `;
                }).join('')}
                </div>
              </div>
            </article>

            <!-- Full Simulated Capability Summary -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Complete Effective Action Matrix (${unchangedAllowed.length + gainedActions.length} Allowed / ${unchangedDenied.length + lostActions.length} Blocked)</h3>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" id="exportSimCsvBtn">
                  <i data-lucide="download"></i> Export Simulation CSV
                </button>
              </div>
              <div class="panel__body panel__body--flush">
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Workflow Action</th>
                        <th>Module</th>
                        <th>Permission</th>
                        <th>Live Status</th>
                        <th>Simulated Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${WORKSPACE_ACTIONS.map((a) => {
                    const liveOk = Boolean(baselinePerms[a.perm]);
                    const simOk = Boolean(simulatedPerms[a.perm]);
                    return `
                          <tr>
                            <td style="font-weight:500;">${esc(a.action)}</td>
                            <td><span class="badge badge-neutral">${esc(a.module)}</span></td>
                            <td class="mono" style="font-size:0.78rem;">${esc(a.perm)}</td>
                            <td><span class="badge ${liveOk ? 'badge-success' : 'badge-neutral'}">${liveOk ? 'Allow' : 'Deny'}</span></td>
                            <td><span class="badge ${simOk ? 'badge-success' : 'badge-red'}">${simOk ? 'Allow' : 'Deny'}</span></td>
                          </tr>
                        `;
                }).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            </article>
          </div>
        </section>
      `;

            // Bind User Switcher
            document.getElementById('simUserSelect').addEventListener('change', (e) => {
                resetSimulationForUser(e.target.value);
                render();
            });

            // Bind Permission Toggles (Memory Only)
            root.querySelectorAll('input[data-sim-perm]').forEach((chk) => {
                chk.addEventListener('change', () => {
                    const key = chk.getAttribute('data-sim-perm');
                    simulatedPerms[key] = chk.checked;
                    render();
                });
            });

            // Bind Quick Presets
            root.querySelectorAll('[data-sim-preset]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const preset = btn.getAttribute('data-sim-preset');
                    const matrix = window.BuildFlowStore.getPermissions();
                    if (preset === 'pm') {
                        simulatedPerms = { ...matrix['Project Manager'] };
                    } else if (preset === 'auditor') {
                        simulatedPerms = { ...matrix['Auditor'] };
                    } else if (preset === 'elevated') {
                        simulatedPerms = { ...baselinePerms, approve: true, reject: true, view_audit_logs: true };
                    } else if (preset === 'minimal') {
                        simulatedPerms = {
                            view: true, create: false, edit: false, delete: false,
                            approve: false, reject: false, manage_users: false,
                            manage_permissions: false, view_audit_logs: false
                        };
                    }
                    render();
                });
            });

            document.getElementById('resetSimBtn').addEventListener('click', () => {
                resetSimulationForUser(targetUser.id);
                window.BuildFlowAuth.showToast('Simulation Reset', `Restored live effective policy for ${targetUser.name}.`, 'forest');
                render();
            });

            document.getElementById('exportSimCsvBtn').addEventListener('click', () => {
                const rows = WORKSPACE_ACTIONS.map((a) => [
                    targetUser.name,
                    targetUser.role,
                    a.action,
                    a.module,
                    a.perm,
                    baselinePerms[a.perm] ? 'ALLOW' : 'DENY',
                    simulatedPerms[a.perm] ? 'ALLOW' : 'DENY',
                    baselinePerms[a.perm] === simulatedPerms[a.perm] ? 'Unchanged' : (simulatedPerms[a.perm] ? 'Gained' : 'Lost')
                ]);
                window.BuildFlowApp.exportCSV(
                    `buildflow-simulation-${targetUser.id.toLowerCase()}.csv`,
                    ['User', 'Role', 'Action', 'Module', 'Permission', 'Current Policy', 'Simulated Policy', 'Impact'],
                    rows
                );
                window.BuildFlowAuth.showToast('Simulation Exported', `Exported What-If report for ${targetUser.name}.`, 'forest');
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initSimulatorPage);
})();