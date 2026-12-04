/* ==========================================================================
   BUILDFLOW — CONSTRUCTION STAGES & EVIDENCE VAULT CONTROLLER
   Manages 7 execution stages, checklists, supervisor updates, browser-safe
   Evidence Vault attachments, approval submission, and stage audit history.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);
    const MAX_INLINE_BYTES = 260 * 1024; // 260 KB safe LocalStorage preview limit

    function getApprovalBadge(status) {
        if (status === 'Approved') return 'badge-success';
        if (status === 'Rejected') return 'badge-red';
        if (status === 'Pending Approval') return 'badge-amber';
        return 'badge-neutral';
    }

    function getStatusBadge(status) {
        if (status === 'Completed') return 'badge-success';
        if (status === 'In Progress') return 'badge-amber';
        return 'badge-neutral';
    }

    function initStagesPage() {
        const root = document.getElementById('stagesWorkspaceRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'stages',
            pageTitle: 'Construction Stages & Evidence Vault',
            breadcrumb: 'Operations / Construction Stages'
        });
        if (!user) return;

        const params = new URLSearchParams(window.location.search);
        let activeProjectId = params.get('project');
        let activeStageIdx = Number(params.get('stage')) || 0;

        function getActiveContext() {
            const projects = window.BuildFlowStore.getProjects();
            if (!projects.length) return { projects: [], project: null, stage: null };
            let project = projects.find((p) => p.id === activeProjectId) || projects[0];
            activeProjectId = project.id;
            const stages = project.stages || [];
            if (activeStageIdx < 0 || activeStageIdx >= stages.length) activeStageIdx = 0;
            return { projects, project, stage: stages[activeStageIdx] || null };
        }

        function persistStageMutation(mutatorFn, historyNote, toastMsg) {
            const projects = window.BuildFlowStore.getProjects();
            const project = projects.find((p) => p.id === activeProjectId);
            if (!project || !project.stages[activeStageIdx]) return false;

            const stage = project.stages[activeStageIdx];
            mutatorFn(stage, project);

            if (historyNote) {
                stage.history = stage.history || [];
                stage.history.unshift({
                    date: new Date().toISOString().split('T')[0],
                    note: `${historyNote} (by ${user.name})`
                });
            }

            const saved = window.BuildFlowStore.saveProjects(projects);
            if (!saved.ok) {
                window.BuildFlowAuth.showToast('Storage Limit Reached', saved.error, 'red');
                return false;
            }

            if (toastMsg) {
                window.BuildFlowAuth.showToast('Stage Updated', toastMsg, 'success');
            }
            render();
            return true;
        }

        function openEvidencePreview(fileObj) {
            const isImage = fileObj.type && fileObj.type.startsWith('image/');
            let bodyHtml = '';

            if (isImage && fileObj.dataUrl) {
                bodyHtml = `
          <div style="text-align:center;margin-bottom:14px;">
            <img src="${fileObj.dataUrl}" alt="${esc(fileObj.name)}" style="max-height:420px;margin:0 auto;border-radius:var(--radius-sm);border:1px solid var(--concrete-200);" />
          </div>
        `;
            } else {
                bodyHtml = `
          <div class="notice-box notice-box--forest" style="margin-bottom:14px;">
            <i data-lucide="file-text"></i>
            <div>
              <strong>${esc(fileObj.name)}</strong><br/>
              Document metadata archived in browser Evidence Vault. ${fileObj.oversized ? 'Binary content omitted to preserve LocalStorage quota.' : 'Seeded verification record.'}
            </div>
          </div>
        `;
            }

            bodyHtml += `
        <div class="explainer-grid" style="margin-bottom:0;">
          <div class="explainer-field">
            <div class="explainer-field__label">Uploaded By</div>
            <div class="explainer-field__value">${esc(fileObj.uploadedBy || 'Field Supervisor')}</div>
          </div>
          <div class="explainer-field">
            <div class="explainer-field__label">Date &amp; File Size</div>
            <div class="explainer-field__value mono">${esc(fileObj.date || '—')}${fileObj.sizeKb ? ` • ${fileObj.sizeKb} KB` : ''}</div>
          </div>
        </div>
      `;

            window.BuildFlowApp.openModal({
                title: `Evidence Vault — ${fileObj.name}`,
                size: 'lg',
                bodyHtml,
                footerHtml: `<button type="button" class="btn btn-primary btn-sm" data-close-modal>Close Preview</button>`
            });
        }

        function handleEvidenceUpload(file, project, stage) {
            const perm = window.BuildFlowPermissions.authorizeAction({
                permission: 'edit',
                actionName: `Upload Stage Evidence (${stage.name})`,
                resource: `${project.code} / ${stage.name} / ${file.name}`,
                showExplainerOnDeny: true
            });
            if (!perm.allowed) return;

            const sizeKb = Math.max(1, Math.round(file.size / 1024));
            const today = new Date().toISOString().split('T')[0];

            // Safe LocalStorage handling: inline preview for images <= 260KB; metadata-only fallback for larger files
            if (file.type.startsWith('image/') && file.size <= MAX_INLINE_BYTES) {
                const reader = new FileReader();
                reader.onload = () => {
                    persistStageMutation(
                        (st) => {
                            st.evidence = st.evidence || [];
                            st.evidence.unshift({
                                id: `EVD-${Date.now().toString().slice(-4)}`,
                                name: file.name,
                                type: file.type,
                                sizeKb,
                                uploadedBy: user.name,
                                date: today,
                                dataUrl: reader.result,
                                oversized: false
                            });
                        },
                        `Attached photo evidence "${file.name}" (${sizeKb} KB)`,
                        `${file.name} uploaded to Evidence Vault with preview.`
                    );
                };
                reader.readAsDataURL(file);
            } else {
                const oversized = file.size > MAX_INLINE_BYTES;
                persistStageMutation(
                    (st) => {
                        st.evidence = st.evidence || [];
                        st.evidence.unshift({
                            id: `EVD-${Date.now().toString().slice(-4)}`,
                            name: file.name,
                            type: file.type || 'application/octet-stream',
                            sizeKb,
                            uploadedBy: user.name,
                            date: today,
                            dataUrl: null,
                            oversized
                        });
                    },
                    `Logged evidence file "${file.name}" (${sizeKb} KB)`,
                    oversized
                        ? `${file.name} logged as metadata (file > 260 KB kept out of LocalStorage binary quota).`
                        : `${file.name} attached to Evidence Vault.`
                );
            }
        }

        function submitStageForApproval(project, stage) {
            const perm = window.BuildFlowPermissions.authorizeAction({
                permission: 'create',
                actionName: `Request Stage Clearance (${stage.name})`,
                resource: `${project.code} — ${stage.name}`,
                showExplainerOnDeny: true
            });
            if (!perm.allowed) return;

            const users = window.BuildFlowStore.getUsers();
            const engineer = users.find((u) => u.role === 'Engineer')?.name || 'Rohan Kulkarni';
            const pm = users.find((u) => u.role === 'Project Manager')?.name || 'Ananya Sharma';
            const owner = users.find((u) => u.role === 'Owner')?.name || 'Vikram Deshmukh';

            const isFinal = stage.name === 'Final Inspection' || stage.name === 'Structural Work';
            const chain = [
                { step: 1, role: 'Engineer', approver: engineer, status: 'Pending', timestamp: null, comment: '' },
                { step: 2, role: 'Project Manager', approver: pm, status: 'Waiting', timestamp: null, comment: '' }
            ];
            if (isFinal) {
                chain.push({ step: 3, role: 'Owner', approver: owner, status: 'Waiting', timestamp: null, comment: '' });
            }

            // Supersede any existing in-review clearance for this exact stage
            const approvals = window.BuildFlowStore.getApprovals().map((a) => {
                if (a.type === 'Stage Clearance' && a.resourceId === stage.id && a.status === 'In Review') {
                    return { ...a, status: 'Superseded' };
                }
                return a;
            });

            approvals.unshift({
                id: `APR-${Date.now().toString().slice(-4)}`,
                type: 'Stage Clearance',
                resourceId: stage.id,
                projectId: project.id,
                title: `${project.name} — ${stage.name} Stage Clearance (${stage.progress}%)`,
                submittedBy: user.name,
                submittedAt: new Date().toISOString(),
                status: 'In Review',
                priority: isFinal ? 'Critical' : 'Medium',
                chain
            });
            window.BuildFlowStore.saveApprovals(approvals);

            const notifs = window.BuildFlowStore.getNotifications();
            notifs.unshift({
                id: `NTF-${Date.now().toString().slice(-4)}`,
                type: 'stage',
                severity: 'amber',
                title: `Stage Clearance Requested: ${stage.name}`,
                message: `${user.name} submitted ${project.code} (${stage.name}) for ${chain.length}-tier approval.`,
                targetRoles: ['Owner', 'Project Manager', 'Engineer'],
                timestamp: new Date().toISOString(),
                read: false
            });
            window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));

            persistStageMutation(
                (st) => {
                    st.approvalStatus = 'Pending Approval';
                    st.rejectionReason = '';
                    if (st.status === 'Not Started') st.status = 'In Progress';
                },
                `Submitted ${stage.name} for ${chain.length}-level clearance approval`,
                `${stage.name} routed to Approval Center (${chain.length}-tier chain).`
            );
        }

        function render() {
            const { projects, project, stage } = getActiveContext();
            if (!project || !stage) {
                root.innerHTML = `
          <div class="panel">
            <div class="empty-state">
              <i data-lucide="layers"></i>
              <h4>No Construction Projects Available</h4>
              <p>Create a project first to manage its 7 construction stages and Evidence Vault.</p>
              <a href="projects.html" class="btn btn-primary btn-sm">Open Projects</a>
            </div>
          </div>
        `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            const users = window.BuildFlowStore.getUsers();
            const supervisors = users.filter((u) => ['Site Supervisor', 'Project Manager', 'Engineer'].includes(u.role));
            const today = new Date().toISOString().split('T')[0];
            const isOverdue = stage.status !== 'Completed' && stage.dueDate && stage.dueDate < today;
            const checklist = stage.checklist || [];
            const doneChecks = checklist.filter((c) => c.done).length;
            const evidence = stage.evidence || [];
            const history = stage.history || [];

            root.innerHTML = `
        <!-- Project Picker Toolbar -->
        <section class="toolbar">
          <div class="toolbar__group">
            <label class="mono" style="font-size:0.75rem;color:var(--concrete-500);text-transform:uppercase;">Active Site:</label>
            <select id="stageProjectSelect" class="select-sm" aria-label="Select project">
              ${projects.map((p) => `
                <option value="${p.id}" ${p.id === project.id ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>
              `).join('')}
            </select>
            <a href="project-details.html?id=${encodeURIComponent(project.id)}" class="btn btn-secondary btn-sm">
              <i data-lucide="external-link"></i> Project Overview
            </a>
          </div>
          <div class="toolbar__group">
            <a href="approvals.html" class="btn btn-secondary btn-sm">
              <i data-lucide="git-pull-request"></i> Approval Center
            </a>
            <button type="button" class="btn btn-primary btn-sm" id="requestStageApprovalBtn" ${stage.approvalStatus === 'Pending Approval' ? 'disabled' : ''}>
              <i data-lucide="send"></i>
              ${stage.approvalStatus === 'Pending Approval' ? 'Approval In Review' : 'Request Stage Approval'}
            </button>
          </div>
        </section>

        <!-- 7-Stage Pipeline Selector -->
        <section class="stage-selector-bar" role="tablist" aria-label="7 Construction Stages">
          ${project.stages.map((st, idx) => {
                const tabState = st.approvalStatus === 'Rejected' ? 'stage-tab--rejected'
                    : st.status === 'Completed' ? 'stage-tab--completed'
                        : st.status === 'In Progress' ? 'stage-tab--progress' : '';
                return `
              <button type="button" class="stage-tab ${tabState} ${idx === activeStageIdx ? 'active' : ''}" data-select-stage="${idx}">
                <span class="stage-tab__num">
                  <span>0${idx + 1}</span>
                  <span>${st.approvalStatus === 'Approved' ? '✓' : st.approvalStatus === 'Rejected' ? '!' : ''}</span>
                </span>
                <span class="stage-tab__name">${esc(st.name)}</span>
                <span class="stage-tab__pct">${st.progress}% • ${esc(st.status)}</span>
              </button>
            `;
            }).join('')}
        </section>

        ${stage.rejectionReason ? `
          <div class="notice-box notice-box--red" style="margin-bottom:20px;">
            <i data-lucide="x-octagon"></i>
            <div>
              <strong>Stage Rejected — Rework Required:</strong> ${esc(stage.rejectionReason)}
              <div style="font-size:0.78rem;margin-top:4px;">Complete corrective checklist items, upload proof to the Evidence Vault, and re-submit for clearance.</div>
            </div>
          </div>
        ` : ''}

        <!-- Stage Workspace Split -->
        <section class="stage-workspace">
          <!-- Left Column: Controls, Checklist & Evidence Vault -->
          <div style="display:flex;flex-direction:column;gap:20px;">
            <!-- Stage Status & Supervisor Controls -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <span class="badge badge-neutral mono">STAGE 0${activeStageIdx + 1}</span>
                    <span class="badge ${getStatusBadge(stage.status)}">${esc(stage.status)}</span>
                    <span class="badge ${getApprovalBadge(stage.approvalStatus)}">${esc(stage.approvalStatus)}</span>
                    ${isOverdue ? '<span class="badge badge-red">Overdue</span>' : ''}
                  </div>
                  <h2 style="font-size:1.35rem;">${esc(stage.name)} — ${esc(project.name)}</h2>
                </div>
                <div class="mono" style="text-align:right;">
                  <div style="font-size:1.5rem;font-weight:700;color:var(--forest-900);">${stage.progress}%</div>
                  <div style="font-size:0.7rem;color:var(--concrete-500);">COMPLETION</div>
                </div>
              </div>

              <div class="panel__body">
                <div class="form-grid-2">
                  <div class="form-group">
                    <label class="form-label" for="stageStatusInput">Execution Status</label>
                    <select id="stageStatusInput" class="form-control">
                      ${['Not Started', 'In Progress', 'Completed'].map((st) => `
                        <option value="${st}" ${stage.status === st ? 'selected' : ''}>${st}</option>
                      `).join('')}
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="stageSupervisorInput">Assigned Supervisor</label>
                    <select id="stageSupervisorInput" class="form-control">
                      ${supervisors.map((sup) => `
                        <option value="${sup.id}" ${stage.supervisorId === sup.id ? 'selected' : ''}>${esc(sup.name)} (${esc(sup.role)})</option>
                      `).join('')}
                    </select>
                  </div>
                </div>

                <div class="form-grid-2">
                  <div class="form-group" style="margin-bottom:0;">
                    <label class="form-label" for="stageDueInput">Stage Target Due Date</label>
                    <input type="date" id="stageDueInput" class="form-control mono" value="${esc(stage.dueDate || '')}" />
                  </div>
                  <div class="form-group" style="margin-bottom:0;">
                    <label class="form-label" for="stageProgressInput">
                      <span>Completion Percentage</span>
                      <span class="mono" id="stageProgressReadout">${stage.progress}%</span>
                    </label>
                    <input type="range" id="stageProgressInput" min="0" max="100" step="5" value="${stage.progress}"
                      style="width:100%;height:44px;accent-color:var(--forest-900);cursor:pointer;" />
                  </div>
                </div>
              </div>

              <div class="panel__footer">
                <span class="mono" style="font-size:0.74rem;color:var(--concrete-500);">Changes automatically recalculate Project Health Score</span>
                <button type="button" class="btn btn-primary btn-sm" id="saveStageControlsBtn">
                  <i data-lucide="save"></i> Update Stage
                </button>
              </div>
            </article>

            <!-- Inspection Checklist Panel -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Quality &amp; Safety Inspection Checklist</h3>
                  <p class="panel__subtitle">${doneChecks} of ${checklist.length} verification items completed</p>
                </div>
                <span class="badge badge-forest mono">${checklist.length ? Math.round((doneChecks / checklist.length) * 100) : 0}% Verified</span>
              </div>
              <div class="panel__body">
                <div class="checklist-items">
                  ${checklist.length ? checklist.map((item, idx) => `
                    <div class="checklist-row ${item.done ? 'checklist-row--done' : ''}">
                      <label class="checklist-row__label">
                        <input type="checkbox" data-toggle-check="${idx}" ${item.done ? 'checked' : ''} />
                        <span class="checklist-row__text">${esc(item.label)}</span>
                      </label>
                      <button type="button" class="btn btn-ghost btn-sm" data-remove-check="${idx}" aria-label="Remove item" style="color:var(--concrete-500);">
                        <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                      </button>
                    </div>
                  `).join('') : '<p style="font-size:0.85rem;color:var(--concrete-500);margin-bottom:12px;">No checklist items defined for this stage yet.</p>'}
                </div>

                <form class="add-check-form" id="addChecklistForm">
                  <input type="text" id="newChecklistInput" class="form-control" style="height:38px;" placeholder="Add inspection item (e.g., Concrete slump test log verified)..." />
                  <button type="submit" class="btn btn-secondary btn-sm">
                    <i data-lucide="plus"></i> Add Item
                  </button>
                </form>
              </div>
            </article>

            <!-- Construction Evidence Vault -->
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Construction Evidence Vault (${evidence.length})</h3>
                  <p class="panel__subtitle">Attach inspection photos, lab PDFs, and structural sign-off scans</p>
                </div>
                <span class="badge badge-neutral mono">Max 260KB Inline Preview</span>
              </div>
              <div class="panel__body">
                <div class="vault-upload-box">
                  <input type="file" id="evidenceFileInput" accept="image/*,.pdf,.doc,.docx,.csv,.txt" style="display:none;" />
                  <i data-lucide="upload-cloud" style="width:28px;height:28px;color:var(--forest-800);margin:0 auto 8px;"></i>
                  <div style="font-weight:600;font-size:0.9rem;margin-bottom:4px;">Attach Site Inspection Photo or Certificate</div>
                  <p style="font-size:0.79rem;color:var(--concrete-500);margin-bottom:12px;">Images &le; 260 KB store live thumbnails in LocalStorage; larger files archive safe metadata.</p>
                  <button type="button" class="btn btn-primary btn-sm" id="triggerUploadBtn">
                    <i data-lucide="paperclip"></i> Select File to Upload
                  </button>
                </div>

                ${evidence.length ? `
                  <div class="vault-grid">
                    ${evidence.map((ev, idx) => {
                const isImg = ev.type && ev.type.startsWith('image/');
                return `
                        <div class="evidence-card">
                          <div class="evidence-card__thumb" data-preview-evidence="${idx}">
                            ${isImg && ev.dataUrl
                        ? `<img src="${ev.dataUrl}" alt="${esc(ev.name)}" />`
                        : `<div class="evidence-card__file-icon">
                                   <i data-lucide="${isImg ? 'image' : 'file-text'}" style="width:28px;height:28px;"></i>
                                   <span>${isImg ? 'IMAGE RECORD' : 'DOCUMENT'}</span>
                                 </div>`
                    }
                          </div>
                          <div class="evidence-card__meta">
                            <div class="evidence-card__name" title="${esc(ev.name)}">${esc(ev.name)}</div>
                            <div class="evidence-card__sub">${esc(ev.uploadedBy || 'Supervisor')} • ${esc(ev.date || '—')}</div>
                          </div>
                          <div class="evidence-card__actions">
                            <button type="button" class="btn btn-ghost btn-sm" data-preview-evidence="${idx}">Preview</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-delete-evidence="${idx}" style="color:var(--red-600);" aria-label="Delete evidence">
                              <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                            </button>
                          </div>
                        </div>
                      `;
            }).join('')}
                  </div>
                ` : `
                  <div class="empty-state" style="padding:20px;">
                    <i data-lucide="folder-open"></i>
                    <h4>Vault Empty for ${esc(stage.name)}</h4>
                    <p>Upload site photos or test reports before submitting this stage for engineering approval.</p>
                  </div>
                `}
              </div>
            </article>
          </div>

          <!-- Right Column: Stage History & Approval Readiness -->
          <div style="display:flex;flex-direction:column;gap:20px;">
            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Clearance Readiness Check</h3>
                  <p class="panel__subtitle">Pre-submission verification gates</p>
                </div>
              </div>
              <div class="panel__body">
                <div class="stack-list">
                  <div class="feed-row">
                    <span class="badge ${stage.progress >= 50 ? 'badge-success' : 'badge-amber'}">${stage.progress >= 50 ? 'PASS' : 'LOW'}</span>
                    <div class="feed-row__content">
                      <div class="feed-row__title">Progress Threshold (${stage.progress}%)</div>
                      <div class="feed-row__sub">Recommended 50%+ for mid-stage or 100% for final clearance.</div>
                    </div>
                  </div>
                  <div class="feed-row">
                    <span class="badge ${doneChecks === checklist.length && checklist.length > 0 ? 'badge-success' : 'badge-amber'}">${doneChecks}/${checklist.length}</span>
                    <div class="feed-row__content">
                      <div class="feed-row__title">Checklist Sign-Offs</div>
                      <div class="feed-row__sub">Complete inspection items prior to engineer review.</div>
                    </div>
                  </div>
                  <div class="feed-row">
                    <span class="badge ${evidence.length > 0 ? 'badge-success' : 'badge-amber'}">${evidence.length} FILE</span>
                    <div class="feed-row__content">
                      <div class="feed-row__title">Evidence Vault Proof</div>
                      <div class="feed-row__sub">Attach photographic or lab certification evidence.</div>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            <article class="panel">
              <div class="panel__header">
                <div>
                  <h3 class="panel__title">Stage History Ledger</h3>
                  <p class="panel__subtitle">Chronological execution &amp; review events</p>
                </div>
              </div>
              <div class="panel__body">
                <div class="stage-history-list">
                  ${history.length ? history.map((h) => `
                    <div class="stage-history-item">
                      <div class="stage-history-item__date">${window.BuildFlowApp.formatDate(h.date)}</div>
                      <div>${esc(h.note)}</div>
                    </div>
                  `).join('') : '<p style="font-size:0.84rem;color:var(--concrete-500);">No stage events logged yet.</p>'}
                </div>
              </div>
            </article>
          </div>
        </section>
      `;

            // Bind Project & Stage Selection
            document.getElementById('stageProjectSelect').addEventListener('change', (e) => {
                activeProjectId = e.target.value;
                activeStageIdx = 0;
                render();
            });

            root.querySelectorAll('[data-select-stage]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeStageIdx = Number(btn.getAttribute('data-select-stage'));
                    render();
                });
            });

            // Live range slider readout
            const rangeInput = document.getElementById('stageProgressInput');
            const rangeReadout = document.getElementById('stageProgressReadout');
            rangeInput.addEventListener('input', () => {
                rangeReadout.textContent = `${rangeInput.value}%`;
            });

            // Save Stage Controls
            document.getElementById('saveStageControlsBtn').addEventListener('click', () => {
                const perm = window.BuildFlowPermissions.authorizeAction({
                    permission: 'edit',
                    actionName: `Update Construction Stage (${stage.name})`,
                    resource: `${project.code} / ${stage.name}`,
                    showExplainerOnDeny: true
                });
                if (!perm.allowed) return;

                const newStatus = document.getElementById('stageStatusInput').value;
                const newSup = document.getElementById('stageSupervisorInput').value;
                const newDue = document.getElementById('stageDueInput').value;
                const newProgress = Number(rangeInput.value);

                persistStageMutation(
                    (st) => {
                        st.status = newProgress === 100 ? 'Completed' : (newProgress > 0 && newStatus === 'Not Started' ? 'In Progress' : newStatus);
                        st.progress = st.status === 'Completed' ? 100 : (st.status === 'Not Started' ? 0 : newProgress);
                        st.supervisorId = newSup;
                        st.dueDate = newDue;
                    },
                    `Updated status to "${newStatus}" (${newProgress}% progress)`,
                    `${stage.name} saved (${newProgress}%).`
                );
            });

            // Toggle Checklist Item
            root.querySelectorAll('[data-toggle-check]').forEach((chk) => {
                chk.addEventListener('change', () => {
                    const idx = Number(chk.getAttribute('data-toggle-check'));
                    const perm = window.BuildFlowPermissions.authorizeAction({
                        permission: 'edit',
                        actionName: `Toggle Stage Checklist (${stage.name})`,
                        resource: `${project.code} / ${stage.name}`,
                        showExplainerOnDeny: true
                    });
                    if (!perm.allowed) {
                        chk.checked = !chk.checked;
                        return;
                    }

                    persistStageMutation(
                        (st) => {
                            st.checklist[idx].done = chk.checked;
                            const total = st.checklist.length;
                            const done = st.checklist.filter((c) => c.done).length;
                            if (total > 0 && st.status !== 'Completed') {
                                st.progress = Math.round((done / total) * 100);
                                if (st.progress > 0 && st.status === 'Not Started') st.status = 'In Progress';
                            }
                        },
                        `${chk.checked ? 'Verified' : 'Unchecked'} checklist item: "${stage.checklist[idx].label}"`,
                        ''
                    );
                });
            });

            // Remove Checklist Item
            root.querySelectorAll('[data-remove-check]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.getAttribute('data-remove-check'));
                    const perm = window.BuildFlowPermissions.authorizeAction({
                        permission: 'edit',
                        actionName: `Remove Checklist Item (${stage.name})`,
                        resource: `${project.code} / ${stage.name}`,
                        showExplainerOnDeny: true
                    });
                    if (!perm.allowed) return;

                    const removedLabel = stage.checklist[idx]?.label || 'Item';
                    persistStageMutation(
                        (st) => { st.checklist.splice(idx, 1); },
                        `Removed checklist item: "${removedLabel}"`,
                        'Checklist item removed.'
                    );
                });
            });

            // Add Checklist Item
            document.getElementById('addChecklistForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const input = document.getElementById('newChecklistInput');
                const label = input.value.trim();
                if (!label) return;

                const perm = window.BuildFlowPermissions.authorizeAction({
                    permission: 'edit',
                    actionName: `Add Checklist Item (${stage.name})`,
                    resource: `${project.code} / ${stage.name}`,
                    showExplainerOnDeny: true
                });
                if (!perm.allowed) return;

                persistStageMutation(
                    (st) => {
                        st.checklist = st.checklist || [];
                        st.checklist.push({ label, done: false });
                    },
                    `Added checklist verification: "${label}"`,
                    'Checklist item added.'
                );
            });

            // Evidence Vault Upload & Preview
            const fileInput = document.getElementById('evidenceFileInput');
            document.getElementById('triggerUploadBtn').addEventListener('click', () => fileInput.click());
            fileInput.addEventListener('change', () => {
                if (fileInput.files && fileInput.files[0]) {
                    handleEvidenceUpload(fileInput.files[0], project, stage);
                }
            });

            root.querySelectorAll('[data-preview-evidence]').forEach((el) => {
                el.addEventListener('click', () => {
                    const idx = Number(el.getAttribute('data-preview-evidence'));
                    if (evidence[idx]) openEvidencePreview(evidence[idx]);
                });
            });

            root.querySelectorAll('[data-delete-evidence]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.getAttribute('data-delete-evidence'));
                    const perm = window.BuildFlowPermissions.authorizeAction({
                        permission: 'delete',
                        actionName: `Delete Evidence File (${evidence[idx]?.name || 'file'})`,
                        resource: `${project.code} / ${stage.name}`,
                        showExplainerOnDeny: true
                    });
                    if (!perm.allowed) return;

                    const name = evidence[idx]?.name || 'file';
                    persistStageMutation(
                        (st) => { st.evidence.splice(idx, 1); },
                        `Deleted evidence attachment "${name}"`,
                        `${name} removed from Evidence Vault.`
                    );
                });
            });

            // Request Stage Approval
            document.getElementById('requestStageApprovalBtn').addEventListener('click', () => {
                submitStageForApproval(project, stage);
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initStagesPage);
})();