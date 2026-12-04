/* ==========================================================================
   BUILDFLOW — ROLE-ADAPTIVE DASHBOARD CONTROLLER
   Computes live statistics from LocalStorage and adapts views by role.
   ========================================================================== */

(function () {
    'use strict';

    const ROLE_DASHBOARD_CONFIG = {
        'Owner': {
            badge: 'Executive Command',
            subtitle: 'Full governance visibility across portfolio health, multi-level plan approvals, permission conflicts, and compliance logs.',
            actions: [
                { label: 'Review Approvals', href: 'approvals.html', icon: 'git-pull-request', cls: 'btn-amber' },
                { label: 'Permission Matrix', href: 'permissions.html', icon: 'key-round', cls: 'btn-secondary' }
            ]
        },
        'Project Manager': {
            badge: 'Portfolio Operations',
            subtitle: 'Monitor active construction timelines, resolve approval bottlenecks, allocate field teams, and track stage clearance.',
            actions: [
                { label: 'Manage Projects', href: 'projects.html', icon: 'building-2', cls: 'btn-amber' },
                { label: 'Approval Queue', href: 'approvals.html', icon: 'git-pull-request', cls: 'btn-secondary' }
            ]
        },
        'Engineer': {
            badge: 'Technical & Blueprints',
            subtitle: 'Review structural and MEP revisions, validate site stage checklists, and clear technical compliance holds.',
            actions: [
                { label: 'Open Plans', href: 'plans.html', icon: 'file-diff', cls: 'btn-amber' },
                { label: 'Stage Inspections', href: 'project-details.html', icon: 'layers', cls: 'btn-secondary' }
            ]
        },
        'Site Supervisor': {
            badge: 'Field Supervision',
            subtitle: 'Track daily execution stages, attach inspection evidence to the Evidence Vault, and execute Digital Site Handovers.',
            actions: [
                { label: 'Update Site Stages', href: 'project-details.html', icon: 'clipboard-check', cls: 'btn-amber' },
                { label: 'Site Handovers', href: 'project-details.html#handover', icon: 'repeat', cls: 'btn-secondary' }
            ]
        },
        'Worker': {
            badge: 'Field Crew Read-Only',
            subtitle: 'View assigned construction sites, active stage targets, and approved drawings. Administrative modifications are protected by RBAC.',
            actions: [
                { label: 'View Assigned Sites', href: 'projects.html', icon: 'building-2', cls: 'btn-amber' },
                { label: 'Approved Plans', href: 'plans.html', icon: 'file-text', cls: 'btn-secondary' }
            ]
        },
        'Auditor': {
            badge: 'Independent Compliance',
            subtitle: 'Read-only oversight of security refusals, permission matrix conflicts, approval audit trails, and downloadable CSV compliance reports.',
            actions: [
                { label: 'Audit Ledger', href: 'audit-logs.html', icon: 'scroll-text', cls: 'btn-amber' },
                { label: 'Security Center', href: 'security.html', icon: 'shield-alert', cls: 'btn-secondary' }
            ]
        }
    };

    function getScopedProjects(user) {
        const all = window.BuildFlowStore.getProjects();
        if (user.role === 'Owner' || user.role === 'Auditor') return all;
        const assigned = all.filter((p) => (p.teamIds || []).includes(user.id));
        return assigned.length ? assigned : all;
    }

    function renderWelcome(user) {
        const el = document.getElementById('dashboardWelcome');
        const cfg = ROLE_DASHBOARD_CONFIG[user.role] || ROLE_DASHBOARD_CONFIG['Worker'];
        const esc = window.BuildFlowApp.escapeHtml;

        el.innerHTML = `
      <div>
        <span class="badge badge-amber">${esc(cfg.badge)} • ${esc(user.role)}</span>
        <h2>Welcome back, ${esc(user.name)}</h2>
        <p>${esc(cfg.subtitle)}</p>
      </div>
      <div class="welcome-banner__actions">
        ${cfg.actions.map((act) => `
          <a href="${act.href}" class="btn ${act.cls} btn-sm">
            <i data-lucide="${act.icon}"></i>
            ${esc(act.label)}
          </a>
        `).join('')}
      </div>
    `;
    }

    function renderActiveOverrideBanner(user) {
        const wrap = document.getElementById('activeOverrideBanner');
        const passes = window.BuildFlowPermissions.getActiveTempPassesForUser(user.id);
        const emergency = window.BuildFlowPermissions.getActiveEmergencyOverride(user.id);

        if (!passes.length && !emergency) {
            wrap.innerHTML = '';
            return;
        }

        const alerts = [];
        passes.forEach((p) => {
            alerts.push(`
        <div class="notice-box notice-box--amber" style="margin-bottom:10px;">
          <i data-lucide="clock-alert"></i>
          <div>
            <strong>Active Temporary Access Pass (${p.id}):</strong> Granted <code>${p.permissions.join(', ')}</code> by ${p.grantedBy} until <strong>${window.BuildFlowApp.formatDateTime(p.expiryTime)}</strong>.
          </div>
        </div>
      `);
        });

        if (emergency) {
            alerts.push(`
        <div class="notice-box notice-box--red" style="margin-bottom:10px;">
          <i data-lucide="siren"></i>
          <div>
            <strong>Emergency Access Protocol Active (${emergency.id}):</strong> Elevated privileges expire at <strong>${window.BuildFlowApp.formatDateTime(emergency.expiryTime)}</strong>. All actions are audited.
          </div>
        </div>
      `);
        }

        wrap.innerHTML = alerts.join('');
    }

    function renderKPIs(user, projects) {
        const grid = document.getElementById('dashboardKpiGrid');
        const approvals = window.BuildFlowStore.getApprovals();
        const auditLogs = window.BuildFlowStore.getAuditLogs();
        const today = new Date().toISOString().split('T')[0];

        const totalProjects = projects.length;
        const activeProjects = projects.filter((p) => p.status !== 'Completed').length;
        const completedProjects = projects.filter((p) => p.status === 'Completed').length;
        const pendingApprovals = approvals.filter((a) => a.status === 'In Review').length;

        let overdueStages = 0;
        let totalHealth = 0;
        projects.forEach((p) => {
            totalHealth += window.BuildFlowStore.calculateProjectHealth(p);
            overdueStages += (p.stages || []).filter((s) => s.status !== 'Completed' && s.dueDate && s.dueDate < today).length;
        });
        const avgHealth = totalProjects ? Math.round(totalHealth / totalProjects) : 0;
        const deniedCount = auditLogs.filter((l) => l.decision === 'DENY').length;

        const cards = [
            {
                label: 'Total Projects',
                value: String(totalProjects).padStart(2, '0'),
                meta: `${activeProjects} active • ${completedProjects} completed`,
                icon: 'building-2',
                iconCls: ''
            },
            {
                label: 'Active Sites',
                value: String(activeProjects).padStart(2, '0'),
                meta: user.role === 'Worker' ? 'Assigned to your crew' : 'Currently in execution',
                icon: 'hard-hat',
                iconCls: ''
            },
            {
                label: 'Completed',
                value: String(completedProjects).padStart(2, '0'),
                meta: 'Commissioned & handed over',
                icon: 'check-circle-2',
                iconCls: ''
            },
            {
                label: 'Pending Approvals',
                value: String(pendingApprovals).padStart(2, '0'),
                meta: 'Plans & stage clearances',
                icon: 'git-pull-request',
                iconCls: 'kpi-card__icon--amber'
            },
            {
                label: 'Overdue Stages',
                value: String(overdueStages).padStart(2, '0'),
                meta: overdueStages > 0 ? 'Requires schedule recovery' : 'All stages on schedule',
                icon: 'calendar-clock',
                iconCls: overdueStages > 0 ? 'kpi-card__icon--red' : ''
            },
            {
                label: user.role === 'Auditor' ? 'Blocked Actions' : 'Avg Health Score',
                value: user.role === 'Auditor' ? String(deniedCount).padStart(2, '0') : `${avgHealth}/100`,
                meta: user.role === 'Auditor' ? 'Refused RBAC attempts' : 'Computed from live stages',
                icon: user.role === 'Auditor' ? 'shield-alert' : 'activity',
                iconCls: user.role === 'Auditor' ? 'kpi-card__icon--red' : (avgHealth < 75 ? 'kpi-card__icon--amber' : '')
            }
        ];

        grid.innerHTML = cards.map((c) => `
      <article class="kpi-card">
        <div class="kpi-card__top">
          <span class="kpi-card__label">${c.label}</span>
          <span class="kpi-card__icon ${c.iconCls}"><i data-lucide="${c.icon}"></i></span>
        </div>
        <div class="kpi-card__value">${c.value}</div>
        <div class="kpi-card__meta">${c.meta}</div>
      </article>
    `).join('');
    }

    function renderHealthList(projects) {
        const wrap = document.getElementById('dashboardHealthList');
        const esc = window.BuildFlowApp.escapeHtml;

        if (!projects.length) {
            wrap.innerHTML = `<div class="empty-state"><i data-lucide="folder-open"></i><h4>No Projects Found</h4><p>Create a project to start tracking health scores.</p></div>`;
            return;
        }

        wrap.innerHTML = projects.map((p) => {
            const score = window.BuildFlowStore.calculateProjectHealth(p);
            const stages = p.stages || [];
            const pct = stages.length ? Math.round(stages.reduce((a, s) => a + (s.progress || 0), 0) / stages.length) : 0;
            const badgeCls = score >= 80 ? 'badge-success' : score >= 60 ? 'badge-amber' : 'badge-red';
            const fillCls = score >= 80 ? '' : score >= 60 ? 'progress-bar__fill--amber' : 'progress-bar__fill--red';

            return `
        <a href="project-details.html?id=${encodeURIComponent(p.id)}" class="health-item">
          <div class="health-item__top">
            <span class="health-item__name">${esc(p.name)}</span>
            <span class="badge ${badgeCls}">Health ${score}</span>
          </div>
          <div class="progress-bar">
            <div class="progress-bar__fill ${fillCls}" style="width:${pct}%"></div>
          </div>
          <div class="health-item__meta">
            <span>${esc(p.code)} • ${esc(p.status)}</span>
            <span>${pct}% • Due ${window.BuildFlowApp.formatDate(p.deadline)}</span>
          </div>
        </a>
      `;
        }).join('');
    }

    function renderApprovalPipeline() {
        const wrap = document.getElementById('dashboardApprovalPipeline');
        const approvals = window.BuildFlowStore.getApprovals().filter((a) => a.status === 'In Review');
        const bottlenecks = window.BuildFlowPermissions.detectApprovalBottlenecks();
        const bottleneckMap = new Map(bottlenecks.map((b) => [b.approvalId, b]));
        const esc = window.BuildFlowApp.escapeHtml;

        if (!approvals.length) {
            wrap.innerHTML = `<div class="empty-state"><i data-lucide="check-circle-2"></i><h4>Approval Pipeline Clear</h4><p>All blueprint revisions and stage clearances are resolved.</p></div>`;
            return;
        }

        wrap.innerHTML = approvals.map((a) => {
            const bInfo = bottleneckMap.get(a.id);
            return `
        <div class="approval-item">
          <div class="approval-item__head">
            <div>
              <div style="font-weight:600;font-size:0.89rem;">${esc(a.title)}</div>
              <div class="mono" style="font-size:0.73rem;color:var(--concrete-500);margin-top:2px;">
                ${esc(a.id)} • ${esc(a.type)} • Submitted by ${esc(a.submittedBy)}
              </div>
            </div>
            ${bInfo && bInfo.isBottleneck
                    ? `<span class="badge badge-red">Bottleneck ${bInfo.ageHours}h</span>`
                    : `<span class="badge badge-amber">${esc(a.priority)}</span>`
                }
          </div>
          <div class="approval-chain-dots">
            ${(a.chain || []).map((st) => `
              <span class="chain-step ${st.status === 'Approved' ? 'chain-step--approved' : st.status === 'Pending' ? 'chain-step--pending' : ''}">
                ${st.step}. ${esc(st.role)}: ${esc(st.status)}
              </span>
            `).join('')}
          </div>
        </div>
      `;
        }).join('');
    }

    function renderSecurityAndActivity(user) {
        const alertsWrap = document.getElementById('dashboardSecurityAlerts');
        const feedWrap = document.getElementById('dashboardRecentActivity');
        const esc = window.BuildFlowApp.escapeHtml;

        const logs = window.BuildFlowStore.getAuditLogs();
        const conflicts = window.BuildFlowPermissions.detectPermissionConflicts();
        const bottlenecks = window.BuildFlowPermissions.detectApprovalBottlenecks().filter((b) => b.isBottleneck);
        const recentDenials = logs.filter((l) => l.decision === 'DENY').slice(0, 3);

        const alertItems = [];
        conflicts.slice(0, 2).forEach((c) => {
            alertItems.push({
                badge: 'CONFLICT',
                badgeCls: 'badge-red',
                title: `${c.title} (${c.role})`,
                sub: c.detail
            });
        });
        bottlenecks.slice(0, 2).forEach((b) => {
            alertItems.push({
                badge: `${b.ageHours}H DELAY`,
                badgeCls: 'badge-amber',
                title: `Bottleneck awaiting ${b.waitingRole}`,
                sub: `${b.title} (${b.waitingApprover})`
            });
        });
        recentDenials.forEach((d) => {
            alertItems.push({
                badge: 'DENIED',
                badgeCls: 'badge-red',
                title: `${d.user} (${d.role}) — ${d.action}`,
                sub: `${d.explanation}`
            });
        });

        if (!alertItems.length) {
            alertsWrap.innerHTML = `<div class="empty-state"><i data-lucide="shield-check"></i><h4>Zero Security Warnings</h4><p>No RBAC conflicts, bottlenecks, or denied actions recorded.</p></div>`;
        } else {
            alertsWrap.innerHTML = alertItems.slice(0, 5).map((item) => `
        <div class="feed-row">
          <span class="badge ${item.badgeCls}" style="margin-top:2px;">${item.badge}</span>
          <div class="feed-row__content">
            <div class="feed-row__title">${esc(item.title)}</div>
            <div class="feed-row__sub">${esc(item.sub)}</div>
          </div>
        </div>
      `).join('');
        }

        // Recent Activity Feed
        const visibleLogs = window.BuildFlowPermissions.hasPermission('view_audit_logs', user)
            ? logs.slice(0, 6)
            : logs.filter((l) => l.user === user.name || l.decision === 'ALLOW').slice(0, 5);

        feedWrap.innerHTML = visibleLogs.map((l) => `
      <div class="feed-row">
        <span class="badge ${l.decision === 'ALLOW' ? 'badge-success' : 'badge-red'}">${l.decision}</span>
        <div class="feed-row__content">
          <div class="feed-row__title">${esc(l.action)} <span style="font-weight:400;color:var(--concrete-500);">on ${esc(l.resource)}</span></div>
          <div class="feed-row__sub mono">${esc(l.user)} (${esc(l.role)}) • ${window.BuildFlowApp.formatDateTime(l.timestamp)}</div>
        </div>
      </div>
    `).join('');
    }

    function renderTeamOverview() {
        const wrap = document.getElementById('dashboardTeamOverview');
        const users = window.BuildFlowStore.getUsers();
        const esc = window.BuildFlowApp.escapeHtml;

        wrap.innerHTML = users.slice(0, 6).map((u) => `
      <div class="team-row">
        <div class="team-row__info">
          <div class="avatar">${esc(u.avatarInitials || 'BF')}</div>
          <div style="min-width:0;">
            <div style="font-weight:600;font-size:0.88rem;">${esc(u.name)}</div>
            <div style="font-size:0.76rem;color:var(--concrete-500);">${esc(u.department)}</div>
          </div>
        </div>
        <span class="badge badge-neutral">${esc(u.role)}</span>
      </div>
    `).join('');
    }

    function bindExplainerSandbox(user) {
        document.querySelectorAll('[data-test-perm]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const perm = btn.getAttribute('data-test-perm');
                const label = btn.getAttribute('data-test-label');
                const resource = btn.getAttribute('data-test-resource');

                window.BuildFlowPermissions.authorizeAction({
                    permission: perm,
                    actionName: label,
                    resource,
                    showExplainerOnAllow: true,
                    showExplainerOnDeny: true
                });

                // Re-render activity & security panels to show live audit log update immediately
                renderSecurityAndActivity(user);
                if (window.lucide) window.lucide.createIcons();
            });
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        const user = window.BuildFlowApp.initShell({
            activeNav: 'dashboard',
            pageTitle: 'Executive & Operational Dashboard',
            breadcrumb: 'Command Center'
        });
        if (!user) return;

        const projects = getScopedProjects(user);
        renderWelcome(user);
        renderActiveOverrideBanner(user);
        renderKPIs(user, projects);
        renderHealthList(projects);
        renderApprovalPipeline();
        renderSecurityAndActivity(user);
        renderTeamOverview();
        bindExplainerSandbox(user);

        window.BuildFlowCharts.renderProjectProgressChart('dashProgressChart', projects);
        window.BuildFlowCharts.renderStageStatusChart('dashStageChart', projects);

        if (window.lucide) window.lucide.createIcons();
    });
})();