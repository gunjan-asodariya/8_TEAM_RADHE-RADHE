/* ==========================================================================
   BUILDFLOW — PROJECT MANAGEMENT & PROJECT DETAILS CONTROLLER
   Handles full CRUD, RBAC enforcement, search/filter, Health Score breakdown,
   team assignment, Digital Site Handover, and CSV export.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function getProjectProgress(project) {
        const stages = project.stages || [];
        if (!stages.length) return 0;
        return Math.round(stages.reduce((sum, s) => sum + (Number(s.progress) || 0), 0) / stages.length);
    }

    function getStatusBadgeClass(status) {
        if (status === 'Completed') return 'badge-success';
        if (status === 'At Risk' || status === 'On Hold') return 'badge-red';
        if (status === 'Planning') return 'badge-neutral';
        return 'badge-amber';
    }

    function getHealthBadgeClass(score) {
        if (score >= 80) return 'badge-success';
        if (score >= 60) return 'badge-amber';
        return 'badge-red';
    }

    function createDefaultStages(projectId, supervisorId, deadlineStr) {
        const baseTime = Date.now();
        const targetTime = deadlineStr ? new Date(deadlineStr).getTime() : baseTime + 180 * 86400000;
        const span = Math.max(30 * 86400000, targetTime - baseTime);

        return window.BuildFlowStore.STANDARD_STAGES.map((stageName, idx) => {
            const stageDate = new Date(baseTime + (span * (idx + 1)) / 7).toISOString().split('T')[0];
            return {
                id: `STG-${projectId.replace('PRJ-', '')}-${idx + 1}`,
                name: stageName,
                status: idx === 0 ? 'In Progress' : 'Not Started',
                progress: idx === 0 ? 15 : 0,
                supervisorId: supervisorId || 'USR-004',
                dueDate: stageDate,
                approvalStatus: 'Draft',
                rejectionReason: '',
                checklist: [
                    { label: `${stageName} technical safety verification`, done: false },
                    { label: `${stageName} blueprint tolerance sign-off`, done: false }
                ],
                evidence: [],
                history: [{ date: new Date().toISOString().split('T')[0], note: 'Stage initialized on project creation.' }]
            };
        });
    }

    /* ------------------------------------------------------------------------
       CREATE / EDIT PROJECT MODAL (SHARED BY BOTH PAGES)
       ------------------------------------------------------------------------ */
    function openProjectFormModal(existingProject, onSaved) {
        const isEdit = Boolean(existingProject);
        const permCheck = window.BuildFlowPermissions.authorizeAction({
            permission: isEdit ? 'edit' : 'create',
            actionName: isEdit ? `Edit Project (${existingProject.code})` : 'Create New Construction Project',
            resource: isEdit ? `${existingProject.id} (${existingProject.name})` : 'Projects Portfolio',
            showExplainerOnDeny: true
        });

        if (!permCheck.allowed) return;

        const users = window.BuildFlowStore.getUsers();
        const managers = users.filter((u) => ['Owner', 'Project Manager'].includes(u.role));
        const selectedTeam = new Set(existingProject ? existingProject.teamIds || [] : users.slice(0, 5).map((u) => u.id));

        const bodyHtml = `
      <form id="projectCrudForm" novalidate>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="prjName">Project Name *</label>
            <input type="text" id="prjName" class="form-control" required
              placeholder="e.g., Horizon Metro Depot"
              value="${isEdit ? esc(existingProject.name) : ''}" />
            <span class="form-error" id="prjNameErr"></span>
          </div>
          <div class="form-group">
            <label class="form-label" for="prjCode">Project Code *</label>
            <input type="text" id="prjCode" class="form-control mono" required
              placeholder="e.g., BF-HMD-26"
              value="${isEdit ? esc(existingProject.code) : `BF-PRJ-${String(Date.now()).slice(-3)}`}" />
            <span class="form-error" id="prjCodeErr"></span>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="prjClient">Client Organization *</label>
            <input type="text" id="prjClient" class="form-control" required
              placeholder="e.g., Metro Infrastructure Corp"
              value="${isEdit ? esc(existingProject.client) : ''}" />
            <span class="form-error" id="prjClientErr"></span>
          </div>
          <div class="form-group">
            <label class="form-label" for="prjLocation">Site Location *</label>
            <input type="text" id="prjLocation" class="form-control" required
              placeholder="e.g., Ahmedabad, GJ"
              value="${isEdit ? esc(existingProject.location) : ''}" />
            <span class="form-error" id="prjLocationErr"></span>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="prjBudget">Allocated Budget (INR) *</label>
            <input type="number" id="prjBudget" class="form-control mono" min="100000" step="100000" required
              value="${isEdit ? Number(existingProject.budget) : 25000000}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="prjSpent">Spent to Date (INR)</label>
            <input type="number" id="prjSpent" class="form-control mono" min="0" step="100000"
              value="${isEdit ? Number(existingProject.spent || 0) : 0}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="prjStatus">Project Status</label>
            <select id="prjStatus" class="form-control">
              ${['Planning', 'In Progress', 'At Risk', 'On Hold', 'Completed'].map((st) => `
                <option value="${st}" ${isEdit && existingProject.status === st ? 'selected' : (!isEdit && st === 'In Progress' ? 'selected' : '')}>${st}</option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="prjDeadline">Target Deadline *</label>
            <input type="date" id="prjDeadline" class="form-control mono" required
              value="${isEdit ? esc(existingProject.deadline) : new Date(Date.now() + 180 * 86400000).toISOString().split('T')[0]}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="prjManager">Project Manager</label>
          <select id="prjManager" class="form-control">
            ${managers.map((m) => `
              <option value="${m.id}" ${isEdit && existingProject.managerId === m.id ? 'selected' : ''}>
                ${esc(m.name)} (${esc(m.role)})
              </option>
            `).join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="prjDesc">Engineering Scope &amp; Description</label>
          <textarea id="prjDesc" class="form-textarea" placeholder="Summarize structural specifications, compliance standards, and site scope...">${isEdit ? esc(existingProject.description) : ''}</textarea>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Assigned Team Members</label>
          <div class="team-picker">
            ${users.map((u) => `
              <label class="team-picker__item">
                <input type="checkbox" name="teamIds" value="${u.id}" ${selectedTeam.has(u.id) ? 'checked' : ''} />
                <div>
                  <div style="font-weight:600;line-height:1.2;">${esc(u.name)}</div>
                  <div class="mono" style="font-size:0.68rem;color:var(--concrete-500);">${esc(u.role)}</div>
                </div>
              </label>
            `).join('')}
          </div>
        </div>
      </form>
    `;

        window.BuildFlowApp.openModal({
            title: isEdit ? `Edit Project — ${existingProject.code}` : 'Create New Construction Project',
            size: 'lg',
            bodyHtml,
            footerHtml: `
        <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-primary btn-sm" id="saveProjectSubmitBtn">
          <i data-lucide="save"></i>
          ${isEdit ? 'Save Changes' : 'Create Project'}
        </button>
      `
        });

        document.getElementById('saveProjectSubmitBtn').addEventListener('click', () => {
            const name = document.getElementById('prjName').value.trim();
            const code = document.getElementById('prjCode').value.trim().toUpperCase();
            const client = document.getElementById('prjClient').value.trim();
            const location = document.getElementById('prjLocation').value.trim();
            const budget = Math.max(0, Number(document.getElementById('prjBudget').value) || 0);
            const spent = Math.max(0, Number(document.getElementById('prjSpent').value) || 0);
            const status = document.getElementById('prjStatus').value;
            const deadline = document.getElementById('prjDeadline').value;
            const managerId = document.getElementById('prjManager').value;
            const description = document.getElementById('prjDesc').value.trim();
            const checkedTeam = Array.from(document.querySelectorAll('input[name="teamIds"]:checked')).map((el) => el.value);

            let valid = true;
            const checkField = (val, errId, msg) => {
                const errEl = document.getElementById(errId);
                if (!val) {
                    errEl.textContent = msg;
                    errEl.classList.add('visible');
                    valid = false;
                } else {
                    errEl.classList.remove('visible');
                }
            };

            checkField(name, 'prjNameErr', 'Project name is required.');
            checkField(code, 'prjCodeErr', 'Project code is required.');
            checkField(client, 'prjClientErr', 'Client name is required.');
            checkField(location, 'prjLocationErr', 'Site location is required.');
            if (!valid) return;

            const projects = window.BuildFlowStore.getProjects();
            const currentUser = window.BuildFlowAuth.getCurrentUser();

            if (isEdit) {
                const idx = projects.findIndex((p) => p.id === existingProject.id);
                if (idx !== -1) {
                    projects[idx] = {
                        ...projects[idx],
                        name,
                        code,
                        client,
                        location,
                        budget,
                        spent,
                        status,
                        deadline,
                        managerId,
                        description,
                        teamIds: checkedTeam.length ? checkedTeam : projects[idx].teamIds
                    };
                }
            } else {
                const newId = `PRJ-${100 + projects.length + Math.floor(Math.random() * 80 + 10)}`;
                const supervisor = users.find((u) => u.role === 'Site Supervisor');
                const newProject = {
                    id: newId,
                    code,
                    name,
                    client,
                    location,
                    budget,
                    spent,
                    status,
                    startDate: new Date().toISOString().split('T')[0],
                    deadline,
                    managerId,
                    teamIds: checkedTeam.length ? checkedTeam : [currentUser.id],
                    description: description || 'Standard 7-stage commercial construction package.',
                    stages: createDefaultStages(newId, supervisor ? supervisor.id : 'USR-004', deadline)
                };
                projects.unshift(newProject);
            }

            const saved = window.BuildFlowStore.saveProjects(projects);
            if (!saved.ok) {
                window.BuildFlowAuth.showToast('Storage Error', saved.error, 'red');
                return;
            }

            window.BuildFlowApp.closeModal();
            window.BuildFlowAuth.showToast(
                isEdit ? 'Project Updated' : 'Project Created',
                `${name} (${code}) persisted to LocalStorage and logged.`,
                'success'
            );
            if (typeof onSaved === 'function') onSaved();
        });
    }

    /* ------------------------------------------------------------------------
       DELETE PROJECT WITH RBAC & CONFIRMATION MODAL
       ------------------------------------------------------------------------ */
    function openDeleteProjectModal(project, onDeleted) {
        const permCheck = window.BuildFlowPermissions.authorizeAction({
            permission: 'delete',
            actionName: `Delete Project (${project.code})`,
            resource: `${project.id} — ${project.name}`,
            showExplainerOnDeny: true
        });

        if (!permCheck.allowed) return;

        window.BuildFlowApp.openModal({
            title: 'Confirm Permanent Project Deletion',
            bodyHtml: `
        <div class="notice-box notice-box--red" style="margin-bottom:16px;">
          <i data-lucide="alert-triangle"></i>
          <div>
            You are about to permanently remove <strong>${esc(project.name)} (${esc(project.code)})</strong> and all 7 construction stage records from LocalStorage.
          </div>
        </div>
        <p style="font-size:0.88rem;color:var(--concrete-700);">
          This action is irreversible in the current session unless you restore default demo data in Settings. An immutable audit record has been generated.
        </p>
      `,
            footerHtml: `
        <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-danger btn-sm" id="confirmDeleteProjectBtn">
          <i data-lucide="trash-2"></i>
          Delete Permanently
        </button>
      `
        });

        document.getElementById('confirmDeleteProjectBtn').addEventListener('click', () => {
            const remaining = window.BuildFlowStore.getProjects().filter((p) => p.id !== project.id);
            window.BuildFlowStore.saveProjects(remaining);
            window.BuildFlowApp.closeModal();
            window.BuildFlowAuth.showToast('Project Deleted', `${project.name} was removed from the portfolio.`, 'amber');
            if (typeof onDeleted === 'function') onDeleted();
        });
    }

    /* ------------------------------------------------------------------------
       PROJECTS OVERVIEW PAGE (projects.html)
       ------------------------------------------------------------------------ */
    function initProjectsOverviewPage() {
        const listRoot = document.getElementById('projectsContainer');
        if (!listRoot) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'projects',
            pageTitle: 'Projects Portfolio',
            breadcrumb: 'Operations / Projects'
        });
        if (!user) return;

        let currentView = 'grid';
        const searchInput = document.getElementById('projectSearchInput');
        const statusFilter = document.getElementById('projectStatusFilter');
        const healthFilter = document.getElementById('projectHealthFilter');

        function getFilteredProjects() {
            const q = (searchInput.value || '').trim().toLowerCase();
            const status = statusFilter.value;
            const health = healthFilter.value;

            return window.BuildFlowStore.getProjects().filter((p) => {
                const matchesQuery =
                    !q ||
                    p.name.toLowerCase().includes(q) ||
                    p.code.toLowerCase().includes(q) ||
                    p.client.toLowerCase().includes(q) ||
                    p.location.toLowerCase().includes(q);
                const matchesStatus = status === 'ALL' || p.status === status;
                const score = window.BuildFlowStore.calculateProjectHealth(p);
                const matchesHealth =
                    health === 'ALL' ||
                    (health === 'healthy' && score >= 80) ||
                    (health === 'watch' && score >= 60 && score < 80) ||
                    (health === 'critical' && score < 60);

                return matchesQuery && matchesStatus && matchesHealth;
            });
        }

        function renderSummaryStrip() {
            const projects = window.BuildFlowStore.getProjects();
            const totalBudget = projects.reduce((acc, p) => acc + (Number(p.budget) || 0), 0);
            const totalSpent = projects.reduce((acc, p) => acc + (Number(p.spent) || 0), 0);
            const atRisk = projects.filter((p) => p.status === 'At Risk' || window.BuildFlowStore.calculateProjectHealth(p) < 65).length;
            const avgHealth = projects.length
                ? Math.round(projects.reduce((acc, p) => acc + window.BuildFlowStore.calculateProjectHealth(p), 0) / projects.length)
                : 0;

            document.getElementById('projectSummaryStrip').innerHTML = `
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Portfolio Sites</span>
            <span class="kpi-card__icon"><i data-lucide="building-2"></i></span>
          </div>
          <div class="kpi-card__value">${String(projects.length).padStart(2, '0')}</div>
          <div class="kpi-card__meta">${projects.filter((p) => p.status === 'In Progress').length} actively building</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Total Budget</span>
            <span class="kpi-card__icon"><i data-lucide="landmark"></i></span>
          </div>
          <div class="kpi-card__value" style="font-size:1.35rem;">${window.BuildFlowApp.formatCurrency(totalBudget)}</div>
          <div class="kpi-card__meta">Spent: ${window.BuildFlowApp.formatCurrency(totalSpent)}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Portfolio Health</span>
            <span class="kpi-card__icon ${avgHealth < 75 ? 'kpi-card__icon--amber' : ''}"><i data-lucide="activity"></i></span>
          </div>
          <div class="kpi-card__value">${avgHealth}/100</div>
          <div class="kpi-card__meta">Computed live across stages</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">At-Risk Projects</span>
            <span class="kpi-card__icon ${atRisk > 0 ? 'kpi-card__icon--red' : ''}"><i data-lucide="alert-triangle"></i></span>
          </div>
          <div class="kpi-card__value">${String(atRisk).padStart(2, '0')}</div>
          <div class="kpi-card__meta">${atRisk > 0 ? 'Schedule or approval blockers' : 'All sites within SLA'}</div>
        </article>
      `;
        }

        function renderProjects() {
            renderSummaryStrip();
            const filtered = getFilteredProjects();
            const users = window.BuildFlowStore.getUsers();
            const userMap = new Map(users.map((u) => [u.id, u]));

            if (!filtered.length) {
                listRoot.innerHTML = `
          <div class="panel">
            <div class="empty-state">
              <i data-lucide="search-x"></i>
              <h4>No matching construction projects</h4>
              <p>Try adjusting your search keywords, status filter, or health threshold—or create a new project.</p>
            </div>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            if (currentView === 'grid') {
                listRoot.innerHTML = `
          <div class="projects-grid">
            ${filtered.map((p) => {
                    const pct = getProjectProgress(p);
                    const health = window.BuildFlowStore.calculateProjectHealth(p);
                    const teamMembers = (p.teamIds || []).map((id) => userMap.get(id)).filter(Boolean);
                    const budgetPct = p.budget ? Math.min(100, Math.round((p.spent / p.budget) * 100)) : 0;

                    return `
                <article class="project-card">
                  <div class="project-card__head">
                    <div>
                      <div class="project-card__code">${esc(p.code)} • ${esc(p.id)}</div>
                      <h3 class="project-card__title">
                        <a href="project-details.html?id=${encodeURIComponent(p.id)}">${esc(p.name)}</a>
                      </h3>
                      <div class="project-card__client">
                        <i data-lucide="map-pin" style="width:14px;height:14px;"></i>
                        <span>${esc(p.client)} — ${esc(p.location)}</span>
                      </div>
                    </div>
                    <span class="badge ${getStatusBadgeClass(p.status)}">${esc(p.status)}</span>
                  </div>

                  <div class="project-card__body">
                    <p class="project-card__desc">${esc(p.description)}</p>

                    <div>
                      <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:6px;" class="mono">
                        <span>7-Stage Progress</span>
                        <strong>${pct}%</strong>
                      </div>
                      <div class="progress-bar">
                        <div class="progress-bar__fill ${health < 65 ? 'progress-bar__fill--red' : health < 80 ? 'progress-bar__fill--amber' : ''}" style="width:${pct}%"></div>
                      </div>
                    </div>

                    <div class="project-card__metrics">
                      <div>
                        <div class="mini-metric__label">Health Score</div>
                        <div class="mini-metric__val">
                          <span class="badge ${getHealthBadgeClass(health)}">${health}/100</span>
                        </div>
                      </div>
                      <div>
                        <div class="mini-metric__label">Budget Used</div>
                        <div class="mini-metric__val">${budgetPct}%</div>
                      </div>
                      <div>
                        <div class="mini-metric__label">Deadline</div>
                        <div class="mini-metric__val">${window.BuildFlowApp.formatDate(p.deadline)}</div>
                      </div>
                    </div>
                  </div>

                  <div class="project-card__footer">
                    <div class="avatar-stack" title="${teamMembers.map((m) => m.name).join(', ')}">
                      ${teamMembers.slice(0, 4).map((m) => `<div class="avatar">${esc(m.avatarInitials || 'BF')}</div>`).join('')}
                      ${teamMembers.length > 4 ? `<span class="avatar-stack__more">+${teamMembers.length - 4}</span>` : ''}
                    </div>
                    <div class="card-actions">
                      <a href="project-details.html?id=${encodeURIComponent(p.id)}" class="btn btn-primary btn-sm">
                        <i data-lucide="arrow-up-right"></i> Details
                      </a>
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-prj="${p.id}" title="Edit Project">
                        <i data-lucide="pencil"></i>
                      </button>
                      <button type="button" class="btn btn-ghost btn-sm" data-delete-prj="${p.id}" title="Delete Project" style="color:var(--red-600);">
                        <i data-lucide="trash-2"></i>
                      </button>
                    </div>
                  </div>
                </article>
              `;
                }).join('')}
          </div>
        `;
            } else {
                listRoot.innerHTML = `
          <div class="panel">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Project &amp; Client</th>
                    <th>Status</th>
                    <th>Progress</th>
                    <th>Health</th>
                    <th>Deadline</th>
                    <th>Budget / Spent</th>
                    <th style="text-align:right;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((p) => {
                    const pct = getProjectProgress(p);
                    const health = window.BuildFlowStore.calculateProjectHealth(p);
                    return `
                      <tr>
                        <td class="mono" style="font-weight:600;">${esc(p.code)}</td>
                        <td>
                          <a href="project-details.html?id=${encodeURIComponent(p.id)}" style="font-weight:600;color:var(--forest-900);">${esc(p.name)}</a>
                          <div style="font-size:0.77rem;color:var(--concrete-500);">${esc(p.client)} • ${esc(p.location)}</div>
                        </td>
                        <td><span class="badge ${getStatusBadgeClass(p.status)}">${esc(p.status)}</span></td>
                        <td style="min-width:130px;">
                          <div class="mono" style="font-size:0.76rem;margin-bottom:4px;">${pct}%</div>
                          <div class="progress-bar"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
                        </td>
                        <td><span class="badge ${getHealthBadgeClass(health)}">${health}/100</span></td>
                        <td class="mono" style="font-size:0.8rem;">${window.BuildFlowApp.formatDate(p.deadline)}</td>
                        <td class="mono" style="font-size:0.78rem;">
                          <div>${window.BuildFlowApp.formatCurrency(p.budget)}</div>
                          <div style="color:var(--concrete-500);">Spent: ${window.BuildFlowApp.formatCurrency(p.spent)}</div>
                        </td>
                        <td style="text-align:right;white-space:nowrap;">
                          <a href="project-details.html?id=${encodeURIComponent(p.id)}" class="btn btn-secondary btn-sm">Open</a>
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-prj="${p.id}" aria-label="Edit"><i data-lucide="pencil"></i></button>
                          <button type="button" class="btn btn-ghost btn-sm" data-delete-prj="${p.id}" aria-label="Delete" style="color:var(--red-600);"><i data-lucide="trash-2"></i></button>
                        </td>
                      </tr>
                    `;
                }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
            }

            // Bind Edit & Delete buttons
            listRoot.querySelectorAll('[data-edit-prj]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const prj = window.BuildFlowStore.getProjects().find((p) => p.id === btn.getAttribute('data-edit-prj'));
                    if (prj) openProjectFormModal(prj, renderProjects);
                });
            });

            listRoot.querySelectorAll('[data-delete-prj]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const prj = window.BuildFlowStore.getProjects().find((p) => p.id === btn.getAttribute('data-delete-prj'));
                    if (prj) openDeleteProjectModal(prj, renderProjects);
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        // Bind Toolbar Controls
        searchInput.addEventListener('input', renderProjects);
        statusFilter.addEventListener('change', renderProjects);
        healthFilter.addEventListener('change', renderProjects);

        document.getElementById('createProjectBtn').addEventListener('click', () => {
            openProjectFormModal(null, renderProjects);
        });

        document.getElementById('exportProjectsCsvBtn').addEventListener('click', () => {
            const rows = getFilteredProjects().map((p) => [
                p.id,
                p.code,
                p.name,
                p.client,
                p.location,
                p.status,
                `${getProjectProgress(p)}%`,
                window.BuildFlowStore.calculateProjectHealth(p),
                p.budget,
                p.spent,
                p.deadline
            ]);
            window.BuildFlowApp.exportCSV(
                `buildflow-projects-${new Date().toISOString().split('T')[0]}.csv`,
                ['ID', 'Code', 'Name', 'Client', 'Location', 'Status', 'Progress', 'Health Score', 'Budget (INR)', 'Spent (INR)', 'Deadline'],
                rows
            );
            window.BuildFlowStore.appendAuditLog({
                user: user.name,
                role: user.role,
                action: 'Export Project Status Report (CSV)',
                resource: `${rows.length} Projects`,
                permissionChecked: 'view',
                decision: 'ALLOW',
                explanation: 'Downloaded project portfolio status report in CSV format.'
            });
            window.BuildFlowAuth.showToast('CSV Exported', `Exported ${rows.length} project records.`, 'forest');
        });

        document.querySelectorAll('[data-view-mode]').forEach((btn) => {
            btn.addEventListener('click', () => {
                currentView = btn.getAttribute('data-view-mode');
                document.querySelectorAll('[data-view-mode]').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                renderProjects();
            });
        });

        renderProjects();
    }

    /* ------------------------------------------------------------------------
       PROJECT DETAILS PAGE (project-details.html)
       ------------------------------------------------------------------------ */
    function initProjectDetailsPage() {
        const detailsRoot = document.getElementById('projectDetailsRoot');
        if (!detailsRoot) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'stages',
            pageTitle: 'Project Details & Site Command',
            breadcrumb: 'Operations / Project Details'
        });
        if (!user) return;

        const params = new URLSearchParams(window.location.search);
        let currentProjectId = params.get('id');

        function getActiveProject() {
            const projects = window.BuildFlowStore.getProjects();
            if (!projects.length) return null;
            const found = projects.find((p) => p.id === currentProjectId);
            if (found) return found;
            currentProjectId = projects[0].id;
            return projects[0];
        }

        function openHandoverModal(project) {
            const permCheck = window.BuildFlowPermissions.authorizeAction({
                permission: 'edit',
                actionName: 'Initiate Digital Site Handover',
                resource: `${project.code} — ${project.name}`,
                showExplainerOnDeny: true
            });
            if (!permCheck.allowed) return;

            const supervisors = window.BuildFlowStore.getUsers().filter((u) =>
                ['Site Supervisor', 'Project Manager', 'Engineer'].includes(u.role)
            );

            window.BuildFlowApp.openModal({
                title: `Digital Site Handover — ${project.code}`,
                bodyHtml: `
          <form id="handoverForm">
            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label">Current Supervisor</label>
                <input type="text" class="form-control" value="${esc(user.name)} (${esc(user.role)})" disabled />
              </div>
              <div class="form-group">
                <label class="form-label" for="handoverTo">Receiving Supervisor *</label>
                <select id="handoverTo" class="form-control">
                  ${supervisors.map((s) => `<option value="${esc(s.name)} (${esc(s.role)})">${esc(s.name)} — ${esc(s.role)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="handoverTasks">Pending Critical Tasks *</label>
              <textarea id="handoverTasks" class="form-textarea" placeholder="List active permits, concrete curing windows, or inspections requiring immediate attention..." required></textarea>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="handoverNotes">Safety &amp; Site Condition Notes</label>
              <textarea id="handoverNotes" class="form-textarea" placeholder="Document lockout/tagout status, crane checks, or weather advisories..."></textarea>
            </div>
          </form>
        `,
                footerHtml: `
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-primary btn-sm" id="submitHandoverBtn">
            <i data-lucide="send"></i> Log Handover Transfer
          </button>
        `
            });

            document.getElementById('submitHandoverBtn').addEventListener('click', () => {
                const toSupervisor = document.getElementById('handoverTo').value;
                const pendingTasks = document.getElementById('handoverTasks').value.trim();
                const notes = document.getElementById('handoverNotes').value.trim();
                if (!pendingTasks) {
                    window.BuildFlowAuth.showToast('Validation Required', 'Describe pending tasks before handing over site control.', 'amber');
                    return;
                }

                const handovers = window.BuildFlowStore.getHandovers();
                handovers.unshift({
                    id: `HND-${Date.now().toString().slice(-4)}`,
                    projectId: project.id,
                    projectName: project.name,
                    fromSupervisor: user.name,
                    toSupervisor,
                    pendingTasks,
                    notes: notes || 'Standard site safety perimeter verified.',
                    createdAt: new Date().toISOString(),
                    acknowledged: false
                });
                window.BuildFlowStore.saveHandovers(handovers);

                const notifs = window.BuildFlowStore.getNotifications();
                notifs.unshift({
                    id: `NTF-${Date.now().toString().slice(-4)}`,
                    type: 'handover',
                    severity: 'forest',
                    title: `Site Handover Logged (${project.code})`,
                    message: `${user.name} transferred shift responsibility to ${toSupervisor}.`,
                    targetRoles: ['Owner', 'Project Manager', 'Site Supervisor'],
                    timestamp: new Date().toISOString(),
                    read: false
                });
                window.BuildFlowStore.saveNotifications(notifs);

                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast('Handover Recorded', 'Digital Site Handover logged and awaiting acknowledgement.', 'success');
                renderDetails();
            });
        }

        function renderDetails() {
            const projects = window.BuildFlowStore.getProjects();
            const project = getActiveProject();

            if (!project) {
                detailsRoot.innerHTML = `
          <div class="panel">
            <div class="empty-state">
              <i data-lucide="building-2"></i>
              <h4>No Projects Available</h4>
              <p>Create a construction project first to inspect details and stage gates.</p>
              <a href="projects.html" class="btn btn-primary btn-sm">Go to Projects</a>
            </div>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            const users = window.BuildFlowStore.getUsers();
            const userMap = new Map(users.map((u) => [u.id, u]));
            const manager = userMap.get(project.managerId);
            const team = (project.teamIds || []).map((id) => userMap.get(id)).filter(Boolean);
            const stages = project.stages || [];
            const pct = getProjectProgress(project);
            const health = window.BuildFlowStore.calculateProjectHealth(project);
            const today = new Date().toISOString().split('T')[0];

            const overdueCount = stages.filter((s) => s.status !== 'Completed' && s.dueDate && s.dueDate < today).length;
            const pendingApprovalsCount = stages.filter((s) => s.approvalStatus === 'Pending Approval').length;
            const rejectedCount = stages.filter((s) => s.approvalStatus === 'Rejected').length;
            const budgetPct = project.budget ? Math.min(100, Math.round((project.spent / project.budget) * 100)) : 0;

            const linkedPlans = window.BuildFlowStore.getPlans().filter((pl) => pl.projectId === project.id);
            const handovers = window.BuildFlowStore.getHandovers().filter((h) => h.projectId === project.id);

            detailsRoot.innerHTML = `
        <div class="details-topbar">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <a href="projects.html" class="btn btn-secondary btn-sm">
              <i data-lucide="arrow-left"></i> All Projects
            </a>
            <select id="projectSwitcherSelect" class="select-sm" aria-label="Select project">
              ${projects.map((p) => `
                <option value="${p.id}" ${p.id === project.id ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>
              `).join('')}
            </select>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="detailsHandoverBtn">
              <i data-lucide="repeat"></i> Digital Site Handover
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="detailsEditBtn">
              <i data-lucide="pencil"></i> Edit Project
            </button>
            <button type="button" class="btn btn-danger btn-sm" id="detailsDeleteBtn">
              <i data-lucide="trash-2"></i> Delete
            </button>
          </div>
        </div>

        <!-- Hero & Health Formula -->
        <section class="details-hero">
          <div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-neutral mono">${esc(project.code)}</span>
              <span class="badge ${getStatusBadgeClass(project.status)}">${esc(project.status)}</span>
            </div>
            <h2 style="font-size:1.75rem;margin-bottom:8px;">${esc(project.name)}</h2>
            <p style="color:var(--concrete-700);font-size:0.93rem;">${esc(project.description)}</p>

            <div style="margin-top:18px;">
              <div style="display:flex;justify-content:space-between;font-size:0.8rem;margin-bottom:6px;" class="mono">
                <span>Overall 7-Stage Completion</span>
                <strong>${pct}%</strong>
              </div>
              <div class="progress-bar">
                <div class="progress-bar__fill" style="width:${pct}%"></div>
              </div>
            </div>

            <div class="details-hero__meta">
              <span class="details-hero__meta-item"><i data-lucide="briefcase"></i> ${esc(project.client)}</span>
              <span class="details-hero__meta-item"><i data-lucide="map-pin"></i> ${esc(project.location)}</span>
              <span class="details-hero__meta-item"><i data-lucide="calendar"></i> Due ${window.BuildFlowApp.formatDate(project.deadline)}</span>
              <span class="details-hero__meta-item"><i data-lucide="user-check"></i> PM: ${manager ? esc(manager.name) : 'Unassigned'}</span>
            </div>
          </div>

          <div class="health-score-box">
            <div class="health-score-box__top">
              <span class="mono" style="font-size:0.72rem;text-transform:uppercase;color:var(--concrete-500);">Project Health Score</span>
              <span class="badge ${getHealthBadgeClass(health)}">${health >= 80 ? 'Healthy' : health >= 60 ? 'Monitor' : 'Critical'}</span>
            </div>
            <div class="health-score-box__num" style="color:${health >= 80 ? 'var(--forest-900)' : health >= 60 ? 'var(--amber-700)' : 'var(--red-600)'};">
              ${health}<span style="font-size:1rem;color:var(--concrete-500);">/100</span>
            </div>
            <div class="health-factors">
              <div class="health-factor-row"><span>Stage Progress Weight</span><strong>${pct}%</strong></div>
              <div class="health-factor-row"><span>Overdue Stages (-14 ea)</span><strong style="color:${overdueCount ? 'var(--red-600)' : 'inherit'};">${overdueCount}</strong></div>
              <div class="health-factor-row"><span>Rejected Stages (-16 ea)</span><strong style="color:${rejectedCount ? 'var(--red-600)' : 'inherit'};">${rejectedCount}</strong></div>
              <div class="health-factor-row"><span>Pending Approvals (-5 ea)</span><strong>${pendingApprovalsCount}</strong></div>
            </div>
          </div>
        </section>

        <!-- Two-Column Workspace: 7 Stages + Sidebar Panels -->
        <section class="dashboard-grid">
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">7-Stage Construction Pipeline</h3>
                <p class="panel__subtitle">Foundation through Final Inspection with approval status &amp; evidence count</p>
              </div>
              <a href="approvals.html" class="btn btn-secondary btn-sm">Approval Center</a>
            </div>
            <div class="panel__body">
              <div class="stage-list">
                ${stages.map((s, idx) => {
                const isOverdue = s.status !== 'Completed' && s.dueDate && s.dueDate < today;
                const sup = userMap.get(s.supervisorId);
                const cardCls = isOverdue ? 'stage-card--overdue' : s.status === 'Completed' ? 'stage-card--completed' : s.status === 'In Progress' ? 'stage-card--progress' : '';
                const apprBadge = s.approvalStatus === 'Approved' ? 'badge-success' : s.approvalStatus === 'Rejected' ? 'badge-red' : s.approvalStatus === 'Pending Approval' ? 'badge-amber' : 'badge-neutral';
                const doneChecks = (s.checklist || []).filter((c) => c.done).length;
                const totalChecks = (s.checklist || []).length;

                return `
                    <div class="stage-card ${cardCls}">
                      <div class="stage-card__top">
                        <div>
                          <span class="mono" style="font-size:0.7rem;color:var(--concrete-500);">STAGE 0${idx + 1}</span>
                          <strong style="font-size:0.98rem;margin-left:8px;">${esc(s.name)}</strong>
                        </div>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          ${isOverdue ? '<span class="badge badge-red">Overdue</span>' : ''}
                          <span class="badge ${apprBadge}">${esc(s.approvalStatus)}</span>
                          <span class="badge badge-neutral">${s.progress}%</span>
                        </div>
                      </div>
                      <div class="progress-bar">
                        <div class="progress-bar__fill ${isOverdue ? 'progress-bar__fill--red' : s.status === 'In Progress' ? 'progress-bar__fill--amber' : ''}" style="width:${s.progress}%"></div>
                      </div>
                      <div class="stage-card__meta">
                        <span>Supervisor: ${sup ? esc(sup.name) : 'Unassigned'}</span>
                        <span>Due: ${window.BuildFlowApp.formatDate(s.dueDate)}</span>
                        <span>Checklist: ${doneChecks}/${totalChecks}</span>
                        <span>Evidence Vault: ${(s.evidence || []).length} file(s)</span>
                      </div>
                      ${s.rejectionReason ? `
                        <div class="notice-box notice-box--red" style="padding:10px 12px;font-size:0.8rem;">
                          <i data-lucide="x-circle"></i>
                          <div><strong>Rejection Reason:</strong> ${esc(s.rejectionReason)}</div>
                        </div>
                      ` : ''}
                    </div>
                  `;
            }).join('')}
              </div>
            </div>
          </article>

          <div style="display:flex;flex-direction:column;gap:20px;">
            <!-- Budget Tracking -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Financial Burn Rate</h3>
                  <p class="panel__subtitle">Allocated capital vs. recorded site expenditure</p>
                </div>
                <span class="badge ${budgetPct > 90 ? 'badge-red' : 'badge-forest'}">${budgetPct}% Used</span>
              </div>
              <div class="panel__body">
                <div style="display:flex;justify-content:space-between;margin-bottom:10px;" class="mono">
                  <div>
                    <div style="font-size:0.7rem;color:var(--concrete-500);">SPENT</div>
                    <strong style="font-size:1.05rem;">${window.BuildFlowApp.formatCurrency(project.spent)}</strong>
                  </div>
                  <div style="text-align:right;">
                    <div style="font-size:0.7rem;color:var(--concrete-500);">ALLOCATED</div>
                    <strong style="font-size:1.05rem;">${window.BuildFlowApp.formatCurrency(project.budget)}</strong>
                  </div>
                </div>
                <div class="progress-bar">
                  <div class="progress-bar__fill ${budgetPct > 90 ? 'progress-bar__fill--red' : budgetPct > 75 ? 'progress-bar__fill--amber' : ''}" style="width:${budgetPct}%"></div>
                </div>
              </div>
            </article>

            <!-- Assigned Team -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Assigned Site Team (${team.length})</h3>
                  <p class="panel__subtitle">Authorized personnel linked to this project</p>
                </div>
                <button type="button" class="btn btn-ghost btn-sm" id="quickManageTeamBtn">Edit</button>
              </div>
              <div class="panel__body">
                ${team.map((m) => `
                  <div class="team-row">
                    <div class="team-row__info">
                      <div class="avatar">${esc(m.avatarInitials || 'BF')}</div>
                      <div>
                        <div style="font-weight:600;font-size:0.86rem;">${esc(m.name)}</div>
                        <div style="font-size:0.75rem;color:var(--concrete-500);">${esc(m.department)}</div>
                      </div>
                    </div>
                    <span class="badge badge-neutral">${esc(m.role)}</span>
                  </div>
                `).join('')}
              </div>
            </article>

            <!-- Linked Blueprints -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Linked Construction Plans (${linkedPlans.length})</h3>
                </div>
                <a href="plans.html" class="btn btn-ghost btn-sm">Open Plans</a>
              </div>
              <div class="panel__body">
                ${linkedPlans.length ? linkedPlans.map((pl) => `
                  <div class="feed-row">
                    <span class="badge ${pl.status === 'Approved' ? 'badge-success' : 'badge-amber'}">${esc(pl.currentVersion)}</span>
                    <div class="feed-row__content">
                      <div class="feed-row__title">${esc(pl.title)}</div>
                      <div class="feed-row__sub mono">${esc(pl.code)} • ${esc(pl.discipline)} • ${esc(pl.status)}</div>
                    </div>
                  </div>
                `).join('') : '<p style="font-size:0.85rem;color:var(--concrete-500);">No blueprint packages linked yet.</p>'}
              </div>
            </article>

            <!-- Digital Site Handover Ledger -->
            <article class="panel" id="handover">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Digital Site Handover Log</h3>
                  <p class="panel__subtitle">Supervisor responsibility transfers &amp; acknowledgements</p>
                </div>
              </div>
              <div class="panel__body">
                <div class="stack-list">
                  ${handovers.length ? handovers.map((h) => `
                    <div class="handover-item">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                        <strong style="font-size:0.86rem;">${esc(h.fromSupervisor)} → ${esc(h.toSupervisor)}</strong>
                        <span class="badge ${h.acknowledged ? 'badge-success' : 'badge-amber'}">${h.acknowledged ? 'Acknowledged' : 'Pending Ack'}</span>
                      </div>
                      <div style="font-size:0.82rem;color:var(--concrete-700);"><strong>Pending Tasks:</strong> ${esc(h.pendingTasks)}</div>
                      <div style="font-size:0.78rem;color:var(--concrete-500);"><strong>Notes:</strong> ${esc(h.notes)}</div>
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
                        <span class="mono" style="font-size:0.7rem;color:var(--concrete-500);">${window.BuildFlowApp.formatDateTime(h.createdAt)}</span>
                        ${!h.acknowledged ? `<button type="button" class="btn btn-primary btn-sm" data-ack-handover="${h.id}">Acknowledge Handover</button>` : ''}
                      </div>
                    </div>
                  `).join('') : '<p style="font-size:0.85rem;color:var(--concrete-500);">No shift handovers recorded for this site yet.</p>'}
                </div>
              </div>
            </article>
          </div>
        </section>
      `;

            // Bind Details Actions
            document.getElementById('projectSwitcherSelect').addEventListener('change', (e) => {
                currentProjectId = e.target.value;
                window.history.replaceState({}, '', `project-details.html?id=${encodeURIComponent(currentProjectId)}`);
                renderDetails();
            });

            document.getElementById('detailsEditBtn').addEventListener('click', () => openProjectFormModal(project, renderDetails));
            document.getElementById('quickManageTeamBtn').addEventListener('click', () => openProjectFormModal(project, renderDetails));
            document.getElementById('detailsHandoverBtn').addEventListener('click', () => openHandoverModal(project));
            document.getElementById('detailsDeleteBtn').addEventListener('click', () => {
                openDeleteProjectModal(project, () => {
                    window.location.href = 'projects.html';
                });
            });

            detailsRoot.querySelectorAll('[data-ack-handover]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-ack-handover');
                    const permCheck = window.BuildFlowPermissions.authorizeAction({
                        permission: 'edit',
                        actionName: `Acknowledge Site Handover (${id})`,
                        resource: project.code,
                        showExplainerOnDeny: true
                    });
                    if (!permCheck.allowed) return;

                    const all = window.BuildFlowStore.getHandovers();
                    const target = all.find((h) => h.id === id);
                    if (target) {
                        target.acknowledged = true;
                        window.BuildFlowStore.saveHandovers(all);
                        window.BuildFlowAuth.showToast('Handover Acknowledged', `Site responsibility confirmed by ${user.name}.`, 'success');
                        renderDetails();
                    }
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        renderDetails();
    }

    document.addEventListener('DOMContentLoaded', () => {
        initProjectsOverviewPage();
        initProjectDetailsPage();
    });
})();