/* ==========================================================================
   BUILDFLOW — CENTRALIZED PERMISSION ENGINE
   Supports:
   - Role-Permission Matrix Evaluation
   - Temporary Access Pass Automatic Expiry & Elevation
   - Emergency Access Override Evaluation
   - Permission Explainer Modal & Last-Decision Store
   - Permission Conflict Radar
   - Approval Bottleneck Detector
   ========================================================================== */

(function (global) {
    'use strict';

    const LAST_EXPLAIN_KEY = 'bf_last_permission_explanation';

    /* ------------------------------------------------------------------------
       SYNC & CHECK ACTIVE TEMPORARY ACCESS PASSES
       ------------------------------------------------------------------------ */
    function syncTempPasses() {
        const passes = global.BuildFlowStore.getTempPasses();
        const now = Date.now();
        let dirty = false;

        passes.forEach((pass) => {
            const exp = new Date(pass.expiryTime).getTime();
            if (pass.status === 'Active' && exp <= now) {
                pass.status = 'Expired';
                dirty = true;
            }
        });

        if (dirty) {
            global.BuildFlowStore.saveTempPasses(passes);
        }
        return passes;
    }

    function getActiveTempPassesForUser(userId) {
        const passes = syncTempPasses();
        const now = Date.now();
        return passes.filter((p) => {
            const start = new Date(p.startTime).getTime();
            const exp = new Date(p.expiryTime).getTime();
            return p.userId === userId && p.status === 'Active' && start <= now && exp > now;
        });
    }

    function getActiveEmergencyOverride(userId) {
        const logs = global.BuildFlowStore.get(global.BuildFlowStore.KEYS.EMERGENCY_LOGS, []);
        const now = Date.now();
        return logs.find(
            (entry) =>
                entry.userId === userId &&
                entry.status === 'Active' &&
                new Date(entry.expiryTime).getTime() > now
        ) || null;
    }

    /* ------------------------------------------------------------------------
       CORE PERMISSION EVALUATION (PURE CHECK)
       ------------------------------------------------------------------------ */
    function evaluatePermission(user, permissionKey) {
        if (!user) {
            return {
                allowed: false,
                source: 'Unauthenticated',
                reason: 'No authenticated user session found.'
            };
        }

        const matrix = global.BuildFlowStore.getPermissions();
        const rolePerms = matrix[user.role] || {};

        // 1. Standard RBAC Matrix
        if (rolePerms[permissionKey] === true) {
            return {
                allowed: true,
                source: `Role Matrix (${user.role})`,
                reason: `Role "${user.role}" explicitly holds the "${permissionKey}" permission in the workspace RBAC policy.`
            };
        }

        // 2. Temporary Access Pass Elevation
        const activePasses = getActiveTempPassesForUser(user.id);
        const matchingPass = activePasses.find((p) => Array.isArray(p.permissions) && p.permissions.includes(permissionKey));
        if (matchingPass) {
            return {
                allowed: true,
                source: `Temporary Access Pass (${matchingPass.id})`,
                reason: `Elevated via active Temporary Access Pass granted by ${matchingPass.grantedBy} until ${new Date(matchingPass.expiryTime).toLocaleString()}. Reason: ${matchingPass.reason}`
            };
        }

        // 3. Emergency Access Protocol Override
        const emergency = getActiveEmergencyOverride(user.id);
        if (emergency && ['approve', 'edit', 'view_audit_logs', 'create'].includes(permissionKey)) {
            return {
                allowed: true,
                source: `Emergency Protocol (${emergency.id})`,
                reason: `Authorized under active Emergency Access Protocol until ${new Date(emergency.expiryTime).toLocaleTimeString()}. Reason: ${emergency.reason}`
            };
        }

        return {
            allowed: false,
            source: `Role Matrix (${user.role})`,
            reason: `Role "${user.role}" is NOT granted "${permissionKey}" in the active permission matrix, and no active Temporary Pass or Emergency Override covers this action.`
        };
    }

    function hasPermission(permissionKey, user = null) {
        const activeUser = user || global.BuildFlowAuth.getCurrentUser();
        return evaluatePermission(activeUser, permissionKey).allowed;
    }

    /* ------------------------------------------------------------------------
       ENFORCE ACTION + RECORD AUDIT + TRIGGER PERMISSION EXPLAINER
       ------------------------------------------------------------------------ */
    function authorizeAction({ permission, actionName, resource, showExplainerOnAllow = false, showExplainerOnDeny = true }) {
        const user = global.BuildFlowAuth.getCurrentUser();
        const result = evaluatePermission(user, permission);

        const explanationRecord = {
            timestamp: new Date().toISOString(),
            user: user ? user.name : 'Anonymous',
            role: user ? user.role : 'Guest',
            action: actionName,
            resource: resource || 'Workspace Resource',
            permissionChecked: permission,
            decision: result.allowed ? 'ALLOW' : 'DENY',
            source: result.source,
            explanation: result.reason
        };

        sessionStorage.setItem(LAST_EXPLAIN_KEY, JSON.stringify(explanationRecord));

        // Write immutable audit record
        global.BuildFlowStore.appendAuditLog({
            user: explanationRecord.user,
            role: explanationRecord.role,
            action: explanationRecord.action,
            resource: explanationRecord.resource,
            permissionChecked: explanationRecord.permissionChecked,
            decision: explanationRecord.decision,
            explanation: explanationRecord.explanation
        });

        // If denied, also raise security notification for admins
        if (!result.allowed && user) {
            const settings = global.BuildFlowStore.getSettings();
            if (settings.autoLogAllDenials !== false) {
                const notifications = global.BuildFlowStore.getNotifications();
                notifications.unshift({
                    id: `NTF-${Date.now().toString().slice(-4)}`,
                    type: 'security',
                    severity: 'red',
                    title: `Blocked: ${actionName}`,
                    message: `${user.name} (${user.role}) was refused "${permission}" on ${resource}.`,
                    targetRoles: ['Owner', 'Project Manager', 'Auditor'],
                    timestamp: new Date().toISOString(),
                    read: false
                });
                global.BuildFlowStore.saveNotifications(notifications.slice(0, 100));
            }
        }

        if (!result.allowed && showExplainerOnDeny) {
            openPermissionExplainerModal(explanationRecord);
        } else if (result.allowed && showExplainerOnAllow) {
            openPermissionExplainerModal(explanationRecord);
        }

        return { allowed: result.allowed, record: explanationRecord };
    }

    /* ------------------------------------------------------------------------
       PERMISSION EXPLAINER MODAL UI
       ------------------------------------------------------------------------ */
    function openPermissionExplainerModal(record) {
        const data = record || getLastExplanation();
        if (!data) {
            global.BuildFlowAuth.showToast('Permission Explainer', 'No evaluated actions yet in this session. Try any action to inspect its RBAC trace.', 'forest');
            return;
        }

        const isAllow = data.decision === 'ALLOW';
        const html = `
      <div class="explainer-verdict ${isAllow ? 'explainer-verdict--allow' : 'explainer-verdict--deny'}">
        <div style="display:flex;align-items:center;gap:10px;">
          <i data-lucide="${isAllow ? 'shield-check' : 'shield-x'}" style="width:22px;height:22px;"></i>
          <div>
            <div style="font-weight:700;font-size:0.95rem;">Access ${isAllow ? 'Allowed' : 'Refused'}</div>
            <div class="mono" style="font-size:0.74rem;opacity:0.85;">Policy Source: ${escapeHtml(data.source || 'RBAC Matrix')}</div>
          </div>
        </div>
        <span class="badge ${isAllow ? 'badge-success' : 'badge-red'}">${data.decision}</span>
      </div>

      <div class="explainer-grid">
        <div class="explainer-field">
          <div class="explainer-field__label">Requested By</div>
          <div class="explainer-field__value">${escapeHtml(data.user)} (${escapeHtml(data.role)})</div>
        </div>
        <div class="explainer-field">
          <div class="explainer-field__label">Permission Checked</div>
          <div class="explainer-field__value mono">${escapeHtml(data.permissionChecked)}</div>
        </div>
        <div class="explainer-field">
          <div class="explainer-field__label">Action Attempted</div>
          <div class="explainer-field__value">${escapeHtml(data.action)}</div>
        </div>
        <div class="explainer-field">
          <div class="explainer-field__label">Target Resource</div>
          <div class="explainer-field__value">${escapeHtml(data.resource)}</div>
        </div>
      </div>

      <div class="notice-box ${isAllow ? 'notice-box--forest' : 'notice-box--amber'}">
        <i data-lucide="info"></i>
        <div>
          <strong>Decision Rationale:</strong> ${escapeHtml(data.explanation)}
          <div class="mono" style="font-size:0.72rem;margin-top:6px;opacity:0.75;">Logged to Audit Ledger at ${new Date(data.timestamp).toLocaleTimeString()}</div>
        </div>
      </div>
    `;

        if (global.BuildFlowApp && global.BuildFlowApp.openModal) {
            global.BuildFlowApp.openModal({
                title: 'Permission Explainer — Live RBAC Trace',
                bodyHtml: html,
                footerHtml: `<button type="button" class="btn btn-primary btn-sm" data-close-modal>Acknowledge</button>`
            });
        }
    }

    function getLastExplanation() {
        try {
            const raw = sessionStorage.getItem(LAST_EXPLAIN_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    /* ------------------------------------------------------------------------
       PERMISSION CONFLICT RADAR (SHARED ANALYZER)
       ------------------------------------------------------------------------ */
    function detectPermissionConflicts(customMatrix = null) {
        const matrix = customMatrix || global.BuildFlowStore.getPermissions();
        const conflicts = [];

        Object.entries(matrix).forEach(([role, perms]) => {
            if (!perms) return;

            if (role === 'Auditor' && (perms.create || perms.edit || perms.delete || perms.approve)) {
                conflicts.push({
                    severity: 'high',
                    role,
                    title: 'Auditor Independence Violated',
                    detail: 'Auditor role holds write or approval privileges. Auditors should remain strictly read-only to preserve compliance neutrality.'
                });
            }

            if (role === 'Worker' && (perms.delete || perms.approve || perms.manage_permissions || perms.manage_users)) {
                conflicts.push({
                    severity: 'high',
                    role,
                    title: 'Privilege Escalation on Worker Role',
                    detail: 'Public self-signup assigns the Worker role. Granting administrative, delete, or approval rights exposes the workspace.'
                });
            }

            if (perms.create && perms.approve && role !== 'Owner' && role !== 'Project Manager') {
                conflicts.push({
                    severity: 'medium',
                    role,
                    title: 'Segregation of Duties Warning',
                    detail: `${role} can both create and approve records. Require multi-level approval chains for critical changes.`
                });
            }

            if (perms.manage_permissions && !perms.view_audit_logs) {
                conflicts.push({
                    severity: 'medium',
                    role,
                    title: 'Blind Permission Administration',
                    detail: `${role} can modify role permissions without access to Audit Logs to verify impact.`
                });
            }

            if (perms.delete && !perms.edit) {
                conflicts.push({
                    severity: 'low',
                    role,
                    title: 'Asymmetric Destructive Access',
                    detail: `${role} has Delete access without standard Edit permissions.`
                });
            }
        });

        return conflicts;
    }

    /* ------------------------------------------------------------------------
       APPROVAL BOTTLENECK DETECTOR (SHARED ANALYZER)
       ------------------------------------------------------------------------ */
    function detectApprovalBottlenecks() {
        const approvals = global.BuildFlowStore.getApprovals();
        const settings = global.BuildFlowStore.getSettings();
        const thresholdHours = Number(settings.bottleneckThresholdHours) || 48;
        const now = Date.now();

        return approvals
            .filter((a) => a.status === 'In Review')
            .map((a) => {
                const pendingStep = (a.chain || []).find((s) => s.status === 'Pending');
                const referenceTime = new Date(a.submittedAt).getTime();
                const ageHours = Math.max(1, Math.round((now - referenceTime) / 3600000));
                return {
                    approvalId: a.id,
                    title: a.title,
                    priority: a.priority,
                    waitingRole: pendingStep ? pendingStep.role : 'Unassigned',
                    waitingApprover: pendingStep ? pendingStep.approver : 'Unassigned',
                    ageHours,
                    isBottleneck: ageHours >= thresholdHours
                };
            })
            .sort((a, b) => b.ageHours - a.ageHours);
    }

    /* ------------------------------------------------------------------------
       ACCESS DENIED PAGE GUARD
       ------------------------------------------------------------------------ */
    function renderAccessDenied(containerSelector, requiredPermission, pageName) {
        const container = document.querySelector(containerSelector);
        const user = global.BuildFlowAuth.getCurrentUser();
        if (!container) return;

        global.BuildFlowStore.appendAuditLog({
            user: user ? user.name : 'Unknown',
            role: user ? user.role : 'Guest',
            action: `Open Restricted Page: ${pageName}`,
            resource: pageName,
            permissionChecked: requiredPermission,
            decision: 'DENY',
            explanation: `Page access blocked because role "${user ? user.role : 'Guest'}" lacks "${requiredPermission}".`
        });

        container.innerHTML = `
      <div class="access-denied">
        <div class="access-denied__icon">
          <i data-lucide="shield-off"></i>
        </div>
        <span class="badge badge-red" style="margin-bottom:10px;">403 • Access Refused</span>
        <h2 style="font-size:1.45rem;margin-bottom:8px;">Restricted Workspace Module</h2>
        <p style="color:var(--concrete-500);font-size:0.92rem;margin-bottom:20px;">
          Your active role (<strong>${escapeHtml(user ? user.role : 'Unknown')}</strong>) does not hold the
          <span class="mono" style="color:var(--red-700);">${escapeHtml(requiredPermission)}</span> permission required to access <strong>${escapeHtml(pageName)}</strong>.
        </p>
        <div class="notice-box notice-box--amber" style="text-align:left;margin-bottom:22px;">
          <i data-lucide="info"></i>
          <div>
            This refusal has been logged to the <strong>Security Audit Ledger</strong>. Switch demo roles in the top bar or request a <strong>Temporary Access Pass</strong> from an Owner.
          </div>
        </div>
        <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
          <a href="dashboard.html" class="btn btn-primary">
            <i data-lucide="arrow-left"></i>
            Return to Dashboard
          </a>
        </div>
      </div>
    `;
        if (global.lucide) global.lucide.createIcons();
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    global.BuildFlowPermissions = {
        syncTempPasses,
        getActiveTempPassesForUser,
        getActiveEmergencyOverride,
        evaluatePermission,
        hasPermission,
        authorizeAction,
        openPermissionExplainerModal,
        getLastExplanation,
        detectPermissionConflicts,
        detectApprovalBottlenecks,
        renderAccessDenied
    };
})(window);