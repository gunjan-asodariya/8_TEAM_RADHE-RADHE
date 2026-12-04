/* ==========================================================================
   BUILDFLOW — CONSTRUCTION PLANS & REVISION HISTORY CONTROLLER
   Manages blueprint creation, editing, revision submission, multi-level
   approval/rejection synchronization, version comparison, and CSV export.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);
    const DISCIPLINES = ['Structural', 'Architectural', 'MEP', 'Civil', 'Fire & Safety'];

    function getStatusBadge(status) {
        if (status === 'Approved') return 'badge-success';
        if (status === 'Rejected') return 'badge-red';
        if (status === 'Pending Approval') return 'badge-amber';
        return 'badge-neutral';
    }

    function incrementVersionTag(currentVersion) {
        const match = String(currentVersion || 'v1.0').match(/^v?(\d+)\.(\d+)$/i);
        if (!match) return 'v1.1';
        return `v${match[1]}.${Number(match[2]) + 1}`;
    }

    function findLinkedApproval(planId) {
        const approvals = window.BuildFlowStore.getApprovals();
        return approvals.find((a) => a.type === 'Plan Revision' && a.resourceId === planId && a.status === 'In Review')
            || approvals.find((a) => a.type === 'Plan Revision' && a.resourceId === planId)
            || null;
    }

    function buildApprovalChainForPlan(plan, submitter) {
        const users = window.BuildFlowStore.getUsers();
        const engineer = users.find((u) => u.role === 'Engineer')?.name || 'Rohan Kulkarni';
        const pm = users.find((u) => u.role === 'Project Manager')?.name || 'Ananya Sharma';
        const owner = users.find((u) => u.role === 'Owner')?.name || 'Vikram Deshmukh';

        const submittedByEngineer = submitter.role === 'Engineer';
        const chain = [
            {
                step: 1,
                role: 'Engineer',
                approver: submittedByEngineer ? submitter.name : engineer,
                status: submittedByEngineer ? 'Approved' : 'Pending',
                timestamp: submittedByEngineer ? new Date().toISOString() : null,
                comment: submittedByEngineer ? 'Submitted by authoring Engineer.' : ''
            },
            {
                step: 2,
                role: 'Project Manager',
                approver: pm,
                status: submittedByEngineer ? 'Pending' : 'Waiting',
                timestamp: null,
                comment: ''
            }
        ];

        if (plan.critical) {
            chain.push({
                step: 3,
                role: 'Owner',
                approver: owner,
                status: 'Waiting',
                timestamp: null,
                comment: ''
            });
        }

        return chain;
    }

    function pushPlanNotification({ severity, title, message, targetRoles }) {
        const notifs = window.BuildFlowStore.getNotifications();
        notifs.unshift({
            id: `NTF-${Date.now().toString().slice(-4)}`,
            type: 'approval',
            severity,
            title,
            message,
            targetRoles,
            timestamp: new Date().toISOString(),
            read: false
        });
        window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));
    }

    /* ------------------------------------------------------------------------
       CREATE / EDIT CONSTRUCTION PLAN MODAL
       ------------------------------------------------------------------------ */
    function openPlanFormModal(existingPlan, onSaved) {
        const isEdit = Boolean(existingPlan);
        const permCheck = window.BuildFlowPermissions.authorizeAction({
            permission: isEdit ? 'edit' : 'create',
            actionName: isEdit ? `Edit Construction Plan (${existingPlan.code})` : 'Create Construction Plan',
            resource: isEdit ? `${existingPlan.id} — ${existingPlan.title}` : 'Blueprint Registry',
            showExplainerOnDeny: true
        });
        if (!permCheck.allowed) return;

        const projects = window.BuildFlowStore.getProjects();
        if (!projects.length) {
            window.BuildFlowAuth.showToast('No Projects Found', 'Create a construction project before adding plans.', 'amber');
            return;
        }

        const bodyHtml = `
      <form id="planCrudForm" novalidate>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="planProject">Linked Project *</label>
            <select id="planProject" class="form-control">
              ${projects.map((p) => `
                <option value="${p.id}" ${isEdit && existingPlan.projectId === p.id ? 'selected' : ''}>
                  ${esc(p.code)} — ${esc(p.name)}
                </option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="planCode">Blueprint Drawing Code *</label>
            <input type="text" id="planCode" class="form-control mono" required
              placeholder="e.g., STR-MCT-019"
              value="${isEdit ? esc(existingPlan.code) : `STR-BF-${String(Date.now()).slice(-3)}`}" />
            <span class="form-error" id="planCodeErr"></span>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="planTitle">Plan Title *</label>
          <input type="text" id="planTitle" class="form-control" required
            placeholder="e.g., Basement Retaining Wall Waterproofing Details"
            value="${isEdit ? esc(existingPlan.title) : ''}" />
          <span class="form-error" id="planTitleErr"></span>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="planDiscipline">Engineering Discipline</label>
            <select id="planDiscipline" class="form-control">
              ${DISCIPLINES.map((d) => `
                <option value="${d}" ${isEdit && existingPlan.discipline === d ? 'selected' : ''}>${d}</option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Approval Governance Tier</label>
            <label class="checkbox-label" style="height:44px;padding:0 12px;border:1px solid var(--concrete-300);border-radius:var(--radius-sm);background:var(--surface-canvas);">
              <input type="checkbox" id="planCritical" ${isEdit ? (existingPlan.critical ? 'checked' : '') : 'checked'} />
              <span>Critical Plan (3-Tier Approval Chain)</span>
            </label>
          </div>
        </div>

        ${!isEdit ? `
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="planInitialSummary">Initial Revision (v1.0) Engineering Summary *</label>
            <textarea id="planInitialSummary" class="form-textarea" placeholder="Describe baseline dimensions, load tolerances, and compliance codes..."></textarea>
            <span class="form-error" id="planSummaryErr"></span>
          </div>
        ` : `
          <div class="notice-box notice-box--forest" style="margin-top:8px;">
            <i data-lucide="info"></i>
            <div>Editing plan metadata preserves existing revision records. Use <strong>Submit Revision</strong> to issue a new drawing version.</div>
          </div>
        `}
      </form>
    `;

        window.BuildFlowApp.openModal({
            title: isEdit ? `Edit Plan Metadata — ${existingPlan.code}` : 'Register New Construction Plan',
            size: 'lg',
            bodyHtml,
            footerHtml: `
        <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-primary btn-sm" id="savePlanSubmitBtn">
          <i data-lucide="save"></i>
          ${isEdit ? 'Save Metadata' : 'Create Plan & Submit v1.0'}
        </button>
      `
        });

        document.getElementById('savePlanSubmitBtn').addEventListener('click', () => {
            const projectId = document.getElementById('planProject').value;
            const code = document.getElementById('planCode').value.trim().toUpperCase();
            const title = document.getElementById('planTitle').value.trim();
            const discipline = document.getElementById('planDiscipline').value;
            const critical = document.getElementById('planCritical').checked;
            const summaryEl = document.getElementById('planInitialSummary');
            const initialSummary = summaryEl ? summaryEl.value.trim() : '';

            let valid = true;
            const check = (cond, errId, msg) => {
                const el = document.getElementById(errId);
                if (!el) return;
                if (!cond) {
                    el.textContent = msg;
                    el.classList.add('visible');
                    valid = false;
                } else {
                    el.classList.remove('visible');
                }
            };

            check(Boolean(code), 'planCodeErr', 'Drawing code is required.');
            check(title.length >= 4, 'planTitleErr', 'Enter a descriptive plan title (min 4 characters).');
            if (!isEdit) check(initialSummary.length >= 8, 'planSummaryErr', 'Provide a technical summary for v1.0.');
            if (!valid) return;

            const user = window.BuildFlowAuth.getCurrentUser();
            const plans = window.BuildFlowStore.getPlans();
            const project = projects.find((p) => p.id === projectId);

            if (isEdit) {
                const idx = plans.findIndex((pl) => pl.id === existingPlan.id);
                if (idx !== -1) {
                    plans[idx] = {
                        ...plans[idx],
                        projectId,
                        code,
                        title,
                        discipline,
                        critical,
                        updatedBy: user.name,
                        updatedAt: new Date().toISOString()
                    };
                }
            } else {
                const newPlanId = `PLN-${200 + plans.length + Math.floor(Math.random() * 70 + 10)}`;
                const newPlan = {
                    id: newPlanId,
                    projectId,
                    code,
                    title,
                    discipline,
                    currentVersion: 'v1.0',
                    status: 'Pending Approval',
                    critical,
                    updatedBy: user.name,
                    updatedAt: new Date().toISOString(),
                    revisions: [
                        {
                            version: 'v1.0',
                            date: new Date().toISOString().split('T')[0],
                            author: user.name,
                            authorRole: user.role,
                            status: 'Pending Approval',
                            summary: initialSummary,
                            rejectionReason: ''
                        }
                    ]
                };
                plans.unshift(newPlan);

                // Automatically open a synchronized Multi-Level Approval Chain
                const approvals = window.BuildFlowStore.getApprovals();
                approvals.unshift({
                    id: `APR-${Date.now().toString().slice(-4)}`,
                    type: 'Plan Revision',
                    resourceId: newPlanId,
                    projectId,
                    title: `${project ? project.name : projectId} — Plan ${code} v1.0 (${title})`,
                    submittedBy: user.name,
                    submittedAt: new Date().toISOString(),
                    status: 'In Review',
                    priority: critical ? 'High' : 'Medium',
                    chain: buildApprovalChainForPlan(newPlan, user)
                });
                window.BuildFlowStore.saveApprovals(approvals);

                pushPlanNotification({
                    severity: 'amber',
                    title: `New Blueprint Submitted (${code} v1.0)`,
                    message: `${user.name} registered "${title}" requiring ${critical ? '3-tier' : '2-tier'} approval.`,
                    targetRoles: ['Owner', 'Project Manager', 'Engineer']
                });
            }

            window.BuildFlowStore.savePlans(plans);
            window.BuildFlowApp.closeModal();
            window.BuildFlowAuth.showToast(
                isEdit ? 'Plan Updated' : 'Plan Created & Queued',
                isEdit ? `${code} metadata saved.` : `${code} v1.0 created and routed to Approval Center.`,
                'success'
            );
            if (typeof onSaved === 'function') onSaved();
        });
    }

    /* ------------------------------------------------------------------------
       SUBMIT NEW PLAN REVISION MODAL
       ------------------------------------------------------------------------ */
    function openSubmitRevisionModal(plan, onSaved) {
        const permCheck = window.BuildFlowPermissions.authorizeAction({
            permission: 'create',
            actionName: `Submit Plan Revision (${plan.code})`,
            resource: `${plan.id} (Current ${plan.currentVersion})`,
            showExplainerOnDeny: true
        });
        if (!permCheck.allowed) return;

        const suggestedVersion = incrementVersionTag(plan.currentVersion);

        window.BuildFlowApp.openModal({
            title: `Submit Revision — ${plan.code} (${plan.title})`,
            bodyHtml: `
        <form id="submitRevForm" novalidate>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Current Version</label>
              <input type="text" class="form-control mono" value="${esc(plan.currentVersion)}" disabled />
            </div>
            <div class="form-group">
              <label class="form-label" for="revVersion">New Version Tag *</label>
              <input type="text" id="revVersion" class="form-control mono" value="${esc(suggestedVersion)}" required />
              <span class="form-error" id="revVersionErr"></span>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="revSummary">Engineering Modification Summary *</label>
            <textarea id="revSummary" class="form-textarea" placeholder="Detail structural load updates, shaft rerouting, rebar specs, or code revisions..." required></textarea>
            <span class="form-error" id="revSummaryErr"></span>
          </div>

          <div class="notice-box notice-box--amber">
            <i data-lucide="git-pull-request"></i>
            <div>
              Submitting <strong>${esc(suggestedVersion)}</strong> triggers a <strong>${plan.critical ? '3-Level (Engineer → PM → Owner)' : '2-Level (Engineer → PM)'}</strong> approval workflow and marks this plan as <em>Pending Approval</em>.
            </div>
          </div>
        </form>
      `,
            footerHtml: `
        <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-primary btn-sm" id="confirmSubmitRevBtn">
          <i data-lucide="upload"></i> Submit Revision for Approval
        </button>
      `
        });

        document.getElementById('confirmSubmitRevBtn').addEventListener('click', () => {
            const version = document.getElementById('revVersion').value.trim();
            const summary = document.getElementById('revSummary').value.trim();
            const vErr = document.getElementById('revVersionErr');
            const sErr = document.getElementById('revSummaryErr');
            let valid = true;

            if (!version) {
                vErr.textContent = 'Version tag is required.';
                vErr.classList.add('visible');
                valid = false;
            } else if ((plan.revisions || []).some((r) => r.version.toLowerCase() === version.toLowerCase())) {
                vErr.textContent = 'This version tag already exists in revision history.';
                vErr.classList.add('visible');
                valid = false;
            } else {
                vErr.classList.remove('visible');
            }

            if (summary.length < 10) {
                sErr.textContent = 'Provide a clear engineering summary (minimum 10 characters).';
                sErr.classList.add('visible');
                valid = false;
            } else {
                sErr.classList.remove('visible');
            }
            if (!valid) return;

            const user = window.BuildFlowAuth.getCurrentUser();
            const plans = window.BuildFlowStore.getPlans();
            const target = plans.find((p) => p.id === plan.id);
            if (!target) return;

            target.currentVersion = version;
            target.status = 'Pending Approval';
            target.updatedBy = user.name;
            target.updatedAt = new Date().toISOString();
            target.revisions = target.revisions || [];
            target.revisions.push({
                version,
                date: new Date().toISOString().split('T')[0],
                author: user.name,
                authorRole: user.role,
                status: 'Pending Approval',
                summary,
                rejectionReason: ''
            });
            window.BuildFlowStore.savePlans(plans);

            // Supersede any old In Review approval for this plan and create fresh multi-level chain
            const approvals = window.BuildFlowStore.getApprovals().map((a) => {
                if (a.type === 'Plan Revision' && a.resourceId === plan.id && a.status === 'In Review') {
                    return { ...a, status: 'Superseded' };
                }
                return a;
            });
            const project = window.BuildFlowStore.getProjects().find((p) => p.id === plan.projectId);
            approvals.unshift({
                id: `APR-${Date.now().toString().slice(-4)}`,
                type: 'Plan Revision',
                resourceId: plan.id,
                projectId: plan.projectId,
                title: `${project ? project.name : plan.projectId} — Plan ${version} ${plan.title}`,
                submittedBy: user.name,
                submittedAt: new Date().toISOString(),
                status: 'In Review',
                priority: plan.critical ? 'Critical' : 'High',
                chain: buildApprovalChainForPlan(target, user)
            });
            window.BuildFlowStore.saveApprovals(approvals);

            pushPlanNotification({
                severity: 'amber',
                title: `Plan Revision ${version} Awaiting Review`,
                message: `${user.name} submitted ${plan.code} ${version}: "${summary.slice(0, 75)}"`,
                targetRoles: ['Owner', 'Project Manager', 'Engineer']
            });

            window.BuildFlowApp.closeModal();
            window.BuildFlowAuth.showToast('Revision Submitted', `${plan.code} ${version} added to revision history and Approval Center.`, 'success');
            if (typeof onSaved === 'function') onSaved();
        });
    }

    /* ------------------------------------------------------------------------
       APPROVE / REJECT PLAN MODIFICATION (SYNCED WITH MULTI-LEVEL CHAIN)
       ------------------------------------------------------------------------ */
    function openPlanDecisionModal(plan, decisionType, onDone) {
        const isApprove = decisionType === 'approve';
        const permCheck = window.BuildFlowPermissions.authorizeAction({
            permission: isApprove ? 'approve' : 'reject',
            actionName: `${isApprove ? 'Approve' : 'Reject'} Plan Modification (${plan.code} ${plan.currentVersion})`,
            resource: `${plan.id} — ${plan.title}`,
            showExplainerOnDeny: true
        });
        if (!permCheck.allowed) return;

        const user = window.BuildFlowAuth.getCurrentUser();
        const linkedApproval = findLinkedApproval(plan.id);
        const pendingStep = linkedApproval ? (linkedApproval.chain || []).find((s) => s.status === 'Pending') : null;

        window.BuildFlowApp.openModal({
            title: `${isApprove ? 'Approve' : 'Reject'} Blueprint — ${plan.code} (${plan.currentVersion})`,
            bodyHtml: `
        ${pendingStep ? `
          <div class="notice-box ${isApprove ? 'notice-box--forest' : 'notice-box--red'}" style="margin-bottom:16px;">
            <i data-lucide="${isApprove ? 'git-pull-request' : 'x-octagon'}"></i>
            <div>
              <strong>Active Approval Stage (Step ${pendingStep.step}):</strong> Assigned to <strong>${esc(pendingStep.role)}</strong> (${esc(pendingStep.approver)}).
              ${user.role !== pendingStep.role && user.role === 'Owner'
                        ? '<br/><em>As Owner, your decision advances or finalizes the active stage with audit attribution.</em>'
                        : ''}
            </div>
          </div>
        ` : ''}

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="planDecisionComment">
            ${isApprove ? 'Engineering / Governance Sign-Off Note (Optional)' : 'Mandatory Rejection Reason *'}
          </label>
          <textarea id="planDecisionComment" class="form-textarea"
            placeholder="${isApprove ? 'e.g., Verified load transfer calculations and IS code compliance...' : 'Specify exact drawing discrepancy, code violation, or required rework...'}"></textarea>
          <span class="form-error" id="planDecisionErr"></span>
        </div>
      `,
            footerHtml: `
        <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
        <button type="button" class="btn ${isApprove ? 'btn-primary' : 'btn-danger'} btn-sm" id="confirmPlanDecisionBtn">
          <i data-lucide="${isApprove ? 'check-circle-2' : 'x-circle'}"></i>
          ${isApprove ? 'Record Approval' : 'Reject Modification'}
        </button>
      `
        });

        document.getElementById('confirmPlanDecisionBtn').addEventListener('click', () => {
            const comment = document.getElementById('planDecisionComment').value.trim();
            const errEl = document.getElementById('planDecisionErr');
            if (!isApprove && comment.length < 8) {
                errEl.textContent = 'A detailed rejection reason (minimum 8 characters) is mandatory.';
                errEl.classList.add('visible');
                return;
            }

            const plans = window.BuildFlowStore.getPlans();
            const targetPlan = plans.find((p) => p.id === plan.id);
            const approvals = window.BuildFlowStore.getApprovals();
            const targetApr = approvals.find((a) => a.type === 'Plan Revision' && a.resourceId === plan.id && a.status === 'In Review');
            const latestRev = targetPlan && targetPlan.revisions.length
                ? targetPlan.revisions[targetPlan.revisions.length - 1]
                : null;

            let finalMessage = '';

            if (isApprove) {
                let allStepsComplete = true;
                if (targetApr && Array.isArray(targetApr.chain)) {
                    const pendingIdx = targetApr.chain.findIndex((s) => s.status === 'Pending');
                    if (pendingIdx !== -1) {
                        targetApr.chain[pendingIdx].status = 'Approved';
                        targetApr.chain[pendingIdx].approver = user.name;
                        targetApr.chain[pendingIdx].timestamp = new Date().toISOString();
                        targetApr.chain[pendingIdx].comment = comment || 'Approved via Construction Plans module.';

                        if (pendingIdx + 1 < targetApr.chain.length) {
                            targetApr.chain[pendingIdx + 1].status = 'Pending';
                            allStepsComplete = false;
                            finalMessage = `Step ${pendingIdx + 1} approved. Advanced to ${targetApr.chain[pendingIdx + 1].role}.`;
                        } else {
                            targetApr.status = 'Approved';
                            allStepsComplete = true;
                            finalMessage = `Final approval granted. ${plan.code} ${plan.currentVersion} is now Approved for site execution.`;
                        }
                    }
                } else {
                    finalMessage = `${plan.code} ${plan.currentVersion} approved.`;
                }

                if (allStepsComplete && targetPlan) {
                    targetPlan.status = 'Approved';
                    if (latestRev) {
                        latestRev.status = 'Approved';
                        latestRev.approvedBy = user.name;
                    }
                }
            } else {
                if (targetApr && Array.isArray(targetApr.chain)) {
                    const pendingIdx = targetApr.chain.findIndex((s) => s.status === 'Pending');
                    if (pendingIdx !== -1) {
                        targetApr.chain[pendingIdx].status = 'Rejected';
                        targetApr.chain[pendingIdx].approver = user.name;
                        targetApr.chain[pendingIdx].timestamp = new Date().toISOString();
                        targetApr.chain[pendingIdx].comment = comment;
                    }
                    targetApr.status = 'Rejected';
                    targetApr.rejectionReason = comment;
                }
                if (targetPlan) {
                    targetPlan.status = 'Rejected';
                    if (latestRev) {
                        latestRev.status = 'Rejected';
                        latestRev.rejectionReason = comment;
                    }
                }
                finalMessage = `${plan.code} ${plan.currentVersion} rejected and returned to engineering.`;
            }

            window.BuildFlowStore.savePlans(plans);
            window.BuildFlowStore.saveApprovals(approvals);

            pushPlanNotification({
                severity: isApprove ? 'forest' : 'red',
                title: `${plan.code} ${plan.currentVersion} — ${isApprove ? 'Approval Recorded' : 'Modification Rejected'}`,
                message: `${user.name} (${user.role}): ${finalMessage}`,
                targetRoles: ['Owner', 'Project Manager', 'Engineer', 'Site Supervisor']
            });

            window.BuildFlowApp.closeModal();
            window.BuildFlowAuth.showToast(isApprove ? 'Approval Recorded' : 'Plan Rejected', finalMessage, isApprove ? 'success' : 'red');
            if (typeof onDone === 'function') onDone();
        });
    }

    /* ------------------------------------------------------------------------
       CONSTRUCTION PLANS PAGE (plans.html)
       ------------------------------------------------------------------------ */
    function initPlansPage() {
        const container = document.getElementById('plansListContainer');
        if (!container) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'plans',
            pageTitle: 'Construction Plans & Blueprints',
            breadcrumb: 'Operations / Construction Plans'
        });
        if (!user) return;

        const searchInput = document.getElementById('planSearchInput');
        const projectFilter = document.getElementById('planProjectFilter');
        const disciplineFilter = document.getElementById('planDisciplineFilter');
        const statusFilter = document.getElementById('planStatusFilter');

        // Populate project filter dropdown
        const allProjects = window.BuildFlowStore.getProjects();
        projectFilter.innerHTML = `<option value="ALL">All Projects</option>` + allProjects.map((p) =>
            `<option value="${p.id}">${esc(p.code)} — ${esc(p.name)}</option>`
        ).join('');

        function getFilteredPlans() {
            const q = (searchInput.value || '').trim().toLowerCase();
            const prj = projectFilter.value;
            const disc = disciplineFilter.value;
            const st = statusFilter.value;

            return window.BuildFlowStore.getPlans().filter((pl) => {
                const matchesQ = !q ||
                    pl.title.toLowerCase().includes(q) ||
                    pl.code.toLowerCase().includes(q) ||
                    pl.updatedBy.toLowerCase().includes(q);
                const matchesPrj = prj === 'ALL' || pl.projectId === prj;
                const matchesDisc = disc === 'ALL' || pl.discipline === disc;
                const matchesSt = st === 'ALL' || pl.status === st;
                return matchesQ && matchesPrj && matchesDisc && matchesSt;
            });
        }

        function renderSummary() {
            const plans = window.BuildFlowStore.getPlans();
            const totalRevs = plans.reduce((acc, p) => acc + (p.revisions ? p.revisions.length : 0), 0);
            const pending = plans.filter((p) => p.status === 'Pending Approval').length;
            const approved = plans.filter((p) => p.status === 'Approved').length;
            const critical = plans.filter((p) => p.critical).length;

            document.getElementById('plansSummaryStrip').innerHTML = `
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Active Blueprints</span>
            <span class="kpi-card__icon"><i data-lucide="file-diff"></i></span>
          </div>
          <div class="kpi-card__value">${String(plans.length).padStart(2, '0')}</div>
          <div class="kpi-card__meta">${totalRevs} total tracked revisions</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Pending Approval</span>
            <span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="clock"></i></span>
          </div>
          <div class="kpi-card__value">${String(pending).padStart(2, '0')}</div>
          <div class="kpi-card__meta">In multi-level review chain</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Approved for Site</span>
            <span class="kpi-card__icon"><i data-lucide="check-circle-2"></i></span>
          </div>
          <div class="kpi-card__value">${String(approved).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Cleared for field execution</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Critical Plans</span>
            <span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="shield-alert"></i></span>
          </div>
          <div class="kpi-card__value">${String(critical).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Require 3-tier Owner sign-off</div>
        </article>
      `;
        }

        function renderPlans() {
            renderSummary();
            const filtered = getFilteredPlans();
            const projectMap = new Map(window.BuildFlowStore.getProjects().map((p) => [p.id, p]));

            if (!filtered.length) {
                container.innerHTML = `
          <div class="panel">
            <div class="empty-state">
              <i data-lucide="file-x"></i>
              <h4>No Construction Plans Match Your Filter</h4>
              <p>Clear your filters or register a new structural, architectural, or MEP drawing package.</p>
            </div>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            container.innerHTML = `
        <div class="plans-grid">
          ${filtered.map((pl) => {
                const project = projectMap.get(pl.projectId);
                const revs = pl.revisions || [];
                const latest = revs[revs.length - 1];
                const linkedApr = findLinkedApproval(pl.id);

                return `
              <article class="plan-card ${pl.critical ? 'plan-card--critical' : ''}">
                <div class="plan-card__head">
                  <div>
                    <div class="plan-card__code-row">
                      <span class="badge badge-neutral mono">${esc(pl.code)}</span>
                      <span class="badge badge-forest">${esc(pl.discipline)}</span>
                      <span class="badge badge-neutral mono">${esc(pl.currentVersion)}</span>
                      ${pl.critical ? '<span class="badge badge-amber">Critical 3-Tier</span>' : ''}
                    </div>
                    <h3 class="plan-card__title">
                      <a href="plan-revisions.html?id=${encodeURIComponent(pl.id)}">${esc(pl.title)}</a>
                    </h3>
                    <div class="plan-card__project">
                      <i data-lucide="building-2" style="width:14px;height:14px;"></i>
                      <span>${project ? `${esc(project.code)} — ${esc(project.name)}` : esc(pl.projectId)}</span>
                    </div>
                  </div>
                  <span class="badge ${getStatusBadge(pl.status)}">${esc(pl.status)}</span>
                </div>

                <div class="plan-card__body">
                  <div class="plan-latest-box">
                    <div class="plan-latest-box__top">
                      <span>Latest Revision (${esc(latest ? latest.version : pl.currentVersion)}) • By ${esc(latest ? latest.author : pl.updatedBy)}</span>
                      <span>${revs.length} version(s)</span>
                    </div>
                    <div class="plan-latest-box__summary">
                      ${esc(latest ? latest.summary : 'Baseline architectural specification.')}
                    </div>
                    ${latest && latest.rejectionReason ? `
                      <div style="margin-top:8px;font-size:0.8rem;color:var(--red-700);">
                        <strong>Rejection Note:</strong> ${esc(latest.rejectionReason)}
                      </div>
                    ` : ''}
                  </div>

                  ${linkedApr && linkedApr.chain ? `
                    <div>
                      <div class="mono" style="font-size:0.68rem;text-transform:uppercase;color:var(--concrete-500);margin-bottom:6px;">
                        Multi-Level Approval Sequence (${esc(linkedApr.id)})
                      </div>
                      <div class="mini-chain">
                        ${linkedApr.chain.map((st) => {
                    const cls = st.status === 'Approved' ? 'mini-chain__step--approved'
                        : st.status === 'Pending' ? 'mini-chain__step--pending'
                            : st.status === 'Rejected' ? 'mini-chain__step--rejected' : '';
                    return `<span class="mini-chain__step ${cls}">${st.step}. ${esc(st.role)}: ${esc(st.status)}</span>`;
                }).join('')}
                      </div>
                    </div>
                  ` : ''}
                </div>

                <div class="plan-card__footer">
                  <a href="plan-revisions.html?id=${encodeURIComponent(pl.id)}" class="btn btn-secondary btn-sm">
                    <i data-lucide="history"></i> Revision History (${revs.length})
                  </a>

                  <div class="plan-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-submit-rev="${pl.id}">
                      <i data-lucide="git-branch-plus"></i> New Revision
                    </button>
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-plan="${pl.id}" title="Edit Plan Metadata">
                      <i data-lucide="pencil"></i>
                    </button>
                    ${pl.status === 'Pending Approval' ? `
                      <button type="button" class="btn btn-primary btn-sm" data-approve-plan="${pl.id}">
                        <i data-lucide="check"></i> Approve
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" data-reject-plan="${pl.id}">
                        <i data-lucide="x"></i> Reject
                      </button>
                    ` : ''}
                  </div>
                </div>
              </article>
            `;
            }).join('')}
        </div>
      `;

            // Bind dynamic actions
            container.querySelectorAll('[data-edit-plan]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const plan = window.BuildFlowStore.getPlans().find((p) => p.id === btn.getAttribute('data-edit-plan'));
                    if (plan) openPlanFormModal(plan, renderPlans);
                });
            });

            container.querySelectorAll('[data-submit-rev]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const plan = window.BuildFlowStore.getPlans().find((p) => p.id === btn.getAttribute('data-submit-rev'));
                    if (plan) openSubmitRevisionModal(plan, renderPlans);
                });
            });

            container.querySelectorAll('[data-approve-plan]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const plan = window.BuildFlowStore.getPlans().find((p) => p.id === btn.getAttribute('data-approve-plan'));
                    if (plan) openPlanDecisionModal(plan, 'approve', renderPlans);
                });
            });

            container.querySelectorAll('[data-reject-plan]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const plan = window.BuildFlowStore.getPlans().find((p) => p.id === btn.getAttribute('data-reject-plan'));
                    if (plan) openPlanDecisionModal(plan, 'reject', renderPlans);
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        searchInput.addEventListener('input', renderPlans);
        projectFilter.addEventListener('change', renderPlans);
        disciplineFilter.addEventListener('change', renderPlans);
        statusFilter.addEventListener('change', renderPlans);

        document.getElementById('createPlanBtn').addEventListener('click', () => {
            openPlanFormModal(null, renderPlans);
        });

        document.getElementById('exportPlansCsvBtn').addEventListener('click', () => {
            const projectMap = new Map(window.BuildFlowStore.getProjects().map((p) => [p.id, p.name]));
            const rows = getFilteredPlans().map((pl) => [
                pl.id,
                pl.code,
                pl.title,
                projectMap.get(pl.projectId) || pl.projectId,
                pl.discipline,
                pl.currentVersion,
                pl.status,
                pl.critical ? 'Critical (3-Tier)' : 'Standard (2-Tier)',
                pl.updatedBy,
                (pl.revisions || []).length
            ]);
            window.BuildFlowApp.exportCSV(
                `buildflow-plans-${new Date().toISOString().split('T')[0]}.csv`,
                ['Plan ID', 'Drawing Code', 'Title', 'Project', 'Discipline', 'Current Version', 'Status', 'Governance', 'Last Modified By', 'Total Revisions'],
                rows
            );
            window.BuildFlowAuth.showToast('Blueprint Register Exported', `Exported ${rows.length} construction plan records.`, 'forest');
        });

        renderPlans();
    }

    /* ------------------------------------------------------------------------
       PLAN REVISION HISTORY PAGE (plan-revisions.html)
       ------------------------------------------------------------------------ */
    function initPlanRevisionsPage() {
        const root = document.getElementById('planRevisionsRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'plans',
            pageTitle: 'Plan Revision History & Diff Ledger',
            breadcrumb: 'Operations / Plan Revisions'
        });
        if (!user) return;

        const params = new URLSearchParams(window.location.search);
        let activePlanId = params.get('id');

        function getActivePlan() {
            const plans = window.BuildFlowStore.getPlans();
            if (!plans.length) return null;
            const found = plans.find((p) => p.id === activePlanId);
            if (found) return found;
            activePlanId = plans[0].id;
            return plans[0];
        }

        function renderRevisionsPage() {
            const plans = window.BuildFlowStore.getPlans();
            const plan = getActivePlan();

            if (!plan) {
                root.innerHTML = `
          <div class="panel">
            <div class="empty-state">
              <i data-lucide="file-diff"></i>
              <h4>No Construction Plans Registered</h4>
              <p>Register a blueprint on the Construction Plans page to track version revisions.</p>
              <a href="plans.html" class="btn btn-primary btn-sm">Open Construction Plans</a>
            </div>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            const project = window.BuildFlowStore.getProjects().find((p) => p.id === plan.projectId);
            const revisions = [...(plan.revisions || [])].reverse(); // newest first
            const linkedApr = findLinkedApproval(plan.id);
            const latestRev = revisions[0] || null;
            const prevRev = revisions[1] || null;

            root.innerHTML = `
        <div class="revision-header-bar">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <a href="plans.html" class="btn btn-secondary btn-sm">
              <i data-lucide="arrow-left"></i> All Plans
            </a>
            <select id="revisionPlanSelect" class="select-sm" aria-label="Select blueprint">
              ${plans.map((p) => `
                <option value="${p.id}" ${p.id === plan.id ? 'selected' : ''}>${esc(p.code)} — ${esc(p.title)} (${esc(p.currentVersion)})</option>
              `).join('')}
            </select>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="revPageNewRevisionBtn">
              <i data-lucide="git-branch-plus"></i> Submit New Revision
            </button>
            ${plan.status === 'Pending Approval' ? `
              <button type="button" class="btn btn-amber btn-sm" id="revPageApproveBtn">
                <i data-lucide="check-circle-2"></i> Approve
              </button>
              <button type="button" class="btn btn-danger btn-sm" id="revPageRejectBtn">
                <i data-lucide="x-circle"></i> Reject
              </button>
            ` : ''}
          </div>
        </div>

        <!-- Blueprint Metadata Summary -->
        <section class="revision-hero">
          <div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-neutral mono">${esc(plan.code)}</span>
              <span class="badge badge-forest">${esc(plan.discipline)}</span>
              <span class="badge ${getStatusBadge(plan.status)}">${esc(plan.status)}</span>
              ${plan.critical ? '<span class="badge badge-amber">Critical 3-Level Sign-Off</span>' : ''}
            </div>
            <h2 style="font-size:1.55rem;margin-bottom:6px;">${esc(plan.title)}</h2>
            <p style="font-size:0.88rem;color:var(--concrete-500);">
              Complete version lineage showing every structural or specification modification, responsible engineer, and review outcome.
            </p>
            <div class="revision-hero__meta">
              <span><i data-lucide="building-2"></i> ${project ? esc(project.name) : esc(plan.projectId)}</span>
              <span><i data-lucide="tag"></i> Active Version: <strong class="mono">${esc(plan.currentVersion)}</strong></span>
              <span><i data-lucide="user"></i> Last Modified By: <strong>${esc(plan.updatedBy)}</strong></span>
              <span><i data-lucide="clock"></i> ${window.BuildFlowApp.formatDateTime(plan.updatedAt)}</span>
            </div>
          </div>

          <div class="health-score-box">
            <span class="mono" style="font-size:0.72rem;text-transform:uppercase;color:var(--concrete-500);">Version Comparison Snapshot</span>
            ${prevRev && latestRev ? `
              <div style="font-size:0.84rem;color:var(--concrete-700);">
                Comparing <strong class="mono">${esc(prevRev.version)}</strong> → <strong class="mono">${esc(latestRev.version)}</strong>
              </div>
              <div class="diff-grid" style="margin-top:4px;grid-template-columns:1fr;">
                <div class="diff-box">
                  <div class="mono" style="font-size:0.68rem;color:var(--concrete-500);">PREVIOUS (${esc(prevRev.version)})</div>
                  <div style="font-size:0.81rem;margin-top:4px;">${esc(prevRev.summary)}</div>
                </div>
                <div class="diff-box diff-box--new">
                  <div class="mono" style="font-size:0.68rem;color:var(--forest-800);">CURRENT (${esc(latestRev.version)})</div>
                  <div style="font-size:0.81rem;margin-top:4px;">${esc(latestRev.summary)}</div>
                </div>
              </div>
            ` : `
              <p style="font-size:0.84rem;color:var(--concrete-500);">Only one baseline revision exists so far. Submit a new revision to unlock side-by-side comparison.</p>
            `}
          </div>
        </section>

        <!-- Timeline + Active Approval Chain -->
        <section class="dashboard-grid">
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Chronological Revision Lineage (${revisions.length})</h3>
                <p class="panel__subtitle">Ordered newest to oldest with full authorship attribution</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="exportRevisionCsvBtn">
                <i data-lucide="download"></i> Export History CSV
              </button>
            </div>
            <div class="panel__body">
              <div class="rev-timeline">
                ${revisions.map((rev, idx) => {
                const dotCls = rev.status === 'Approved' ? 'rev-node__dot--approved'
                    : rev.status === 'Rejected' ? 'rev-node__dot--rejected' : 'rev-node__dot--pending';
                return `
                    <div class="rev-node ${idx === 0 ? 'rev-node--current' : ''}">
                      <span class="rev-node__dot ${dotCls}"></span>
                      <div class="rev-node__top">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="badge badge-neutral mono">${esc(rev.version)}</span>
                          ${idx === 0 ? '<span class="badge badge-forest">Current Head</span>' : ''}
                          <span class="mono" style="font-size:0.74rem;color:var(--concrete-500);">${window.BuildFlowApp.formatDate(rev.date)}</span>
                        </div>
                        <span class="badge ${getStatusBadge(rev.status)}">${esc(rev.status)}</span>
                      </div>

                      <p style="font-size:0.9rem;color:var(--concrete-900);line-height:1.55;">
                        ${esc(rev.summary)}
                      </p>

                      ${rev.rejectionReason ? `
                        <div class="notice-box notice-box--red" style="margin-top:12px;padding:10px 12px;font-size:0.81rem;">
                          <i data-lucide="alert-circle"></i>
                          <div><strong>Rejection Reason:</strong> ${esc(rev.rejectionReason)}</div>
                        </div>
                      ` : ''}

                      <div class="rev-node__author">
                        <div class="avatar" style="width:26px;height:26px;font-size:0.66rem;">
                          ${esc((rev.author || 'BF').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}
                        </div>
                        <span>Modified by <strong>${esc(rev.author)}</strong>${rev.authorRole ? ` (${esc(rev.authorRole)})` : ''}</span>
                        ${rev.approvedBy ? `<span style="margin-left:auto;" class="mono">Cleared by ${esc(rev.approvedBy)}</span>` : ''}
                      </div>
                    </div>
                  `;
            }).join('')}
              </div>
            </div>
          </article>

          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Linked Multi-Level Approval Chain</h3>
                <p class="panel__subtitle">${linkedApr ? `${linkedApr.id} • Status: ${linkedApr.status}` : 'No active chain found'}</p>
              </div>
              <a href="approvals.html" class="btn btn-ghost btn-sm">Approval Center</a>
            </div>
            <div class="panel__body">
              ${linkedApr && linkedApr.chain ? `
                <div class="chain-detail-list">
                  ${linkedApr.chain.map((step) => `
                    <div class="chain-detail-card ${step.status === 'Pending' ? 'chain-detail-card--active' : ''}">
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                        <strong style="font-size:0.88rem;">Step ${step.step}: ${esc(step.role)}</strong>
                        <span class="badge ${getStatusBadge(step.status === 'Pending' ? 'Pending Approval' : step.status)}">${esc(step.status)}</span>
                      </div>
                      <div style="font-size:0.82rem;color:var(--concrete-700);">Approver: ${esc(step.approver)}</div>
                      ${step.comment ? `<div style="font-size:0.79rem;color:var(--concrete-500);margin-top:4px;">"${esc(step.comment)}"</div>` : ''}
                      ${step.timestamp ? `<div class="mono" style="font-size:0.7rem;color:var(--concrete-500);margin-top:6px;">${window.BuildFlowApp.formatDateTime(step.timestamp)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : `
                <div class="empty-state">
                  <i data-lucide="check-circle-2"></i>
                  <h4>No Active Approval Queue</h4>
                  <p>This blueprint version is already finalized or predates the current approval queue.</p>
                </div>
              `}
            </div>
          </article>
        </section>
      `;

            document.getElementById('revisionPlanSelect').addEventListener('change', (e) => {
                activePlanId = e.target.value;
                window.history.replaceState({}, '', `plan-revisions.html?id=${encodeURIComponent(activePlanId)}`);
                renderRevisionsPage();
            });

            document.getElementById('revPageNewRevisionBtn').addEventListener('click', () => {
                openSubmitRevisionModal(plan, renderRevisionsPage);
            });

            const appBtn = document.getElementById('revPageApproveBtn');
            if (appBtn) {
                appBtn.addEventListener('click', () => openPlanDecisionModal(plan, 'approve', renderRevisionsPage));
            }

            const rejBtn = document.getElementById('revPageRejectBtn');
            if (rejBtn) {
                rejBtn.addEventListener('click', () => openPlanDecisionModal(plan, 'reject', renderRevisionsPage));
            }

            document.getElementById('exportRevisionCsvBtn').addEventListener('click', () => {
                const rows = revisions.map((r) => [
                    plan.code,
                    plan.title,
                    r.version,
                    r.date,
                    r.author,
                    r.status,
                    r.summary,
                    r.rejectionReason || ''
                ]);
                window.BuildFlowApp.exportCSV(
                    `buildflow-revisions-${plan.code.toLowerCase()}.csv`,
                    ['Drawing Code', 'Plan Title', 'Version', 'Date', 'Author', 'Status', 'Modification Summary', 'Rejection Reason'],
                    rows
                );
                window.BuildFlowAuth.showToast('Revision History Exported', `Downloaded ${rows.length} version records for ${plan.code}.`, 'forest');
            });

            if (window.lucide) window.lucide.createIcons();
        }

        renderRevisionsPage();
    }

    document.addEventListener('DOMContentLoaded', () => {
        initPlansPage();
        initPlanRevisionsPage();
    });
})();