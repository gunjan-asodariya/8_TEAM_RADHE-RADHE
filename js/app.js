/* ==========================================================================
   BUILDFLOW — SHARED APPLICATION SHELL & UTILITIES (FINAL HARDENED)
   Injects consistent navigation, collapsible desktop sidebar, mobile drawer,
   demo role switcher, modal engine, and CSV export across all internal pages.
   ========================================================================== */

(function (global) {
    'use strict';

    const SIDEBAR_PREF_KEY = 'bf_sidebar_collapsed';

    const NAV_SECTIONS = [
        {
            label: 'Operations',
            items: [
                { id: 'dashboard', label: 'Dashboard', href: 'dashboard.html', icon: 'layout-dashboard', perm: 'view' },
                { id: 'projects', label: 'Projects', href: 'projects.html', icon: 'building-2', perm: 'view' },
                { id: 'payments', label: 'Payments', href: 'payments.html', icon: 'wallet-cards', perm: 'view' },
                { id: 'plans', label: 'Construction Plans', href: 'plans.html', icon: 'file-diff', perm: 'view' },
                { id: 'stages', label: 'Construction Stages', href: 'stages.html', icon: 'layers', perm: 'view' },
                { id: 'approvals', label: 'Approval Center', href: 'approvals.html', icon: 'git-pull-request', perm: 'view', badgeKey: 'approvals' }
            ]
        },
        {
            label: 'Access & Security',
            items: [
                { id: 'permissions', label: 'Role & Permissions', href: 'permissions.html', icon: 'key-round', perm: 'manage_permissions' },
                { id: 'simulator', label: 'Permission Simulator', href: 'simulator.html', icon: 'sliders-horizontal', perm: 'manage_permissions' },
                { id: 'security', label: 'Security Center', href: 'security.html', icon: 'shield-alert', perm: 'view_audit_logs', badgeKey: 'conflicts' },
                { id: 'audit-logs', label: 'Audit Logs', href: 'audit-logs.html', icon: 'scroll-text', perm: 'view_audit_logs' }
            ]
        },
        {
            label: 'Workspace',
            items: [
                { id: 'notifications', label: 'Notifications', href: 'notifications.html', icon: 'bell', perm: 'view', badgeKey: 'notifications' },
                { id: 'team', label: 'Team Management', href: 'team.html', icon: 'users', perm: 'view' },
                { id: 'profile', label: 'User Profile', href: 'profile.html', icon: 'user', perm: 'view' },
                { id: 'settings', label: 'Settings & Reports', href: 'settings.html', icon: 'settings', perm: 'view' }
            ]
        }
    ];

    function safeRenderIcons() {
        try {
            if (global.lucide && typeof global.lucide.createIcons === 'function') {
                global.lucide.createIcons();
            }
        } catch (err) {
            console.warn('[BuildFlowApp] Icon refresh skipped:', err);
        }
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDate(isoOrDate) {
        if (!isoOrDate) return '—';
        const d = new Date(isoOrDate);
        if (Number.isNaN(d.getTime())) return isoOrDate;
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function formatDateTime(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return iso;
        return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    }

    function formatCurrency(amount) {
        const num = Number(amount) || 0;
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            maximumFractionDigits: 0
        }).format(num);
    }

    function getUnreadNotificationCount(user) {
        const all = global.BuildFlowStore.getNotifications();
        return all.filter(
            (n) => !n.read && (!n.targetRoles || n.targetRoles.includes(user.role))
        ).length;
    }

    function initShell({ activeNav, pageTitle, breadcrumb = 'Workspace' }) {
        const user = global.BuildFlowAuth.getCurrentUser();
        if (!user) {
            window.location.href = 'login.html';
            return null;
        }

        const settings = global.BuildFlowStore.getSettings();
        document.body.classList.toggle('compact-tables', Boolean(settings.compactTables));

        const shellEl = document.getElementById('appShell');
        const sidebarEl = document.getElementById('appSidebar');
        const topbarEl = document.getElementById('appTopbar');

        if (!shellEl || !sidebarEl || !topbarEl) return user;

        const isCollapsedInitial = localStorage.getItem(SIDEBAR_PREF_KEY) === 'true';
        shellEl.classList.toggle('sidebar-collapsed', isCollapsedInitial);

        const pendingApprovals = global.BuildFlowStore.getApprovals().filter((a) => a.status === 'In Review').length;
        const unreadNotifs = getUnreadNotificationCount(user);
        const conflictCount = global.BuildFlowPermissions.detectPermissionConflicts().length;

        const badgeValues = {
            approvals: pendingApprovals > 0 ? { val: pendingApprovals, cls: '' } : null,
            notifications: unreadNotifs > 0 ? { val: unreadNotifs, cls: 'nav-item__badge--red' } : null,
            conflicts: conflictCount > 0 ? { val: conflictCount, cls: 'nav-item__badge--red' } : null
        };

        sidebarEl.innerHTML = `
      <div class="sidebar__head">
        <a href="dashboard.html" class="brand-mark brand-mark--light">
          <svg class="brand-mark__icon" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect width="36" height="36" rx="4" fill="#1C4E39" />
            <path d="M8 26V10H18.5C21.5376 10 24 12.0147 24 14.5C24 16.05 23.02 17.42 21.55 18.18C23.52 18.88 24.8 20.55 24.8 22.5C24.8 24.9853 22.3376 26 19.3 26H8Z" stroke="#F6F5F1" stroke-width="2.2" />
            <path d="M8 18H20.5" stroke="#F6F5F1" stroke-width="2.2" />
            <rect x="26.5" y="10" width="3.5" height="16" fill="#C26D0A" />
          </svg>
          <div class="brand-mark__text">
            <span class="brand-mark__name">BUILDFLOW</span>
            <span class="brand-mark__sub">Construction OS</span>
          </div>
        </a>
        <button type="button" class="sidebar-collapse-btn" id="sidebarCollapseBtn" title="Toggle sidebar" aria-label="Toggle sidebar">
          <i data-lucide="${isCollapsedInitial ? 'panel-left-open' : 'panel-left-close'}"></i>
        </button>
        <button type="button" class="sidebar-collapse-btn mobile-drawer-close-btn" id="mobileDrawerCloseBtn" style="display:none;" title="Close navigation" aria-label="Close navigation">
          <i data-lucide="x"></i>
        </button>
      </div>

      <nav class="sidebar__nav" aria-label="Workspace Navigation">
        ${NAV_SECTIONS.map((sec) => `
          <div class="sidebar__section-label">${sec.label}</div>
          ${sec.items.map((item) => {
            const allowed = global.BuildFlowPermissions.hasPermission(item.perm, user);
            const isActive = item.id === activeNav;
            const badge = item.badgeKey ? badgeValues[item.badgeKey] : null;
            return `
              <a href="${item.href}"
                 class="nav-item ${isActive ? 'active' : ''} ${!allowed ? 'nav-item--locked' : ''}"
                 title="${item.label}${!allowed ? ' (Restricted for ' + user.role + ')' : ''}">
                <i data-lucide="${item.icon}"></i>
                <span class="nav-item__label">${item.label}</span>
                ${!allowed
                    ? '<i data-lucide="lock" style="width:13px;height:13px;margin-left:auto;opacity:0.7;"></i>'
                    : (badge ? `<span class="nav-item__badge ${badge.cls}">${badge.val}</span>` : '')
                }
              </a>
            `;
        }).join('')}
        `).join('')}
      </nav>

      <div class="sidebar__footer">
        <a href="profile.html" class="avatar avatar--amber" title="Open User Profile">${escapeHtml(user.avatarInitials || 'BF')}</a>
        <a href="profile.html" class="sidebar__user-meta">
          <div class="sidebar__user-name">${escapeHtml(user.name)}</div>
          <div class="sidebar__user-role">${escapeHtml(user.role)}</div>
        </a>
        <button type="button" class="sidebar-collapse-btn" id="sidebarLogoutBtn" title="Sign Out" aria-label="Sign Out">
          <i data-lucide="log-out"></i>
        </button>
      </div>
    `;

        const demoUsers = global.BuildFlowStore.getUsers().slice(0, 6);
        topbarEl.innerHTML = `
      <div class="topbar__left">
        <button type="button" class="mobile-sidebar-toggle" id="mobileSidebarToggle" aria-label="Open Navigation">
          <i data-lucide="menu"></i>
        </button>
        <div class="topbar__title-wrap">
          <div class="topbar__crumb">BUILDFLOW / ${escapeHtml(breadcrumb)}</div>
          <h1 class="topbar__title">${escapeHtml(pageTitle)}</h1>
        </div>
      </div>

      <div class="topbar__right">
        <div class="role-switcher" title="Instantly switch demo account to test RBAC">
          <span class="role-switcher__label">Demo Role:</span>
          <select id="demoRoleSwitcher" aria-label="Switch demo role">
            ${demoUsers.map((u) => `
              <option value="${escapeHtml(u.email)}" ${u.id === user.id ? 'selected' : ''}>
                ${escapeHtml(u.role)} (${escapeHtml(u.name.split(' ')[0])})
              </option>
            `).join('')}
            ${!demoUsers.some((u) => u.id === user.id)
                ? `<option value="${escapeHtml(user.email)}" selected>${escapeHtml(user.role)} (${escapeHtml(user.name.split(' ')[0])})</option>`
                : ''
            }
          </select>
        </div>

        <button type="button" class="topbar-icon-btn" id="openExplainerTopBtn" title="Open Last Permission Explainer Trace" aria-label="Permission Explainer">
          <i data-lucide="shield-question"></i>
        </button>

        <a href="notifications.html" class="topbar-icon-btn" title="Notification Center" aria-label="Notifications">
          <i data-lucide="bell"></i>
          ${unreadNotifs > 0 ? `<span class="topbar-icon-btn__dot">${unreadNotifs}</span>` : ''}
        </a>

        <a href="profile.html" class="topbar-icon-btn" title="My User Profile" aria-label="User Profile">
          <i data-lucide="user"></i>
        </a>

        <a href="settings.html" class="topbar-icon-btn" title="Settings & Downloadable Reports" aria-label="Settings">
          <i data-lucide="settings"></i>
        </a>
      </div>
    `;

        if (!document.getElementById('sidebarBackdrop')) {
            const backdrop = document.createElement('div');
            backdrop.id = 'sidebarBackdrop';
            backdrop.className = 'sidebar-backdrop';
            shellEl.appendChild(backdrop);
            backdrop.addEventListener('click', () => shellEl.classList.remove('mobile-nav-open'));
        }

        ensureModalHost();

        const collapseBtn = document.getElementById('sidebarCollapseBtn');
        if (collapseBtn) {
            collapseBtn.addEventListener('click', () => {
                const collapsed = shellEl.classList.toggle('sidebar-collapsed');
                localStorage.setItem(SIDEBAR_PREF_KEY, String(collapsed));
                collapseBtn.innerHTML = collapsed
                    ? '<i data-lucide="panel-left-open"></i>'
                    : '<i data-lucide="panel-left-close"></i>';
                safeRenderIcons();
            });
        }

        const mobileBtn = document.getElementById('mobileSidebarToggle');
        if (mobileBtn) {
            mobileBtn.addEventListener('click', () => shellEl.classList.toggle('mobile-nav-open'));
        }

        const mobileCloseBtn = document.getElementById('mobileDrawerCloseBtn');
        if (mobileCloseBtn) {
            mobileCloseBtn.addEventListener('click', () => shellEl.classList.remove('mobile-nav-open'));
        }

        sidebarEl.querySelectorAll('a.nav-item').forEach((link) => {
            link.addEventListener('click', () => shellEl.classList.remove('mobile-nav-open'));
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth > 960) {
                shellEl.classList.remove('mobile-nav-open');
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && shellEl.classList.contains('mobile-nav-open')) {
                shellEl.classList.remove('mobile-nav-open');
            }
        });

        const logoutBtn = document.getElementById('sidebarLogoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => global.BuildFlowAuth.logout(true));
        }

        const explainerBtn = document.getElementById('openExplainerTopBtn');
        if (explainerBtn) {
            explainerBtn.addEventListener('click', () => global.BuildFlowPermissions.openPermissionExplainerModal());
        }

        const switcher = document.getElementById('demoRoleSwitcher');
        if (switcher) {
            switcher.addEventListener('change', (e) => {
                const targetEmail = e.target.value;
                const targetUser = global.BuildFlowStore.getUsers().find((u) => u.email === targetEmail);
                if (!targetUser) return;
                global.BuildFlowAuth.authenticate(targetUser.email, targetUser.password, true);
                global.BuildFlowAuth.showToast('Role Switched', `Now viewing workspace as ${targetUser.name} (${targetUser.role}).`, 'forest');
                setTimeout(() => window.location.reload(), 450);
            });
        }

        safeRenderIcons();
        return user;
    }

    /* ------------------------------------------------------------------------
       REUSABLE MODAL ENGINE
       ------------------------------------------------------------------------ */
    function ensureModalHost() {
        if (document.getElementById('bfModalBackdrop')) return;
        const host = document.createElement('div');
        host.id = 'bfModalBackdrop';
        host.className = 'modal-backdrop';
        host.innerHTML = `
      <div class="modal" id="bfModalDialog" role="dialog" aria-modal="true">
        <div class="modal__header">
          <h3 class="modal__title" id="bfModalTitle">Modal</h3>
          <button type="button" class="modal__close" id="bfModalCloseBtn" aria-label="Close modal">
            <i data-lucide="x"></i>
          </button>
        </div>
        <div class="modal__body" id="bfModalBody"></div>
        <div class="modal__footer" id="bfModalFooter"></div>
      </div>
    `;
        document.body.appendChild(host);

        host.addEventListener('click', (e) => {
            if (e.target === host || e.target.closest('[data-close-modal]')) {
                closeModal();
            }
        });

        document.getElementById('bfModalCloseBtn').addEventListener('click', closeModal);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && host.classList.contains('open')) {
                closeModal();
            }
        });
    }

    function openModal({ title, bodyHtml, footerHtml = '', size = 'md' }) {
        ensureModalHost();
        const backdrop = document.getElementById('bfModalBackdrop');
        const dialog = document.getElementById('bfModalDialog');
        const titleEl = document.getElementById('bfModalTitle');
        const bodyEl = document.getElementById('bfModalBody');
        const footerEl = document.getElementById('bfModalFooter');

        dialog.className = size === 'lg' ? 'modal modal--lg' : 'modal';
        titleEl.textContent = title;
        bodyEl.innerHTML = bodyHtml;
        footerEl.innerHTML = footerHtml;
        footerEl.style.display = footerHtml ? 'flex' : 'none';

        backdrop.classList.add('open');
        safeRenderIcons();
    }

    function closeModal() {
        const backdrop = document.getElementById('bfModalBackdrop');
        if (backdrop) backdrop.classList.remove('open');
    }

    /* ------------------------------------------------------------------------
       CSV EXPORT UTILITY
       ------------------------------------------------------------------------ */
    function exportCSV(filename, headers, rows) {
        const escapeCell = (val) => {
            let s = String(val ?? '');
            if (/^[=+\-@]/.test(s) || /^\t/.test(s) || /^\r/.test(s)) {
                s = `'${s}`;
            }
            if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
            return s;
        };

        const csvLines = [
            headers.map(escapeCell).join(','),
            ...rows.map((row) => row.map(escapeCell).join(','))
        ];

        const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    }

    global.BuildFlowApp = {
        initShell,
        openModal,
        closeModal,
        exportCSV,
        escapeHtml,
        formatDate,
        formatDateTime,
        formatCurrency
    };
})(window);