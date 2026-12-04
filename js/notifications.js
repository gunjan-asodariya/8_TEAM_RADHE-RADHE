/* ==========================================================================
   BUILDFLOW — SMART NOTIFICATION CENTER CONTROLLER
   Surfaces pending approvals, project deadlines, security warnings,
   permission changes, handover requests, and stage updates.
   ========================================================================== */

(function () {
    'use strict';

    const esc = (s) => window.BuildFlowApp.escapeHtml(s);

    const CATEGORIES = [
        { key: 'ALL', label: 'All Alerts', icon: 'bell' },
        { key: 'approval', label: 'Approvals', icon: 'git-pull-request' },
        { key: 'deadline', label: 'Deadlines', icon: 'calendar-clock' },
        { key: 'security', label: 'Security', icon: 'shield-alert' },
        { key: 'permission', label: 'Permissions', icon: 'key-round' },
        { key: 'handover', label: 'Handovers', icon: 'repeat' },
        { key: 'stage', label: 'Stage Updates', icon: 'layers' }
    ];

    function getCategoryMeta(type) {
        const map = {
            approval: { icon: 'git-pull-request', href: 'approvals.html', cta: 'Review Queue' },
            bottleneck: { icon: 'flame', href: 'approvals.html', cta: 'Resolve Bottleneck' },
            deadline: { icon: 'calendar-clock', href: 'stages.html', cta: 'Open Stage' },
            security: { icon: 'shield-alert', href: 'security.html', cta: 'Inspect Security' },
            permission: { icon: 'key-round', href: 'permissions.html', cta: 'View Matrix' },
            handover: { icon: 'repeat', href: 'project-details.html#handover', cta: 'Review Handover' },
            stage: { icon: 'layers', href: 'stages.html', cta: 'Inspect Stage' }
        };
        return map[type] || { icon: 'bell', href: 'dashboard.html', cta: 'Open' };
    }

    function buildLiveSystemAlerts(user) {
        const live = [];
        const today = new Date().toISOString().split('T')[0];

        // 1. Live Project & Stage Deadlines
        window.BuildFlowStore.getProjects().forEach((p) => {
            (p.stages || []).forEach((s) => {
                if (s.status !== 'Completed' && s.dueDate && s.dueDate < today) {
                    live.push({
                        id: `LIVE-DUE-${s.id}`,
                        type: 'deadline',
                        severity: 'red',
                        title: `Overdue Stage Deadline: ${p.code} — ${s.name}`,
                        message: `${p.name} (${s.name}) passed target due date ${window.BuildFlowApp.formatDate(s.dueDate)} at ${s.progress}% completion.`,
                        timestamp: new Date().toISOString(),
                        read: false,
                        synthetic: true,
                        href: `stages.html?project=${encodeURIComponent(p.id)}`
                    });
                }
            });
        });

        // 2. Live Pending Approvals for User's Role
        window.BuildFlowStore.getApprovals()
            .filter((a) => a.status === 'In Review')
            .forEach((a) => {
                const pending = (a.chain || []).find((st) => st.status === 'Pending');
                if (pending && (pending.role === user.role || user.role === 'Owner')) {
                    live.push({
                        id: `LIVE-APR-${a.id}`,
                        type: 'approval',
                        severity: 'amber',
                        title: `Action Required (${pending.role}): ${a.id}`,
                        message: `${a.title} is waiting on Step ${pending.step} sign-off.`,
                        timestamp: a.submittedAt,
                        read: false,
                        synthetic: true,
                        href: 'approvals.html'
                    });
                }
            });

        // 3. Live Pending Site Handovers
        window.BuildFlowStore.getHandovers()
            .filter((h) => !h.acknowledged)
            .forEach((h) => {
                if (['Owner', 'Project Manager', 'Site Supervisor'].includes(user.role)) {
                    live.push({
                        id: `LIVE-HND-${h.id}`,
                        type: 'handover',
                        severity: 'forest',
                        title: `Unacknowledged Site Handover: ${h.projectName}`,
                        message: `${h.fromSupervisor} → ${h.toSupervisor}. Pending tasks: ${h.pendingTasks}`,
                        timestamp: h.createdAt,
                        read: false,
                        synthetic: true,
                        href: `project-details.html?id=${encodeURIComponent(h.projectId)}#handover`
                    });
                }
            });

        // 4. Live Permission Conflict Radar Warnings
        if (['Owner', 'Project Manager', 'Auditor'].includes(user.role)) {
            window.BuildFlowPermissions.detectPermissionConflicts().forEach((c, idx) => {
                live.push({
                    id: `LIVE-CNF-${idx}`,
                    type: 'security',
                    severity: 'red',
                    title: `Conflict Radar: ${c.title} (${c.role})`,
                    message: c.detail,
                    timestamp: new Date().toISOString(),
                    read: false,
                    synthetic: true,
                    href: 'permissions.html'
                });
            });
        }

        return live;
    }

    function initNotificationsPage() {
        const root = document.getElementById('notificationsPageRoot');
        if (!root) return;

        const user = window.BuildFlowApp.initShell({
            activeNav: 'notifications',
            pageTitle: 'Smart Notification Center',
            breadcrumb: 'Workspace / Notifications'
        });
        if (!user) return;

        let activeCategory = 'ALL';
        let searchQuery = '';

        function getAllVisibleItems() {
            const stored = window.BuildFlowStore.getNotifications()
                .filter((n) => !n.targetRoles || n.targetRoles.includes(user.role))
                .map((n) => ({
                    ...n,
                    normalizedType: n.type === 'bottleneck' ? 'approval' : n.type,
                    synthetic: false
                }));

            const live = buildLiveSystemAlerts(user).map((item) => ({
                ...item,
                normalizedType: item.type
            }));

            return [...live, ...stored].sort(
                (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
        }

        function render() {
            const items = getAllVisibleItems();
            const q = searchQuery.trim().toLowerCase();

            const filtered = items.filter((item) => {
                const matchCat = activeCategory === 'ALL' || item.normalizedType === activeCategory;
                const matchQ = !q ||
                    (item.title || '').toLowerCase().includes(q) ||
                    (item.message || '').toLowerCase().includes(q);
                return matchCat && matchQ;
            });

            const storedVisible = items.filter((i) => !i.synthetic);
            const unreadStored = storedVisible.filter((i) => !i.read).length;
            const liveSignals = items.filter((i) => i.synthetic).length;
            const criticalCount = items.filter((i) => i.severity === 'red').length;

            root.innerHTML = `
        <section class="sec-kpi-strip">
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Total Active Feed</span>
              <span class="kpi-card__icon"><i data-lucide="bell"></i></span>
            </div>
            <div class="kpi-card__value">${String(items.length).padStart(2, '0')}</div>
            <div class="kpi-card__meta">Combined live & logged alerts</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Live Action Signals</span>
              <span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="radar"></i></span>
            </div>
            <div class="kpi-card__value">${String(liveSignals).padStart(2, '0')}</div>
            <div class="kpi-card__meta">Computed from live deadlines & queues</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Unread Inbox</span>
              <span class="kpi-card__icon"><i data-lucide="mail-unread"></i></span>
            </div>
            <div class="kpi-card__value">${String(unreadStored).padStart(2, '0')}</div>
            <div class="kpi-card__meta">Targeted to ${esc(user.role)}</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-card__top">
              <span class="kpi-card__label">Critical Warnings</span>
              <span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="alert-octagon"></i></span>
            </div>
            <div class="kpi-card__value">${String(criticalCount).padStart(2, '0')}</div>
            <div class="kpi-card__meta">Overdue stages & security blocks</div>
          </article>
        </section>

        <section class="toolbar">
          <div class="toolbar__group">
            <div class="search-box">
              <i data-lucide="search"></i>
              <input type="search" id="notifSearchInput" value="${esc(searchQuery)}" placeholder="Search notifications, projects, alerts..." aria-label="Search notifications" />
            </div>
          </div>
          <div class="toolbar__group">
            <button type="button" class="btn btn-secondary btn-sm" id="markAllReadBtn">
              <i data-lucide="check-check"></i> Mark All Inbox Read
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="clearReadBtn" style="color:var(--red-600);">
              <i data-lucide="trash-2"></i> Clear Read Items
            </button>
          </div>
        </section>

        <!-- Category Filter Tabs -->
        <div class="notif-tabs" role="tablist" aria-label="Notification Categories">
          ${CATEGORIES.map((cat) => {
                const count = cat.key === 'ALL'
                    ? items.length
                    : items.filter((i) => i.normalizedType === cat.key).length;
                return `
              <button type="button" class="notif-tab ${activeCategory === cat.key ? 'active' : ''}" data-notif-cat="${cat.key}">
                <i data-lucide="${cat.icon}" style="width:15px;height:15px;"></i>
                <span>${cat.label}</span>
                <span class="notif-tab__count">${count}</span>
              </button>
            `;
            }).join('')}
        </div>

        <!-- Notification Stream -->
        <section class="notif-feed">
          ${filtered.length ? filtered.map((n) => {
                const meta = getCategoryMeta(n.type);
                const sev = n.severity || 'forest';
                const iconCls = sev === 'red' ? 'notif-card__icon--red' : sev === 'amber' ? 'notif-card__icon--amber' : '';
                const borderCls = sev === 'red' ? 'notif-card--red' : sev === 'amber' ? 'notif-card--amber' : '';
                const linkHref = n.href || meta.href;

                return `
              <article class="notif-card ${borderCls} ${!n.read ? 'notif-card--unread' : ''}">
                <div class="notif-card__main">
                  <div class="notif-card__icon ${iconCls}">
                    <i data-lucide="${meta.icon}"></i>
                  </div>
                  <div style="min-width:0;flex:1;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                      <strong style="font-size:0.93rem;">${esc(n.title)}</strong>
                      ${n.synthetic
                        ? '<span class="badge badge-amber">Live Signal</span>'
                        : (!n.read ? '<span class="badge badge-forest">Unread</span>' : '<span class="badge badge-neutral">Read</span>')
                    }
                    </div>
                    <p style="font-size:0.84rem;color:var(--concrete-700);margin-bottom:6px;">${esc(n.message)}</p>
                    <div class="mono" style="font-size:0.71rem;color:var(--concrete-500);">
                      ${esc(n.normalizedType.toUpperCase())} • ${window.BuildFlowApp.formatDateTime(n.timestamp)}
                    </div>
                  </div>
                </div>
                <div class="notif-card__actions">
                  <a href="${linkHref}" class="btn btn-secondary btn-sm">${meta.cta}</a>
                  ${!n.synthetic ? `
                    <button type="button" class="btn btn-ghost btn-sm" data-toggle-read="${esc(n.id)}" title="${n.read ? 'Mark Unread' : 'Mark Read'}">
                      <i data-lucide="${n.read ? 'mail' : 'check'}"></i>
                    </button>
                  ` : ''}
                </div>
              </article>
            `;
            }).join('') : `
            <div class="panel">
              <div class="empty-state">
                <i data-lucide="bell-off"></i>
                <h4>All Clear in This Category</h4>
                <p>No active notifications, deadlines, or warnings match your current filter.</p>
              </div>
            </div>
          `}
        </section>
      `;

            // Bind Controls
            const searchEl = document.getElementById('notifSearchInput');
            searchEl.addEventListener('input', (e) => {
                searchQuery = e.target.value;
                render();
                const restored = document.getElementById('notifSearchInput');
                if (restored) {
                    restored.focus();
                    restored.setSelectionRange(restored.value.length, restored.value.length);
                }
            });

            root.querySelectorAll('[data-notif-cat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeCategory = btn.getAttribute('data-notif-cat');
                    render();
                });
            });

            root.querySelectorAll('[data-toggle-read]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-toggle-read');
                    const all = window.BuildFlowStore.getNotifications();
                    const target = all.find((x) => x.id === id);
                    if (target) {
                        target.read = !target.read;
                        window.BuildFlowStore.saveNotifications(all);
                        render();
                    }
                });
            });

            document.getElementById('markAllReadBtn').addEventListener('click', () => {
                const all = window.BuildFlowStore.getNotifications();
                all.forEach((n) => {
                    if (!n.targetRoles || n.targetRoles.includes(user.role)) n.read = true;
                });
                window.BuildFlowStore.saveNotifications(all);
                window.BuildFlowAuth.showToast('Inbox Cleared', 'All logged notifications marked as read.', 'forest');
                render();
            });

            document.getElementById('clearReadBtn').addEventListener('click', () => {
                const remaining = window.BuildFlowStore.getNotifications().filter((n) => !n.read);
                window.BuildFlowStore.saveNotifications(remaining);
                window.BuildFlowAuth.showToast('Read Items Removed', 'Cleared previously read inbox alerts.', 'forest');
                render();
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    document.addEventListener('DOMContentLoaded', initNotificationsPage);
})();