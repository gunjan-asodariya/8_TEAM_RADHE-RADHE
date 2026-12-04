/* ==========================================================================
   BUILDFLOW — MULTI-LEVEL APPROVAL CENTER & BOTTLENECK DETECTOR
   Processes sequential plan & stage approvals, syncs source records,
   highlights SLA delays, and exports Approval History CSV reports.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function getStatusBadge(status) {
        if (status === 'Approved') return 'badge-success';
        if (status === 'Rejected') return 'badge-red';
        if (status === 'In Review' || status === 'Pending') return 'badge-amber';
        return 'badge-neutral';
    }

    function getPriorityBadge(priority) {
        if (priority === 'Critical') return 'badge-red';
        if (priority === 'High') return 'badge-amber';
        return 'badge-neutral';
    }

    function syncUnderlyingResource(approval, finalOutcome, actorName, comment) {
        if (approval.type === 'Plan Revision') {
            const plans = window.BuildFlowStore.getPlans();
            const plan = plans.find((p) => p.id === approval.resourceId);
            if (plan) {
                plan.status = finalOutcome;
                const latest = plan.revisions && plan.revisions[plan.revisions.length - 1];
                if (latest) {
                    latest.status = finalOutcome;
                    if (finalOutcome === 'Approved') latest.approvedBy = actorName;
                    if (finalOutcome === 'Rejected') latest.rejectionReason = comment;
                }
                window.BuildFlowStore.savePlans(plans);
            }
        } else if (approval.type === 'Stage Clearance') {
            const projects = window.BuildFlowStore.getProjects();
            const project = projects.find((p) => p.id === approval.projectId);
            if (project && Array.isArray(project.stages)) {
                const stage = project.stages.find((s) => s.id === approval.resourceId);
                if (stage) {
                    stage.approvalStatus = finalOutcome;
                    if (finalOutcome === 'Approved') {
                        stage.rejectionReason = '';
                        if (stage.progress >= 95) {
                            stage.progress = 100;
                            stage.status = 'Completed';
                        }
                    } else if (finalOutcome === 'Rejected') {
                        stage.rejectionReason = comment;
                    }
                    stage.history = stage.history || [];
                    stage.history.unshift({
                        date: new Date().toISOString().split('T')[0],
                        note: `Approval Center: ${finalOutcome} by ${actorName}${comment ? ` — "${comment}"` : ''}`
                    });
                    window.BuildFlowStore.saveProjects(projects);
                }
            }
        }
    }

    function initApprovalsPage() {
        const listWrap = document.getElementById('approvalsListContainer');
        if (!listWrap) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'approvals',
            pageTitle: 'Multi-Level Approval Center',
            breadcrumb: 'Governance / Approval Center'
        });
        if (!user) return;

        const searchInput = document.getElementById('approvalSearchInput');
        const typeFilter = document.getElementById('approvalTypeFilter');
        const statusFilter = document.getElementById('approvalStatusFilter');
        const mineOnlyCheckbox = document.getElementById('approvalMineOnly');

        function openDecisionModal(approval, decision) {
            const isApprove = decision === 'approve';
            const permCheck = window.BuildFlowPermissions.authorizeAction({
                permission: isApprove ? 'approve' : 'reject',
                actionName: `${isApprove ? 'Approve' : 'Reject'} ${approval.type} (${approval.id})`,
                resource: approval.title,
                showExplainerOnDeny: true
            });
            if (!permCheck.allowed) return;

            const pendingStep = (approval.chain || []).find((s) => s.status === 'Pending');
            if (!pendingStep) {
                window.BuildFlowAuth.showToast('Already Resolved', 'This approval chain has no pending step.', 'amber');
                return;
            }

            window.BuildFlowApp.openModal({
                title: `${isApprove ? 'Approve' : 'Reject'} Step ${pendingStep.step} — ${approval.id}`,
                bodyHtml: `
          <div class="notice-box ${isApprove ? 'notice-box--forest' : 'notice-box--red'}" style="margin-bottom:16px;">
            <i data-lucide="${isApprove ? 'check-circle-2' : 'x-octagon'}"></i>
            <div>
              <strong>${esc(approval.title)}</strong><br/>
              Active Tier: <strong>Step ${pendingStep.step} (${esc(pendingStep.role)})</strong> • Reviewing as <strong>${esc(user.name)} (${esc(user.role)})</strong>.
            </div>
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="aprDecisionNote">
              ${isApprove ? 'Approval Sign-Off Comment (Optional)' : 'Mandatory Rejection Reason *'}
            </label>
            <textarea id="aprDecisionNote" class="form-textarea"
              placeholder="${isApprove ? 'e.g., Inspected calculations and site evidence; cleared for next stage...' : 'Explain exact non-compliance or rework required...'}"></textarea>
            <span class="form-error" id="aprDecisionErr"></span>
          </div>
        `,
                footerHtml: `
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
          <button type="button" class="btn ${isApprove ? 'btn-primary' : 'btn-danger'} btn-sm" id="confirmAprDecisionBtn">
            <i data-lucide="${isApprove ? 'check' : 'x'}"></i>
            ${isApprove ? 'Confirm Approval' : 'Confirm Rejection'}
          </button>
        `
            });

            document.getElementById('confirmAprDecisionBtn').addEventListener('click', () => {
                const comment = document.getElementById('aprDecisionNote').value.trim();
                const errEl = document.getElementById('aprDecisionErr');

                if (!isApprove && comment.length < 8) {
                    errEl.textContent = 'Rejection reason must be at least 8 characters.';
                    errEl.classList.add('visible');
                    return;
                }

                const approvals = window.BuildFlowStore.getApprovals();
                const target = approvals.find((a) => a.id === approval.id);
                if (!target) return;

                const idx = target.chain.findIndex((s) => s.status === 'Pending');
                if (idx === -1) return;

                let toastMsg = '';
                if (isApprove) {
                    target.chain[idx].status = 'Approved';
                    target.chain[idx].approver = user.name;
                    target.chain[idx].timestamp = new Date().toISOString();
                    target.chain[idx].comment = comment || 'Approved via Approval Center.';

                    if (idx + 1 < target.chain.length) {
                        target.chain[idx + 1].status = 'Pending';
                        toastMsg = `Step ${idx + 1} cleared. Routed to ${target.chain[idx + 1].role}.`;
                    } else {
                        target.status = 'Approved';
                        syncUnderlyingResource(target, 'Approved', user.name, comment);
                        toastMsg = `All ${target.chain.length} approval tiers completed! Linked resource updated to Approved.`;
                    }
                } else {
                    target.chain[idx].status = 'Rejected';
                    target.chain[idx].approver = user.name;
                    target.chain[idx].timestamp = new Date().toISOString();
                    target.chain[idx].comment = comment;
                    target.status = 'Rejected';
                    target.rejectionReason = comment;
                    syncUnderlyingResource(target, 'Rejected', user.name, comment);
                    toastMsg = `${target.id} rejected. Linked resource flagged for rework.`;
                }

                window.BuildFlowStore.saveApprovals(approvals);

                const notifs = window.BuildFlowStore.getNotifications();
                notifs.unshift({
                    id: `NTF-${Date.now().toString().slice(-4)}`,
                    type: 'approval',
                    severity: isApprove ? 'forest' : 'red',
                    title: `${target.id} — ${isApprove ? 'Step Approved' : 'Request Rejected'}`,
                    message: `${user.name}: ${toastMsg}`,
                    targetRoles: ['Owner', 'Project Manager', 'Engineer', 'Site Supervisor'],
                    timestamp: new Date().toISOString(),
                    read: false
                });
                window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));

                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast(isApprove ? 'Decision Recorded' : 'Request Rejected', toastMsg, isApprove ? 'success' : 'red');
                render();
            });
        }

        function render() {
            const allApprovals = window.BuildFlowStore.getApprovals();
            const bottlenecks = window.BuildFlowPermissions.detectApprovalBottlenecks();
            const bottleneckMap = new Map(bottlenecks.map((b) => [b.approvalId, b]));
            const activeBottlenecks = bottlenecks.filter((b) => b.isBottleneck);
            const settings = window.BuildFlowStore.getSettings();
            const slaHours = Number(settings.bottleneckThresholdHours) || 48;

            // 1. Render KPI Strip
            const inReviewCount = allApprovals.filter((a) => a.status === 'In Review').length;
            const approvedCount = allApprovals.filter((a) => a.status === 'Approved').length;
            const rejectedCount = allApprovals.filter((a) => a.status === 'Rejected').length;

            document.getElementById('approvalsKpiStrip').innerHTML = `
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">In Review</span>
            <span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="clock"></i></span>
          </div>
          <div class="kpi-card__value">${String(inReviewCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Active sequential chains</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">SLA Bottlenecks</span>
            <span class="kpi-card__icon ${activeBottlenecks.length ? 'kpi-card__icon--red' : ''}"><i data-lucide="flame"></i></span>
          </div>
          <div class="kpi-card__value">${String(activeBottlenecks.length).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Delayed beyond ${slaHours}h threshold</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Approved Chains</span>
            <span class="kpi-card__icon"><i data-lucide="check-circle-2"></i></span>
          </div>
          <div class="kpi-card__value">${String(approvedCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Cleared for site execution</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Rejected / Rework</span>
            <span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="x-circle"></i></span>
          </div>
          <div class="kpi-card__value">${String(rejectedCount).padStart(2, '0')}</div>
          <div class="kpi-card__meta">Returned with audit notes</div>
        </article>
      `;

            // 2. Render Bottleneck Detector Panel
            const bnWrap = document.getElementById('bottleneckDetectorContainer');
            if (activeBottlenecks.length) {
                bnWrap.innerHTML = `
          <section class="bottleneck-banner">
            <div class="bottleneck-banner__head">
              <div style="display:flex;align-items:center;gap:10px;">
                <i data-lucide="alert-triangle" style="color:#f59e0b;width:20px;height:20px;"></i>
                <div>
                  <strong style="font-size:0.98rem;">Approval Bottleneck Detector — ${activeBottlenecks.length} Delayed Queue(s)</strong>
                  <div style="font-size:0.78rem;color:rgba(255,255,255,0.7);">Requests open longer than ${slaHours} hours are escalated with pending approver accountability.</div>
                </div>
              </div>
              <span class="badge badge-amber">SLA &gt; ${slaHours}h</span>
            </div>
            <div class="bottleneck-grid">
              ${activeBottlenecks.map((b) => `
                <div class="bottleneck-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span class="mono" style="font-size:0.72rem;color:#f9d9a7;">${esc(b.approvalId)}</span>
                    <span class="badge badge-red">${b.ageHours}h waiting</span>
                  </div>
                  <div style="font-size:0.84rem;font-weight:600;color:#ffffff;">${esc(b.title)}</div>
                  <div style="font-size:0.76rem;color:rgba(255,255,255,0.72);">
                    Blocked on: <strong style="color:#ffffff;">${esc(b.waitingRole)}</strong> (${esc(b.waitingApprover)})
                  </div>
                </div>
              `).join('')}
            </div>
          </section>
        `;
            } else {
                bnWrap.innerHTML = `
          <div class="notice-box notice-box--forest" style="margin-bottom:20px;">
            <i data-lucide="check-circle-2"></i>
            <div><strong>Bottleneck Detector Clear:</strong> Zero approval queues currently exceed the ${slaHours}-hour SLA threshold.</div>
          </div>
        `;
            }

            // 3. Filter Approval List
            const q = (searchInput.value || '').trim().toLowerCase();
            const typeVal = typeFilter.value;
            const statusVal = statusFilter.value;
            const mineOnly = mineOnlyCheckbox.checked;

            const filtered = allApprovals.filter((a) => {
                const matchesQ = !q ||
                    a.title.toLowerCase().includes(q) ||
                    a.id.toLowerCase().includes(q) ||
                    a.submittedBy.toLowerCase().includes(q);
                const matchesType = typeVal === 'ALL' || a.type === typeVal;
                const matchesStatus = statusVal === 'ALL' || a.status === statusVal;
                const pendingStep = (a.chain || []).find((s) => s.status === 'Pending');
                const matchesMine = !mineOnly || (a.status === 'In Review' && pendingStep && (pendingStep.role === user.role || user.role === 'Owner'));
                return matchesQ && matchesType && matchesStatus && matchesMine;
            });

            if (!filtered.length) {
                listWrap.innerHTML = `
          <div class="panel">
            <div class="empty-state">
              <i data-lucide="check-circle-2"></i>
              <h4>No Matching Approval Workflows</h4>
              <p>Adjust your search or status filter—or submit a new plan revision or stage clearance.</p>
            </div>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            // 4. Render Multi-Level Approval Cards
            listWrap.innerHTML = `
        <div class="approval-cards-stack">
          ${filtered.map((a) => {
                const chain = a.chain || [];
                const cleared = chain.filter((s) => s.status === 'Approved').length;
                const pct = chain.length ? Math.round((cleared / chain.length) * 100) : 0;
                const pendingStep = chain.find((s) => s.status === 'Pending');
                const bn = bottleneckMap.get(a.id);
                const isBottleneck = Boolean(bn && bn.isBottleneck);

                return `
              <article class="approval-card ${isBottleneck ? 'approval-card--bottleneck' : ''}">
                <div class="approval-card__head">
                  <div>
                    <div class="approval-card__meta">
                      <span class="badge badge-neutral mono">${esc(a.id)}</span>
                      <span class="badge badge-forest">${esc(a.type)}</span>
                      <span class="badge ${getPriorityBadge(a.priority)}">${esc(a.priority)}</span>
                      <span class="badge ${getStatusBadge(a.status)}">${esc(a.status)}</span>
                      ${isBottleneck ? `<span class="badge badge-red">Delayed ${bn.ageHours}h</span>` : ''}
                    </div>
                    <h3 style="font-size:1.08rem;margin-bottom:4px;">${esc(a.title)}</h3>
                    <div class="mono" style="font-size:0.74rem;color:var(--concrete-500);">
                      Submitted by ${esc(a.submittedBy)} • ${window.BuildFlowApp.formatDateTime(a.submittedAt)} • Resource: ${esc(a.resourceId)}
                    </div>
                  </div>
                  <div style="text-align:right;min-width:120px;">
                    <div class="mono" style="font-size:0.78rem;font-weight:700;margin-bottom:5px;">${cleared}/${chain.length} Tiers Cleared (${pct}%)</div>
                    <div class="progress-bar"><div class="progress-bar__fill ${a.status === 'Rejected' ? 'progress-bar__fill--red' : ''}" style="width:${pct}%"></div></div>
                  </div>
                </div>

                <div class="approval-card__body">
                  <div class="chain-stepper">
                    ${chain.map((step) => {
                    const cls = step.status === 'Approved' ? 'chain-node--approved'
                        : step.status === 'Pending' ? 'chain-node--pending'
                            : step.status === 'Rejected' ? 'chain-node--rejected' : '';
                    return `
                        <div class="chain-node ${cls}">
                          <div class="chain-node__top">
                            <span class="chain-node__step">Step ${step.step}</span>
                            <span class="badge ${getStatusBadge(step.status)}">${esc(step.status)}</span>
                          </div>
                          <div class="chain-node__role">${esc(step.role)}</div>
                          <div style="font-size:0.81rem;color:var(--concrete-700);">${esc(step.approver)}</div>
                          ${step.comment ? `<div class="chain-node__comment">"${esc(step.comment)}"</div>` : ''}
                          ${step.timestamp ? `<div class="mono" style="font-size:0.68rem;color:var(--concrete-500);margin-top:auto;">${window.BuildFlowApp.formatDateTime(step.timestamp)}</div>` : ''}
                        </div>
                      `;
                }).join('')}
                  </div>

                  ${a.rejectionReason ? `
                    <div class="notice-box notice-box--red" style="padding:10px 14px;font-size:0.83rem;">
                      <i data-lucide="x-circle"></i>
                      <div><strong>Rejection Reason:</strong> ${esc(a.rejectionReason)}</div>
                    </div>
                  ` : ''}
                </div>

                <div class="approval-card__footer">
                  <div style="font-size:0.82rem;color:var(--concrete-700);">
                    ${a.status === 'In Review' && pendingStep
                        ? `Pending action from <strong>${esc(pendingStep.role)}</strong> (${esc(pendingStep.approver)})`
                        : `Workflow finalized with status: <strong>${esc(a.status)}</strong>`
                    }
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    ${a.type === 'Plan Revision'
                        ? `<a href="plan-revisions.html?id=${encodeURIComponent(a.resourceId)}" class="btn btn-secondary btn-sm"><i data-lucide="history"></i> Inspect Plan</a>`
                        : `<a href="stages.html?project=${encodeURIComponent(a.projectId)}" class="btn btn-secondary btn-sm"><i data-lucide="layers"></i> Inspect Stage</a>`
                    }
                    ${a.status === 'In Review' ? `
                      <button type="button" class="btn btn-primary btn-sm" data-apr-approve="${a.id}">
                        <i data-lucide="check-circle-2"></i> Approve Step
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" data-apr-reject="${a.id}">
                        <i data-lucide="x-circle"></i> Reject
                      </button>
                    ` : ''}
                  </div>
                </div>
              </article>
            `;
            }).join('')}
        </div>
      `;

            // Bind Approve & Reject actions
            listWrap.querySelectorAll('[data-apr-approve]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const item = window.BuildFlowStore.getApprovals().find((x) => x.id === btn.getAttribute('data-apr-approve'));
                    if (item) openDecisionModal(item, 'approve');
                });
            });

            listWrap.querySelectorAll('[data-apr-reject]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const item = window.BuildFlowStore.getApprovals().find((x) => x.id === btn.getAttribute('data-apr-reject'));
                    if (item) openDecisionModal(item, 'reject');
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        searchInput.addEventListener('input', render);
        typeFilter.addEventListener('change', render);
        statusFilter.addEventListener('change', render);
        mineOnlyCheckbox.addEventListener('change', render);

        document.getElementById('exportApprovalsCsvBtn').addEventListener('click', () => {
            const rows = window.BuildFlowStore.getApprovals().map((a) => {
                const cleared = (a.chain || []).filter((s) => s.status === 'Approved').length;
                const pending = (a.chain || []).find((s) => s.status === 'Pending');
                return [
                    a.id,
                    a.type,
                    a.resourceId,
                    a.title,
                    a.priority,
                    a.status,
                    a.submittedBy,
                    a.submittedAt,
                    `${cleared}/${(a.chain || []).length}`,
                    pending ? `${pending.role} (${pending.approver})` : 'Completed',
                    a.rejectionReason || ''
                ];
            });
            window.BuildFlowApp.exportCSV(
                `buildflow-approval-history-${new Date().toISOString().split('T')[0]}.csv`,
                ['Approval ID', 'Type', 'Resource ID', 'Title', 'Priority', 'Status', 'Submitted By', 'Submitted At', 'Progress', 'Pending Approver', 'Rejection Reason'],
                rows
            );
            window.BuildFlowStore.appendAuditLog({
                user: user.name,
                role: user.role,
                action: 'Export Approval History Report (CSV)',
                resource: `${rows.length} Approval Chains`,
                permissionChecked: 'view',
                decision: 'ALLOW',
                explanation: 'Exported multi-level approval history report in CSV format.'
            });
            window.BuildFlowAuth.showToast('Approval Report Exported', `Downloaded ${rows.length} approval chain records.`, 'forest');
        });

        render();
    }

    document.addEventListener('DOMContentLoaded', initApprovalsPage);
})();