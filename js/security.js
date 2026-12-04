/* ==========================================================================
   BUILDFLOW — SECURITY CENTER CONTROLLER
   Manages:
   - Temporary Access Passes (start/expiry, auto-expiration, revocation)
   - Emergency Access Protocol (mandatory reason, limited duration, audit)
   - Permission Conflict Radar overview
   - Chronological Security Incident Timeline + CSV Export
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    function syncEmergencyProtocols() {
        const logs = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.EMERGENCY_LOGS, []);
        const now = Date.now();
        let changed = false;

        logs.forEach((entry) => {
            if (entry.status === 'Active' && new Date(entry.expiryTime).getTime() <= now) {
                entry.status = 'Expired';
                entry.activityHistory = entry.activityHistory || [];
                entry.activityHistory.unshift({
                    timestamp: new Date().toISOString(),
                    actor: 'System Watchdog',
                    note: 'Emergency access duration elapsed; privileges automatically terminated.'
                });
                changed = true;
            }
        });

        if (changed) {
            window.BuildFlowStore.set(window.BuildFlowStore.KEYS.EMERGENCY_LOGS, logs);
        }
        return logs;
    }

    function buildSecurityIncidents() {
        const auditLogs = window.BuildFlowStore.getAuditLogs();
        const permHistory = window.BuildFlowStore.get(window.BuildFlowStore.KEYS.PERM_HISTORY, []);
        const emergencyLogs = syncEmergencyProtocols();
        const tempPasses = window.BuildFlowPermissions.syncTempPasses();
        const incidents = [];

        // 1. Denied Access Attempts
        auditLogs.filter((l) => l.decision === 'DENY').forEach((l) => {
            incidents.push({
                id: l.id,
                timestamp: l.timestamp,
                category: 'Denied Action',
                severity: 'red',
                actor: `${l.user} (${l.role})`,
                title: `Access Refused: ${l.action}`,
                detail: `Resource: ${l.resource} • Permission checked: ${l.permissionChecked} — ${l.explanation}`
            });
        });

        // 2. Emergency Access Activations
        emergencyLogs.forEach((e) => {
            incidents.push({
                id: e.id,
                timestamp: e.startTime,
                category: 'Emergency Protocol',
                severity: 'red',
                actor: `${e.userName} (${e.userRole})`,
                title: `Emergency Access (${e.status}) — ${e.durationMinutes} min window`,
                detail: `Reason: ${e.reason} • Approval: ${e.approvalStatus}`
            });
        });

        // 3. Permission Matrix Changes
        permHistory.forEach((h) => {
            incidents.push({
                id: h.id,
                timestamp: h.timestamp,
                category: 'Permission Change',
                severity: 'amber',
                actor: h.changedBy,
                title: `RBAC Policy Modified: ${h.role} (${h.permission})`,
                detail: h.permission === 'baseline_reset'
                    ? h.note
                    : `Changed ${h.previousValue ? 'ALLOW' : 'DENY'} → ${h.newValue ? 'ALLOW' : 'DENY'}. ${h.note}`
            });
        });

        // 4. Temporary Access Passes
        tempPasses.forEach((p) => {
            incidents.push({
                id: p.id,
                timestamp: p.startTime,
                category: 'Temporary Pass',
                severity: p.status === 'Active' ? 'amber' : 'forest',
                actor: `${p.grantedBy} → ${p.userName}`,
                title: `Temporary Elevation (${p.status}): [${(p.permissions || []).join(', ')}]`,
                detail: `Reason: ${p.reason} • Expires: ${window.BuildFlowApp.formatDateTime(p.expiryTime)}`
            });
        });

        return incidents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }

    function initSecurityPage() {
        const root = document.getElementById('securityPageRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'security',
            pageTitle: 'Security Center & Incident Timeline',
            breadcrumb: 'Access & Security / Security Center'
        });
        if (!user) return;

        if (!window.BuildFlowPermissions.hasPermission('view_audit_logs', user)) {
            window.BuildFlowPermissions.renderAccessDenied('#securityPageRoot', 'view_audit_logs', 'Security Center');
            return;
        }

        let incidentFilter = 'ALL';

        /* ----------------------------------------------------------------------
           GRANT TEMPORARY ACCESS PASS MODAL
           ---------------------------------------------------------------------- */
        function openGrantTempPassModal() {
            const permCheck = window.BuildFlowPermissions.authorizeAction({
                permission: 'manage_permissions',
                actionName: 'Issue Temporary Access Pass',
                resource: 'Security Center / Elevation Engine',
                showExplainerOnDeny: true
            });
            if (!permCheck.allowed) return;

            const users = window.BuildFlowStore.getUsers().filter((u) => u.role !== 'Owner');
            const selectablePerms = window.BuildFlowStore.PERMISSION_LIST.filter((p) => p.key !== 'view');

            const nowLocal = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            const toLocalInput = (dt) =>
                `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
            const defaultStart = toLocalInput(nowLocal);
            const defaultEnd = toLocalInput(new Date(nowLocal.getTime() + 4 * 3600000));

            window.BuildFlowApp.openModal({
                title: 'Grant Temporary Access Pass',
                size: 'lg',
                bodyHtml: `
          <form id="tempPassForm" novalidate>
            <div class="form-group">
              <label class="form-label" for="tpUserSelect">Recipient User *</label>
              <select id="tpUserSelect" class="form-control">
                ${users.map((u) => `<option value="${u.id}">${esc(u.name)} — ${esc(u.role)} (${esc(u.department)})</option>`).join('')}
              </select>
            </div>

            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label" for="tpStart">Start Time *</label>
                <input type="datetime-local" id="tpStart" class="form-control mono" value="${defaultStart}" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="tpExpiry">Expiry Time *</label>
                <input type="datetime-local" id="tpExpiry" class="form-control mono" value="${defaultEnd}" required />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Temporary Permissions to Grant *</label>
              <div class="perm-checkbox-grid">
                ${selectablePerms.map((p) => `
                  <label class="perm-checkbox-item">
                    <input type="checkbox" name="tpPerms" value="${esc(p.key)}" />
                    <div>
                      <div style="font-weight:600;">${esc(p.label)}</div>
                      <div class="mono" style="font-size:0.68rem;color:var(--concrete-500);">${esc(p.key)}</div>
                    </div>
                  </label>
                `).join('')}
              </div>
              <span class="form-error" id="tpPermsErr"></span>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="tpReason">Mandatory Business Justification *</label>
              <textarea id="tpReason" class="form-textarea" placeholder="e.g., Covering concrete pour sign-off while Structural Engineer is at Gandhinagar site..."></textarea>
              <span class="form-error" id="tpReasonErr"></span>
            </div>
          </form>
        `,
                footerHtml: `
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-primary btn-sm" id="confirmGrantPassBtn">
            <i data-lucide="key-round"></i> Issue Temporary Pass
          </button>
        `
            });

            document.getElementById('confirmGrantPassBtn').addEventListener('click', () => {
                const userId = document.getElementById('tpUserSelect').value;
                const startVal = document.getElementById('tpStart').value;
                const expiryVal = document.getElementById('tpExpiry').value;
                const selected = Array.from(document.querySelectorAll('input[name="tpPerms"]:checked')).map((el) => el.value);
                const reason = document.getElementById('tpReason').value.trim();

                const permsErr = document.getElementById('tpPermsErr');
                const reasonErr = document.getElementById('tpReasonErr');
                let valid = true;

                if (!selected.length) {
                    permsErr.textContent = 'Select at least one permission to grant.';
                    permsErr.classList.add('visible');
                    valid = false;
                } else {
                    permsErr.classList.remove('visible');
                }

                if (reason.length < 8) {
                    reasonErr.textContent = 'Provide a clear operational justification (min 8 characters).';
                    reasonErr.classList.add('visible');
                    valid = false;
                } else {
                    reasonErr.classList.remove('visible');
                }

                const startDate = new Date(startVal);
                const expiryDate = new Date(expiryVal);
                if (Number.isNaN(startDate.getTime()) || Number.isNaN(expiryDate.getTime()) || expiryDate <= startDate) {
                    window.BuildFlowAuth.showToast('Invalid Time Window', 'Expiry time must be strictly after Start time.', 'red');
                    valid = false;
                }
                if (!valid) return;

                const recipient = window.BuildFlowStore.getUsers().find((u) => u.id === userId);
                const passes = window.BuildFlowPermissions.syncTempPasses();
                const isAlreadyExpired = expiryDate.getTime() <= Date.now();

                const newPass = {
                    id: `TMP-${Date.now().toString().slice(-4)}`,
                    userId,
                    userName: recipient ? recipient.name : userId,
                    grantedBy: user.name,
                    permissions: selected,
                    reason,
                    startTime: startDate.toISOString(),
                    expiryTime: expiryDate.toISOString(),
                    status: isAlreadyExpired ? 'Expired' : 'Active'
                };

                passes.unshift(newPass);
                window.BuildFlowStore.saveTempPasses(passes);

                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: `Grant Temporary Access Pass (${newPass.id})`,
                    resource: `${newPass.userName} [${selected.join(', ')}]`,
                    permissionChecked: 'manage_permissions',
                    decision: 'ALLOW',
                    explanation: `Issued temporary elevation until ${window.BuildFlowApp.formatDateTime(newPass.expiryTime)}. Reason: ${reason}`
                });

                const notifs = window.BuildFlowStore.getNotifications();
                notifs.unshift({
                    id: `NTF-${Date.now().toString().slice(-4)}`,
                    type: 'permission',
                    severity: 'amber',
                    title: `Temporary Access Pass Issued (${newPass.id})`,
                    message: `${user.name} granted [${selected.join(', ')}] to ${newPass.userName} until ${window.BuildFlowApp.formatDateTime(newPass.expiryTime)}.`,
                    targetRoles: ['Owner', 'Project Manager', 'Auditor', recipient ? recipient.role : 'Site Supervisor'],
                    timestamp: new Date().toISOString(),
                    read: false
                });
                window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));

                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast('Temporary Pass Active', `${newPass.userName} elevated for [${selected.join(', ')}].`, 'success');
                render();
            });
        }

        /* ----------------------------------------------------------------------
           EMERGENCY ACCESS PROTOCOL MODAL
           ---------------------------------------------------------------------- */
        function openEmergencyProtocolModal() {
            const users = window.BuildFlowStore.getUsers();
            const canAutoApprove = user.role === 'Owner' || window.BuildFlowPermissions.hasPermission('manage_permissions', user);

            window.BuildFlowApp.openModal({
                title: 'Activate Emergency Access Protocol (Break-Glass)',
                size: 'lg',
                bodyHtml: `
          <div class="notice-box notice-box--red" style="margin-bottom:16px;">
            <i data-lucide="siren"></i>
            <div>
              <strong>High-Visibility Audit Event:</strong> Emergency Access grants time-limited elevated privileges (<code>create</code>, <code>edit</code>, <code>approve</code>, <code>view_audit_logs</code>) for urgent structural or safety incidents. Every activation is permanently recorded in the Security Incident Timeline.
            </div>
          </div>

          <form id="emergencyForm" novalidate>
            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label" for="emgUserSelect">Authorized Responder</label>
                <select id="emgUserSelect" class="form-control">
                  ${users.map((u) => `<option value="${u.id}" ${u.id === user.id ? 'selected' : ''}>${esc(u.name)} (${esc(u.role)})</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="emgDuration">Limited Access Duration *</label>
                <select id="emgDuration" class="form-control">
                  <option value="15">15 Minutes (Immediate Fix)</option>
                  <option value="30" selected>30 Minutes (Site Emergency)</option>
                  <option value="60">60 Minutes (Critical Hold)</option>
                  <option value="120">120 Minutes (Maximum Window)</option>
                </select>
              </div>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="emgReason">Mandatory Emergency Justification *</label>
              <textarea id="emgReason" class="form-textarea" placeholder="Describe the safety incident, structural stabilization need, or urgent approval deadlock requiring break-glass access..."></textarea>
              <span class="form-error" id="emgReasonErr"></span>
            </div>
          </form>
        `,
                footerHtml: `
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-danger btn-sm" id="confirmEmergencyBtn">
            <i data-lucide="siren"></i>
            ${canAutoApprove ? 'Activate Emergency Override' : 'Submit Emergency Request'}
          </button>
        `
            });

            document.getElementById('confirmEmergencyBtn').addEventListener('click', () => {
                const responderId = document.getElementById('emgUserSelect').value;
                const durationMinutes = Number(document.getElementById('emgDuration').value) || 30;
                const reason = document.getElementById('emgReason').value.trim();
                const errEl = document.getElementById('emgReasonErr');

                if (reason.length < 12) {
                    errEl.textContent = 'Mandatory emergency justification must be at least 12 characters.';
                    errEl.classList.add('visible');
                    return;
                }

                const responder = users.find((u) => u.id === responderId) || user;
                const now = new Date();
                const expiry = new Date(now.getTime() + durationMinutes * 60000);
                const logs = syncEmergencyProtocols();

                const entry = {
                    id: `EMG-${Date.now().toString().slice(-4)}`,
                    userId: responder.id,
                    userName: responder.name,
                    userRole: responder.role,
                    requestedBy: user.name,
                    durationMinutes,
                    reason,
                    startTime: now.toISOString(),
                    expiryTime: expiry.toISOString(),
                    approvalStatus: canAutoApprove ? 'Approved' : 'Pending Owner Approval',
                    status: canAutoApprove ? 'Active' : 'Pending Approval',
                    activityHistory: [
                        {
                            timestamp: now.toISOString(),
                            actor: user.name,
                            note: canAutoApprove
                                ? `Activated ${durationMinutes}-minute break-glass override for ${responder.name}.`
                                : `Requested ${durationMinutes}-minute emergency access for ${responder.name}; awaiting Owner approval.`
                        }
                    ]
                };

                logs.unshift(entry);
                window.BuildFlowStore.set(window.BuildFlowStore.KEYS.EMERGENCY_LOGS, logs);

                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: `Emergency Access Protocol (${entry.id})`,
                    resource: `${responder.name} (${durationMinutes} min)`,
                    permissionChecked: 'emergency_protocol',
                    decision: 'ALLOW',
                    explanation: `Status: ${entry.status}. Reason: ${reason}`
                });

                const notifs = window.BuildFlowStore.getNotifications();
                notifs.unshift({
                    id: `NTF-${Date.now().toString().slice(-4)}`,
                    type: 'security',
                    severity: 'red',
                    title: `Emergency Access Protocol ${canAutoApprove ? 'Activated' : 'Requested'} (${entry.id})`,
                    message: `${user.name} triggered ${durationMinutes}m break-glass access for ${responder.name}: "${reason.slice(0, 80)}"`,
                    targetRoles: ['Owner', 'Project Manager', 'Auditor'],
                    timestamp: now.toISOString(),
                    read: false
                });
                window.BuildFlowStore.saveNotifications(notifs.slice(0, 100));

                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast(
                    canAutoApprove ? 'Emergency Protocol Active' : 'Emergency Request Logged',
                    canAutoApprove
                        ? `${responder.name} granted ${durationMinutes}-minute emergency override.`
                        : 'Owner review required before elevation activates.',
                    'red'
                );
                render();
            });
        }

        function render() {
            const passes = window.BuildFlowPermissions.syncTempPasses();
            const emergencyLogs = syncEmergencyProtocols();
            const conflicts = window.BuildFlowPermissions.detectPermissionConflicts();
            const allIncidents = buildSecurityIncidents();
            const filteredIncidents = incidentFilter === 'ALL'
                ? allIncidents
                : allIncidents.filter((i) => i.category === incidentFilter);

            const activePasses = passes.filter((p) => p.status === 'Active');
            const activeEmergency = emergencyLogs.filter((e) => e.status === 'Active');
            const deniedTotal = window.BuildFlowStore.getAuditLogs().filter((l) => l.decision === 'DENY').length;

            root.innerHTML = `
        <!-- Security Posture KPIs -->
        <section class="sec-kpi-strip">
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Blocked Actions</span>
              <span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="shield-x"></i></span>
            </div>
            <div class="kpi-card__value">${String(deniedTotal).padStart(2, '0')}</div>
            <div class="kpi-card__meta">Refused RBAC attempts logged</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Active Temp Passes</span>
              <span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="clock-alert"></i></span>
            </div>
            <div class="kpi-card__value">${String(activePasses.length).padStart(2, '0')}</div>
            <div class="kpi-card__meta">${passes.length} total passes tracked</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Emergency Overrides</span>
              <span class="kpi-card__icon ${activeEmergency.length ? 'kpi-card__icon--red' : ''}"><i data-lucide="siren"></i></span>
            </div>
            <div class="kpi-card__value">${String(activeEmergency.length).padStart(2, '0')}</div>
            <div class="kpi-card__meta">${emergencyLogs.length} historical break-glass logs</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Conflict Radar</span>
              <span class="kpi-card__icon ${conflicts.length ? 'kpi-card__icon--red' : ''}"><i data-lucide="radar"></i></span>
            </div>
            <div class="kpi-card__value">${String(conflicts.length).padStart(2, '0')}</div>
            <div class="kpi-card__meta">${conflicts.length ? 'Review in Permissions' : 'Least-privilege healthy'}</div>
          </article>
        </section>

        <!-- Emergency Access Protocol Command Strip -->
        <section class="emergency-banner">
          <div>
            <h2 class="emergency-banner__title">
              <i data-lucide="siren" style="color:#f87171;width:20px;height:20px;"></i>
              Emergency Access Protocol (Break-Glass Authorization)
            </h2>
            <p class="emergency-banner__desc">
              For urgent structural safety holds or unreachable approvers, trigger a time-boxed emergency authorization with mandatory justification, automatic expiry, and full audit attribution.
            </p>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-danger btn-sm" id="openEmergencyBtn">
              <i data-lucide="siren"></i> Trigger Emergency Access
            </button>
            <button type="button" class="btn btn-amber btn-sm" id="openTempPassBtn">
              <i data-lucide="key-round"></i> Issue Temporary Pass
            </button>
          </div>
        </section>

        <!-- Temporary Access Passes & Emergency Protocol Logs -->
        <section class="dashboard-grid dashboard-grid--equal" style="margin-bottom:22px;">
          <!-- Temporary Access Passes -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Temporary Access Passes (${passes.length})</h3>
                <p class="panel__subtitle">Expired passes automatically transition to Inactive</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="grantPassPanelBtn">
                <i data-lucide="plus"></i> Grant Pass
              </button>
            </div>
            <div class="panel__body">
              ${passes.length ? `
                <div class="pass-list">
                  ${passes.map((p) => {
                const cls = p.status === 'Active' ? 'pass-card--active' : 'pass-card--expired';
                const badgeCls = p.status === 'Active' ? 'badge-amber' : p.status === 'Revoked' ? 'badge-red' : 'badge-neutral';
                return `
                      <div class="pass-card ${cls}">
                        <div class="pass-card__top">
                          <div>
                            <div style="font-weight:600;font-size:0.92rem;">${esc(p.userName)} <span class="mono" style="font-size:0.74rem;color:var(--concrete-500);">(${esc(p.id)})</span></div>
                            <div style="font-size:0.81rem;color:var(--concrete-700);margin-top:2px;">${esc(p.reason)}</div>
                          </div>
                          <span class="badge ${badgeCls}">${esc(p.status)}</span>
                        </div>
                        <div class="pass-perms-row">
                          ${(p.permissions || []).map((pk) => `<span class="badge badge-forest mono">${esc(pk)}</span>`).join('')}
                        </div>
                        <div class="pass-card__meta">
                          <span>Granted by: ${esc(p.grantedBy)}</span>
                          <span>Start: ${window.BuildFlowApp.formatDateTime(p.startTime)}</span>
                          <span>Expires: ${window.BuildFlowApp.formatDateTime(p.expiryTime)}</span>
                        </div>
                        ${p.status === 'Active' ? `
                          <div style="display:flex;justify-content:flex-end;">
                            <button type="button" class="btn btn-danger btn-sm" data-revoke-pass="${esc(p.id)}">
                              <i data-lucide="ban"></i> Revoke Immediately
                            </button>
                          </div>
                        ` : ''}
                      </div>
                    `;
            }).join('')}
                </div>
              ` : `
                <div class="empty-state">
                  <i data-lucide="clock"></i>
                  <h4>No Temporary Passes Issued</h4>
                  <p>Grant time-limited permission elevation for weekend inspections or temporary coverage.</p>
                </div>
              `}
            </div>
          </article>

          <!-- Emergency Access Activity Log -->
          <article class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Emergency Access Protocol Log (${emergencyLogs.length})</h3>
                <p class="panel__subtitle">Approval status, active countdown windows & activity history</p>
              </div>
            </div>
            <div class="panel__body">
              ${emergencyLogs.length ? `
                <div class="pass-list">
                  ${emergencyLogs.map((e) => {
                const isAct = e.status === 'Active';
                const isPend = e.status === 'Pending Approval';
                const badgeCls = isAct ? 'badge-red' : isPend ? 'badge-amber' : 'badge-neutral';
                return `
                      <div class="pass-card ${isAct ? 'pass-card--emergency-active' : 'pass-card--expired'}">
                        <div class="pass-card__top">
                          <div>
                            <div style="font-weight:600;font-size:0.92rem;">${esc(e.userName)} (${esc(e.userRole)}) • <span class="mono" style="font-size:0.74rem;">${esc(e.id)}</span></div>
                            <div style="font-size:0.81rem;color:var(--concrete-700);margin-top:2px;"><strong>Reason:</strong> ${esc(e.reason)}</div>
                          </div>
                          <span class="badge ${badgeCls}">${esc(e.status)}</span>
                        </div>
                        <div class="pass-card__meta">
                          <span>Duration: ${e.durationMinutes} min</span>
                          <span>Approval: ${esc(e.approvalStatus)}</span>
                          <span>Expires: ${window.BuildFlowApp.formatDateTime(e.expiryTime)}</span>
                        </div>
                        <div style="font-size:0.78rem;color:var(--concrete-700);border-top:1px solid rgba(23,27,24,0.08);padding-top:8px;">
                          <strong>Activity History:</strong>
                          ${(e.activityHistory || []).map((act) => `
                            <div style="margin-top:3px;">
                              <span class="mono" style="font-size:0.7rem;color:var(--concrete-500);">${window.BuildFlowApp.formatDateTime(act.timestamp)}</span>
                              — ${esc(act.actor)}: ${esc(act.note)}
                            </div>
                          `).join('')}
                        </div>
                        <div style="display:flex;justify-content:flex-end;gap:8px;">
                          ${isPend ? `
                            <button type="button" class="btn btn-primary btn-sm" data-approve-emg="${esc(e.id)}">
                              <i data-lucide="check"></i> Approve & Activate
                            </button>
                          ` : ''}
                          ${isAct || isPend ? `
                            <button type="button" class="btn btn-danger btn-sm" data-revoke-emg="${esc(e.id)}">
                              <i data-lucide="shield-off"></i> Terminate Override
                            </button>
                          ` : ''}
                        </div>
                      </div>
                    `;
            }).join('')}
                </div>
              ` : `
                <div class="empty-state">
                  <i data-lucide="shield-check"></i>
                  <h4>No Emergency Overrides Recorded</h4>
                  <p>Use "Trigger Emergency Access" above to test the audited break-glass workflow.</p>
                </div>
              `}
            </div>
          </article>
        </section>

        <!-- Security Incident Timeline -->
        <section class="panel" style="margin-bottom:20px;">
          <div class="panel__header">
            <div>
              <h3 class="panel__title">Security Incident Timeline (${filteredIncidents.length})</h3>
              <p class="panel__subtitle">Chronological stream of denied actions, emergency overrides, temporary passes & RBAC edits</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <select id="incidentCategoryFilter" class="select-sm" aria-label="Filter incident category">
                <option value="ALL" ${incidentFilter === 'ALL' ? 'selected' : ''}>All Security Events</option>
                <option value="Denied Action" ${incidentFilter === 'Denied Action' ? 'selected' : ''}>Denied Actions</option>
                <option value="Emergency Protocol" ${incidentFilter === 'Emergency Protocol' ? 'selected' : ''}>Emergency Protocol</option>
                <option value="Permission Change" ${incidentFilter === 'Permission Change' ? 'selected' : ''}>Permission Changes</option>
                <option value="Temporary Pass" ${incidentFilter === 'Temporary Pass' ? 'selected' : ''}>Temporary Passes</option>
              </select>
              <button type="button" class="btn btn-secondary btn-sm" id="exportIncidentsCsvBtn">
                <i data-lucide="download"></i> Export Security Incidents CSV
              </button>
            </div>
          </div>
          <div class="panel__body">
            ${filteredIncidents.length ? `
              <div class="incident-timeline">
                ${filteredIncidents.slice(0, 30).map((inc) => `
                  <div class="incident-node">
                    <span class="incident-node__dot incident-node__dot--${inc.severity}"></span>
                    <div class="incident-node__top">
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span class="badge ${inc.severity === 'red' ? 'badge-red' : inc.severity === 'amber' ? 'badge-amber' : 'badge-forest'}">${esc(inc.category)}</span>
                        <strong style="font-size:0.9rem;">${esc(inc.title)}</strong>
                      </div>
                      <span class="mono" style="font-size:0.72rem;color:var(--concrete-500);">${window.BuildFlowApp.formatDateTime(inc.timestamp)}</span>
                    </div>
                    <div style="font-size:0.82rem;color:var(--concrete-700);">${esc(inc.detail)}</div>
                    <div class="mono" style="font-size:0.72rem;color:var(--concrete-500);">Actor: ${esc(inc.actor)} • Ref: ${esc(inc.id)}</div>
                  </div>
                `).join('')}
              </div>
            ` : `
              <div class="empty-state">
                <i data-lucide="shield-check"></i>
                <h4>No Matching Security Incidents</h4>
                <p>No events found for the selected filter category.</p>
              </div>
            `}
          </div>
        </section>

        <!-- Client-Side Security Disclaimer -->
        <div class="notice-box notice-box--amber">
          <i data-lucide="alert-triangle"></i>
          <div>
            <strong>Frontend Demonstration Security Disclosure:</strong> All RBAC enforcement, temporary elevation passes, emergency protocols, and incident timelines run locally inside browser <code>LocalStorage</code>. Client-side access controls demonstrate product architecture and governance workflows—they are not production security and require server-side enforcement in live deployments.
          </div>
        </div>
      `;

            // Bind Actions
            document.getElementById('openTempPassBtn').addEventListener('click', openGrantTempPassModal);
            document.getElementById('grantPassPanelBtn').addEventListener('click', openGrantTempPassModal);
            document.getElementById('openEmergencyBtn').addEventListener('click', openEmergencyProtocolModal);

            document.getElementById('incidentCategoryFilter').addEventListener('change', (e) => {
                incidentFilter = e.target.value;
                render();
            });

            root.querySelectorAll('[data-revoke-pass]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const permCheck = window.BuildFlowPermissions.authorizeAction({
                        permission: 'manage_permissions',
                        actionName: `Revoke Temporary Access Pass (${btn.getAttribute('data-revoke-pass')})`,
                        resource: 'Temporary Elevation Engine',
                        showExplainerOnDeny: true
                    });
                    if (!permCheck.allowed) return;

                    const id = btn.getAttribute('data-revoke-pass');
                    const all = window.BuildFlowStore.getTempPasses();
                    const target = all.find((p) => p.id === id);
                    if (target) {
                        target.status = 'Revoked';
                        window.BuildFlowStore.saveTempPasses(all);
                        window.BuildFlowAuth.showToast('Pass Revoked', `Temporary pass ${id} terminated immediately.`, 'amber');
                        render();
                    }
                });
            });

            root.querySelectorAll('[data-approve-emg]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const permCheck = window.BuildFlowPermissions.authorizeAction({
                        permission: 'manage_permissions',
                        actionName: `Approve Emergency Protocol (${btn.getAttribute('data-approve-emg')})`,
                        resource: 'Break-Glass Authorization',
                        showExplainerOnDeny: true
                    });
                    if (!permCheck.allowed) return;

                    const id = btn.getAttribute('data-approve-emg');
                    const all = syncEmergencyProtocols();
                    const target = all.find((e) => e.id === id);
                    if (target) {
                        const now = new Date();
                        target.status = 'Active';
                        target.approvalStatus = `Approved by ${user.name}`;
                        target.startTime = now.toISOString();
                        target.expiryTime = new Date(now.getTime() + target.durationMinutes * 60000).toISOString();
                        target.activityHistory.unshift({
                            timestamp: now.toISOString(),
                            actor: user.name,
                            note: `Approved and activated ${target.durationMinutes}-minute break-glass window.`
                        });
                        window.BuildFlowStore.set(window.BuildFlowStore.KEYS.EMERGENCY_LOGS, all);
                        window.BuildFlowAuth.showToast('Emergency Access Approved', `${target.userName} now holds active override.`, 'red');
                        render();
                    }
                });
            });

            root.querySelectorAll('[data-revoke-emg]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const permCheck = window.BuildFlowPermissions.authorizeAction({
                        permission: 'manage_permissions',
                        actionName: `Terminate Emergency Override (${btn.getAttribute('data-revoke-emg')})`,
                        resource: 'Break-Glass Authorization',
                        showExplainerOnDeny: true
                    });
                    if (!permCheck.allowed) return;

                    const id = btn.getAttribute('data-revoke-emg');
                    const all = syncEmergencyProtocols();
                    const target = all.find((e) => e.id === id);
                    if (target) {
                        target.status = 'Revoked';
                        target.activityHistory.unshift({
                            timestamp: new Date().toISOString(),
                            actor: user.name,
                            note: 'Manually terminated emergency access override.'
                        });
                        window.BuildFlowStore.set(window.BuildFlowStore.KEYS.EMERGENCY_LOGS, all);
                        window.BuildFlowAuth.showToast('Override Terminated', `Emergency access ${id} revoked.`, 'forest');
                        render();
                    }
                });
            });

            document.getElementById('exportIncidentsCsvBtn').addEventListener('click', () => {
                const rows = filteredIncidents.map((i) => [
                    i.id, i.timestamp, i.category, i.severity.toUpperCase(), i.actor, i.title, i.detail
                ]);
                window.BuildFlowApp.exportCSV(
                    `buildflow-security-incidents-${new Date().toISOString().split('T')[0]}.csv`,
                    ['Incident Ref', 'Timestamp', 'Category', 'Severity', 'Actor', 'Title', 'Details'],
                    rows
                );
                window.BuildFlowStore.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: 'Export Security Incidents Report (CSV)',
                    resource: `${rows.length} Security Events`,
                    permissionChecked: 'view_audit_logs',
                    decision: 'ALLOW',
                    explanation: 'Downloaded chronological security incident timeline in CSV format.'
                });
                window.BuildFlowAuth.showToast('Security Report Exported', `Exported ${rows.length} security incident records.`, 'forest');
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initSecurityPage);
})();