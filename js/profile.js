/* ==========================================================================
   BUILDFLOW — USER PROFILE CONTROLLER
   Displays personal identity, live effective capabilities, assigned sites,
   recent audit trail, profile editing, and password updates.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function initProfilePage() {
        const root = document.getElementById('profilePageRoot');
        if (!root) return;

        const initialUser = window.BuildFlowApp.initShell({
            activeNav: 'profile',
            pageTitle: 'User Profile & Effective Access',
            breadcrumb: 'Workspace / User Profile'
        });
        if (!initialUser) return;

        function render() {
            const user = window.BuildFlowAuth.getCurrentUser();
            if (!user) return;

            const permDefs = window.BuildFlowStore.PERMISSION_LIST;
            const evaluatedPerms = permDefs.map((p) => ({
                ...p,
                eval: window.BuildFlowPermissions.evaluatePermission(user, p.key)
            }));
            const allowedCount = evaluatedPerms.filter((p) => p.eval.allowed).length;

            const assignedProjects = window.BuildFlowStore.getProjects().filter((p) =>
                (p.teamIds || []).includes(user.id)
            );
            const personalLogs = window.BuildFlowStore.getAuditLogs()
                .filter((l) => l.user === user.name)
                .slice(0, 8);
            const activePasses = window.BuildFlowPermissions.getActiveTempPassesForUser(user.id);

            root.innerHTML = `
        <!-- Profile Identity Hero -->
        <section class="profile-hero">
          <div class="profile-hero__identity">
            <div class="profile-avatar-lg">${esc(user.avatarInitials || 'BF')}</div>
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                <span class="badge badge-forest">${esc(user.role)}</span>
                <span class="badge badge-neutral mono">${esc(user.id)}</span>
                <span class="badge badge-success">${esc(user.status)}</span>
              </div>
              <h2 style="font-size:1.55rem;margin-bottom:3px;">${esc(user.name)}</h2>
              <div class="mono" style="font-size:0.8rem;color:var(--concrete-500);">
                ${esc(user.email)} • ${esc(user.department)} • Joined ${window.BuildFlowApp.formatDate(user.joinedAt)}
              </div>
            </div>
          </div>

          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <a href="settings.html" class="btn btn-secondary btn-sm">
              <i data-lucide="settings"></i> Workspace Settings
            </a>
            <button type="button" class="btn btn-danger btn-sm" id="profileSignOutBtn">
              <i data-lucide="log-out"></i> Sign Out
            </button>
          </div>
        </section>

        ${activePasses.length ? `
          <div class="notice-box notice-box--amber" style="margin-bottom:20px;">
            <i data-lucide="clock-alert"></i>
            <div>
              <strong>Temporary Elevation Active:</strong> You hold ${activePasses.length} active Temporary Access Pass granting
              <code>${activePasses.map((p) => p.permissions.join(', ')).join('; ')}</code>.
            </div>
          </div>
        ` : ''}

        <!-- Two-Column Profile Workspace -->
        <section class="profile-grid">
          <!-- Left Column: Edit Profile & Security Password -->
          <div style="display:flex;flex-direction:column;gap:20px;">
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Account Details</h3>
                  <p class="panel__subtitle">Update your display name, department, and site contact number</p>
                </div>
              </div>
              <div class="panel__body">
                <form id="profileUpdateForm" novalidate>
                  <div class="form-grid-2">
                    <div class="form-group">
                      <label class="form-label" for="profName">Full Name *</label>
                      <input type="text" id="profName" class="form-control" value="${esc(user.name)}" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="profEmail">Work Email (Read-Only)</label>
                      <input type="email" id="profEmail" class="form-control mono" value="${esc(user.email)}" disabled />
                    </div>
                  </div>

                  <div class="form-grid-2">
                    <div class="form-group" style="margin-bottom:0;">
                      <label class="form-label" for="profDept">Department / Trade</label>
                      <input type="text" id="profDept" class="form-control" value="${esc(user.department)}" />
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                      <label class="form-label" for="profPhone">Phone Number</label>
                      <input type="text" id="profPhone" class="form-control mono" value="${esc(user.phone || '')}" />
                    </div>
                  </div>

                  <div style="display:flex;justify-content:flex-end;margin-top:18px;">
                    <button type="submit" class="btn btn-primary btn-sm">
                      <i data-lucide="save"></i> Save Profile Changes
                    </button>
                  </div>
                </form>
              </div>
            </article>

            <!-- Live Effective Capabilities -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">My Live Effective Capabilities (${allowedCount}/${permDefs.length})</h3>
                  <p class="panel__subtitle">Evaluated in real time from RBAC matrix, Temporary Passes & Emergency Overrides</p>
                </div>
                <span class="badge badge-forest">${esc(user.role)}</span>
              </div>
              <div class="panel__body">
                <div class="capability-grid">
                  ${evaluatedPerms.map((p) => {
                const isElevated = p.eval.allowed && !p.eval.source.startsWith('Role Matrix');
                const tileCls = isElevated ? 'capability-tile--elevated' : p.eval.allowed ? 'capability-tile--allow' : '';
                return `
                      <div class="capability-tile ${tileCls}">
                        <div class="capability-tile__top">
                          <span>${esc(p.label)}</span>
                          <span class="badge ${p.eval.allowed ? (isElevated ? 'badge-amber' : 'badge-success') : 'badge-neutral'}">
                            ${p.eval.allowed ? 'ALLOW' : 'DENY'}
                          </span>
                        </div>
                        <div class="capability-tile__source">${esc(p.eval.source)}</div>
                      </div>
                    `;
            }).join('')}
                </div>
              </div>
            </article>

            <!-- Password Update (Demo LocalStorage) -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Change Demo Password</h3>
                  <p class="panel__subtitle">Updates your stored browser password for this demo account</p>
                </div>
              </div>
              <div class="panel__body">
                <form id="profilePasswordForm" novalidate>
                  <div class="form-group">
                    <label class="form-label" for="currPass">Current Password</label>
                    <input type="password" id="currPass" class="form-control" placeholder="Current password (demo default: Password@123)" required />
                  </div>
                  <div class="form-grid-2">
                    <div class="form-group" style="margin-bottom:0;">
                      <label class="form-label" for="newPass">New Password (min 8 chars)</label>
                      <input type="password" id="newPass" class="form-control" placeholder="Enter new password" required />
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                      <label class="form-label" for="confirmNewPass">Confirm New Password</label>
                      <input type="password" id="confirmNewPass" class="form-control" placeholder="Re-enter new password" required />
                    </div>
                  </div>
                  <div style="display:flex;justify-content:flex-end;margin-top:16px;">
                    <button type="submit" class="btn btn-secondary btn-sm">
                      <i data-lucide="key-round"></i> Update Password
                    </button>
                  </div>
                </form>
              </div>
            </article>
          </div>

          <!-- Right Column: Assigned Projects & Personal Audit Trail -->
          <div style="display:flex;flex-direction:column;gap:20px;">
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Assigned Construction Sites (${assignedProjects.length})</h3>
                  <p class="panel__subtitle">Projects where you are listed on the site roster</p>
                </div>
                <a href="projects.html" class="btn btn-ghost btn-sm">All Sites</a>
              </div>
              <div class="panel__body">
                ${assignedProjects.length ? `
                  <div class="stack-list">
                    ${assignedProjects.map((p) => {
                const health = window.BuildFlowStore.calculateProjectHealth(p);
                return `
                        <a href="project-details.html?id=${encodeURIComponent(p.id)}" class="health-item">
                          <div class="health-item__top">
                            <span class="health-item__name">${esc(p.name)}</span>
                            <span class="badge ${health >= 80 ? 'badge-success' : health >= 60 ? 'badge-amber' : 'badge-red'}">Health ${health}</span>
                          </div>
                          <div class="health-item__meta">
                            <span>${esc(p.code)} • ${esc(p.status)}</span>
                            <span>Due ${window.BuildFlowApp.formatDate(p.deadline)}</span>
                          </div>
                        </a>
                      `;
            }).join('')}
                  </div>
                ` : '<p style="font-size:0.85rem;color:var(--concrete-500);">You are not directly assigned to a site roster yet.</p>'}
              </div>
            </article>

            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">My Recent Audit Activity (${personalLogs.length})</h3>
                  <p class="panel__subtitle">Latest actions recorded under your account</p>
                </div>
              </div>
              <div class="panel__body">
                ${personalLogs.length ? personalLogs.map((l) => `
                  <div class="feed-row">
                    <span class="badge ${l.decision === 'ALLOW' ? 'badge-success' : 'badge-red'}">${l.decision}</span>
                    <div class="feed-row__content">
                      <div class="feed-row__title">${esc(l.action)}</div>
                      <div class="feed-row__sub mono">${esc(l.resource)} • ${window.BuildFlowApp.formatDateTime(l.timestamp)}</div>
                    </div>
                  </div>
                `).join('') : '<p style="font-size:0.85rem;color:var(--concrete-500);">No personal activity logged yet.</p>'}
              </div>
            </article>
          </div>
        </section>
      `;

            // Bind Sign Out
            document.getElementById('profileSignOutBtn').addEventListener('click', () => {
                window.BuildFlowAuth.logout(true);
            });

            // Bind Profile Update Form
            document.getElementById('profileUpdateForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const name = document.getElementById('profName').value.trim();
                const department = document.getElementById('profDept').value.trim() || user.department;
                const phone = document.getElementById('profPhone').value.trim() || 'Not provided';

                if (name.length < 2) {
                    window.BuildFlowAuth.showToast('Validation Error', 'Display name must be at least 2 characters.', 'red');
                    return;
                }

                const users = window.BuildFlowStore.getUsers();
                const idx = users.findIndex((u) => u.id === user.id);
                if (idx !== -1) {
                    const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || 'BF';
                    users[idx] = { ...users[idx], name, department, phone, avatarInitials: initials };
                    window.BuildFlowStore.saveUsers(users);
                    window.BuildFlowStore.appendAuditLog({
                        user: name,
                        role: user.role,
                        action: 'Update User Profile',
                        resource: `Account ${user.id}`,
                        permissionChecked: 'view',
                        decision: 'ALLOW',
                        explanation: 'User updated personal display name, department, or phone details.'
                    });
                    window.BuildFlowAuth.showToast('Profile Saved', 'Your profile updates have been saved to LocalStorage.', 'success');
                    setTimeout(() => window.location.reload(), 450);
                }
            });

            // Bind Password Update Form
            document.getElementById('profilePasswordForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const curr = document.getElementById('currPass').value;
                const next = document.getElementById('newPass').value;
                const conf = document.getElementById('confirmNewPass').value;

                if (curr !== user.password) {
                    window.BuildFlowAuth.showToast('Incorrect Password', 'Current password does not match your account.', 'red');
                    return;
                }
                if (next.length < 8) {
                    window.BuildFlowAuth.showToast('Weak Password', 'New password must be at least 8 characters.', 'amber');
                    return;
                }
                if (next !== conf) {
                    window.BuildFlowAuth.showToast('Mismatch', 'New password and confirmation do not match.', 'red');
                    return;
                }

                const users = window.BuildFlowStore.getUsers();
                const idx = users.findIndex((u) => u.id === user.id);
                if (idx !== -1) {
                    users[idx].password = next;
                    window.BuildFlowStore.saveUsers(users);
                    window.BuildFlowStore.appendAuditLog({
                        user: user.name,
                        role: user.role,
                        action: 'Change Account Password',
                        resource: `Account ${user.id}`,
                        permissionChecked: 'authentication',
                        decision: 'ALLOW',
                        explanation: 'User updated account password in browser demo store.'
                    });
                    window.BuildFlowAuth.showToast('Password Updated', 'Your demo account password has been updated.', 'success');
                    document.getElementById('profilePasswordForm').reset();
                }
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initProfilePage);
})();