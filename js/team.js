/* ==========================================================================
   BUILDFLOW — TEAM MANAGEMENT CONTROLLER
   Manages workspace directory, role assignment, onboarding, status control,
   search/filter, and team roster CSV export with full RBAC enforcement.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function getRoleBadgeClass(role) {
        if (role === 'Owner') return 'badge-forest';
        if (role === 'Project Manager' || role === 'Engineer') return 'badge-amber';
        if (role === 'Auditor') return 'badge-red';
        return 'badge-neutral';
    }

    function initTeamPage() {
        const root = document.getElementById('teamPageRoot');
        if (!root) return;

        const currentUser = window.BuildFlowApp.initShell({
            activeNav: 'team',
            pageTitle: 'Team & Personnel Management',
            breadcrumb: 'Workspace / Team Management'
        });
        if (!currentUser) return;

        const state = { query: '', role: 'ALL', status: 'ALL' };

        function openUserFormModal(existingUser) {
            const isEdit = Boolean(existingUser);
            const permCheck = window.BuildFlowPermissions.authorizeAction({
                permission: 'manage_users',
                actionName: isEdit ? `Edit Team Member (${existingUser.name})` : 'Onboard New Team Member',
                resource: isEdit ? `${existingUser.id} (${existingUser.role})` : 'Team Directory',
                showExplainerOnDeny: true
            });
            if (!permCheck.allowed) return;

            const roles = window.BuildFlowStore.ROLES;

            window.BuildFlowApp.openModal({
                title: isEdit ? `Manage Personnel — ${existingUser.name}` : 'Add New Workspace Member',
                bodyHtml: `
          <form id="teamMemberForm" novalidate>
            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label" for="tmName">Full Name *</label>
                <input type="text" id="tmName" class="form-control" required
                  placeholder="e.g., Priya Deshpande"
                  value="${isEdit ? esc(existingUser.name) : ''}" />
                <span class="form-error" id="tmNameErr"></span>
              </div>
              <div class="form-group">
                <label class="form-label" for="tmEmail">Corporate Email *</label>
                <input type="email" id="tmEmail" class="form-control" required
                  placeholder="priya@buildflow.demo"
                  value="${isEdit ? esc(existingUser.email) : ''}" ${isEdit ? 'disabled' : ''} />
                <span class="form-error" id="tmEmailErr"></span>
              </div>
            </div>

            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label" for="tmRole">Assigned Role *</label>
                <select id="tmRole" class="form-control">
                  ${roles.map((r) => `
                    <option value="${esc(r)}" ${isEdit && existingUser.role === r ? 'selected' : (!isEdit && r === 'Site Supervisor' ? 'selected' : '')}>${esc(r)}</option>
                  `).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="tmDept">Department / Trade *</label>
                <input type="text" id="tmDept" class="form-control" required
                  placeholder="e.g., Structural Engineering"
                  value="${isEdit ? esc(existingUser.department) : ''}" />
              </div>
            </div>

            <div class="form-grid-2">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="tmPhone">Contact Phone</label>
                <input type="text" id="tmPhone" class="form-control mono"
                  placeholder="+91 98201 00000"
                  value="${isEdit ? esc(existingUser.phone || '') : ''}" />
              </div>
              ${!isEdit ? `
                <div class="form-group" style="margin-bottom:0;">
                  <label class="form-label" for="tmPass">Temporary Demo Password *</label>
                  <input type="text" id="tmPass" class="form-control mono" value="Password@123" required />
                </div>
              ` : `
                <div class="form-group" style="margin-bottom:0;">
                  <label class="form-label" for="tmStatus">Account Status</label>
                  <select id="tmStatus" class="form-control" ${existingUser.id === currentUser.id ? 'disabled' : ''}>
                    <option value="Active" ${existingUser.status === 'Active' ? 'selected' : ''}>Active</option>
                    <option value="Suspended" ${existingUser.status === 'Suspended' ? 'selected' : ''}>Suspended</option>
                  </select>
                </div>
              `}
            </div>
          </form>
        `,
                footerHtml: `
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-primary btn-sm" id="saveTeamMemberBtn">
            <i data-lucide="save"></i>
            ${isEdit ? 'Save Personnel Changes' : 'Add Team Member'}
          </button>
        `
            });

            document.getElementById('saveTeamMemberBtn').addEventListener('click', () => {
                const name = document.getElementById('tmName').value.trim();
                const email = document.getElementById('tmEmail').value.trim().toLowerCase();
                const role = document.getElementById('tmRole').value;
                const department = document.getElementById('tmDept').value.trim() || 'Field Operations';
                const phone = document.getElementById('tmPhone').value.trim() || 'Not provided';

                const nameErr = document.getElementById('tmNameErr');
                const emailErr = document.getElementById('tmEmailErr');
                let valid = true;

                if (name.length < 2) {
                    nameErr.textContent = 'Full name is required.';
                    nameErr.classList.add('visible');
                    valid = false;
                } else {
                    nameErr.classList.remove('visible');
                }

                const users = window.BuildFlowStore.getUsers();
                if (!isEdit) {
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                        emailErr.textContent = 'Enter a valid email address.';
                        emailErr.classList.add('visible');
                        valid = false;
                    } else if (users.some((u) => u.email.toLowerCase() === email)) {
                        emailErr.textContent = 'A user with this email already exists.';
                        emailErr.classList.add('visible');
                        valid = false;
                    } else {
                        emailErr.classList.remove('visible');
                    }
                }
                if (!valid) return;

                // Guardrail: prevent removing the last active Owner
                if (isEdit && existingUser.role === 'Owner' && role !== 'Owner') {
                    const activeOwners = users.filter((u) => u.role === 'Owner' && u.status === 'Active');
                    if (activeOwners.length <= 1) {
                        window.BuildFlowAuth.showToast('Governance Guardrail', 'At least one active Owner account must remain in the workspace.', 'red');
                        return;
                    }
                }

                const initials = name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('') || 'BF';

                if (isEdit) {
                    const idx = users.findIndex((u) => u.id === existingUser.id);
                    const status = document.getElementById('tmStatus').value;
                    const prevRole = users[idx].role;
                    users[idx] = {
                        ...users[idx],
                        name,
                        role,
                        department,
                        phone,
                        status,
                        avatarInitials: initials
                    };

                    if (prevRole !== role) {
                        const notifs = window.BuildFlowStore.getNotifications();
                        notifs.unshift({
                            id: `NTF-${Date.now().toString().slice(-4)}`,
                            type: 'permission',
                            severity: 'amber',
                            title: `Role Reassigned: ${name}`,
                            message: `${currentUser.name} changed ${name} from ${prevRole} to ${role}.`,
                            targetRoles: ['Owner', 'Project Manager', 'Auditor'],
                            timestamp: new Date().toISOString(),
                            read: false
                        });
                        window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));
                    }
                } else {
                    const password = document.getElementById('tmPass').value || 'Password@123';
                    users.push({
                        id: `USR-${String(users.length + 1).padStart(3, '0')}`,
                        name,
                        email,
                        password,
                        role,
                        department,
                        phone,
                        status: 'Active',
                        joinedAt: new Date().toISOString().split('T')[0],
                        avatarInitials: initials
                    });
                }

                window.BuildFlowStore.saveUsers(users);
                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast(
                    isEdit ? 'Member Updated' : 'Member Added',
                    isEdit ? `${name} (${role}) saved.` : `${name} onboarded as ${role}.`,
                    'success'
                );
                renderTable();
            });
        }

        function toggleUserStatus(targetUser) {
            if (targetUser.id === currentUser.id) {
                window.BuildFlowAuth.showToast('Action Blocked', 'You cannot suspend your own active session.', 'amber');
                return;
            }

            const nextStatus = targetUser.status === 'Active' ? 'Suspended' : 'Active';
            const permCheck = window.BuildFlowPermissions.authorizeAction({
                permission: 'manage_users',
                actionName: `${nextStatus === 'Suspended' ? 'Suspend' : 'Reactivate'} Account (${targetUser.name})`,
                resource: `${targetUser.id} (${targetUser.role})`,
                showExplainerOnDeny: true
            });
            if (!permCheck.allowed) return;

            const users = window.BuildFlowStore.getUsers();
            const idx = users.findIndex((u) => u.id === targetUser.id);
            if (idx !== -1) {
                users[idx].status = nextStatus;
                window.BuildFlowStore.saveUsers(users);
                window.BuildFlowAuth.showToast(
                    `Account ${nextStatus}`,
                    `${targetUser.name} is now ${nextStatus}.`,
                    nextStatus === 'Active' ? 'success' : 'amber'
                );
                renderTable();
            }
        }

        function renderLayout() {
            const roles = window.BuildFlowStore.ROLES;
            root.innerHTML = `
        <section class="workspace-kpi-strip" id="teamKpiStrip"></section>

        <section class="toolbar">
          <div class="toolbar__group">
            <div class="search-box">
              <i data-lucide="search"></i>
              <input type="search" id="teamSearchInput" placeholder="Search name, email, department..." aria-label="Search team" />
            </div>

            <select id="teamRoleFilter" class="select-sm" aria-label="Filter by role">
              <option value="ALL">All 6 Roles</option>
              ${roles.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}
            </select>

            <select id="teamStatusFilter" class="select-sm" aria-label="Filter by status">
              <option value="ALL">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Suspended">Suspended</option>
            </select>
          </div>

          <div class="toolbar__group">
            <button type="button" class="btn btn-secondary btn-sm" id="exportTeamCsvBtn">
              <i data-lucide="download"></i> Export Roster CSV
            </button>
            <button type="button" class="btn btn-primary btn-sm" id="addTeamMemberBtn">
              <i data-lucide="user-plus"></i> Add Team Member
            </button>
          </div>
        </section>

        <section class="panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">Workspace Personnel Directory</h2>
              <p class="panel__subtitle">Role assignment immediately controls permissions across projects, blueprints, and approvals</p>
            </div>
            <span class="badge badge-neutral mono" id="teamCountBadge">0 members</span>
          </div>
          <div class="panel__body panel__body--flush" id="teamTableWrap"></div>
        </section>
      `;

            document.getElementById('teamSearchInput').addEventListener('input', (e) => {
                state.query = e.target.value;
                renderTable();
            });
            document.getElementById('teamRoleFilter').addEventListener('change', (e) => {
                state.role = e.target.value;
                renderTable();
            });
            document.getElementById('teamStatusFilter').addEventListener('change', (e) => {
                state.status = e.target.value;
                renderTable();
            });

            document.getElementById('addTeamMemberBtn').addEventListener('click', () => openUserFormModal(null));

            document.getElementById('exportTeamCsvBtn').addEventListener('click', () => {
                const users = window.BuildFlowStore.getUsers();
                const projects = window.BuildFlowStore.getProjects();
                const rows = users.map((u) => [
                    u.id,
                    u.name,
                    u.email,
                    u.role,
                    u.department,
                    u.phone || '',
                    u.status,
                    u.joinedAt,
                    projects.filter((p) => (p.teamIds || []).includes(u.id)).length
                ]);
                window.BuildFlowApp.exportCSV(
                    `buildflow-team-roster-${new Date().toISOString().split('T')[0]}.csv`,
                    ['User ID', 'Name', 'Email', 'Role', 'Department', 'Phone', 'Status', 'Joined', 'Assigned Projects'],
                    rows
                );
                window.BuildFlowAuth.showToast('Roster Exported', `Exported ${rows.length} personnel records.`, 'forest');
            });
        }

        function renderTable() {
            const users = window.BuildFlowStore.getUsers();
            const projects = window.BuildFlowStore.getProjects();
            const q = state.query.trim().toLowerCase();

            const filtered = users.filter((u) => {
                const matchQ = !q ||
                    u.name.toLowerCase().includes(q) ||
                    u.email.toLowerCase().includes(q) ||
                    (u.department || '').toLowerCase().includes(q);
                const matchRole = state.role === 'ALL' || u.role === state.role;
                const matchStatus = state.status === 'ALL' || u.status === state.status;
                return matchQ && matchRole && matchStatus;
            });

            const activeCount = users.filter((u) => u.status === 'Active').length;
            const suspendedCount = users.filter((u) => u.status === 'Suspended').length;
            const privilegedCount = users.filter((u) => ['Owner', 'Project Manager', 'Engineer'].includes(u.role)).length;

            document.getElementById('teamKpiStrip').innerHTML = `
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Total Personnel</span>
            <span class="kpi-card__icon"><i data-lucide="users"></i></span>
          </div>
          <div class="kpi-card__value">${String(users.length).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Across 6 RBAC role tiers</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Active Accounts</span>
            <span class="kpi-card__icon"><i data-lucide="user-check"></i></span>
          </div>
          <div class="kpi-card__value">${String(activeCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Authorized to sign in</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Approval / Admin</span>
            <span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="shield-check"></i></span>
          </div>
          <div class="kpi-card__value">${String(privilegedCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Owner, PM & Engineering leads</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Suspended</span>
            <span class="kpi-card__icon ${suspendedCount ? 'kpi-card__icon--red' : 'kpi-card__icon--neutral'}"><i data-lucide="user-x"></i></span>
          </div>
          <div class="kpi-card__value">${String(suspendedCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Blocked at login gateway</div>
        </article>
      `;

            document.getElementById('teamCountBadge').textContent = `${filtered.length} members`;

            const wrap = document.getElementById('teamTableWrap');
            if (!filtered.length) {
                wrap.innerHTML = `
          <div class="empty-state">
            <i data-lucide="users"></i>
            <h4>No Matching Personnel</h4>
            <p>Adjust search filters or onboard a new team member.</p>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Department</th>
                <th>Assigned Sites</th>
                <th>Status</th>
                <th>Joined</th>
                <th style="text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map((u) => {
                const siteCount = projects.filter((p) => (p.teamIds || []).includes(u.id)).length;
                const activePasses = window.BuildFlowPermissions.getActiveTempPassesForUser(u.id);
                return `
                  <tr>
                    <td>
                      <div class="user-cell">
                        <div class="avatar ${u.id === currentUser.id ? 'avatar--amber' : ''}">${esc(u.avatarInitials || 'BF')}</div>
                        <div>
                          <div class="user-cell__name">
                            ${esc(u.name)}
                            ${u.id === currentUser.id ? '<span class="badge badge-forest" style="margin-left:6px;">You</span>' : ''}
                          </div>
                          <div class="user-cell__email">${esc(u.email)}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span class="badge ${getRoleBadgeClass(u.role)}">${esc(u.role)}</span>
                      ${activePasses.length ? '<div style="margin-top:4px;"><span class="badge badge-amber">Temp Pass Active</span></div>' : ''}
                    </td>
                    <td style="font-size:0.84rem;color:var(--concrete-700);">${esc(u.department)}</td>
                    <td class="mono" style="font-size:0.82rem;">${siteCount} project(s)</td>
                    <td>
                      <span class="status-dot ${u.status === 'Suspended' ? 'status-dot--suspended' : ''}">${esc(u.status)}</span>
                    </td>
                    <td class="mono" style="font-size:0.78rem;color:var(--concrete-500);">${window.BuildFlowApp.formatDate(u.joinedAt)}</td>
                    <td style="text-align:right;white-space:nowrap;">
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-user="${esc(u.id)}">
                        <i data-lucide="pencil"></i> Edit / Role
                      </button>
                      <button type="button" class="btn btn-ghost btn-sm" data-toggle-status="${esc(u.id)}"
                        style="color:${u.status === 'Active' ? 'var(--red-600)' : 'var(--forest-800)'};">
                        ${u.status === 'Active' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                `;
            }).join('')}
            </tbody>
          </table>
        </div>
      `;

            wrap.querySelectorAll('[data-edit-user]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const target = window.BuildFlowStore.getUsers().find((x) => x.id === btn.getAttribute('data-edit-user'));
                    if (target) openUserFormModal(target);
                });
            });

            wrap.querySelectorAll('[data-toggle-status]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const target = window.BuildFlowStore.getUsers().find((x) => x.id === btn.getAttribute('data-toggle-status'));
                    if (target) toggleUserStatus(target);
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        renderLayout();
        renderTable();
    }

    document.addEventListener('DOMContentLoaded', initTeamPage);
})();