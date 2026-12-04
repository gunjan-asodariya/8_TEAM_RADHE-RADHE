/* ==========================================================================
   BUILDFLOW — LANDING PAGE INTERACTIVITY
   Drives Role Explorer, Construction Stage Pipeline, Live Chart.js Preview,
   Live Audit Feed, and Mobile Navigation.
   ========================================================================== */

(function () {
    'use strict';

    const ROLE_DESCRIPTIONS = {
        'Owner': {
            scope: 'Executive Governance',
            summary: 'Full organizational authority across projects, final multi-level plan approvals, permission matrices, emergency access, and compliance audits.',
            dashboardFocus: 'Portfolio health index, executive approval bottlenecks, budget variance, and security posture.'
        },
        'Project Manager': {
            scope: 'Portfolio Execution',
            summary: 'Creates and manages construction projects, assigns field teams, reviews stage submissions, and enforces schedule adherence without destructive delete privileges.',
            dashboardFocus: 'Active project schedules, approval queues, team allocation, and milestone deadlines.'
        },
        'Engineer': {
            scope: 'Technical & Blueprints',
            summary: 'Authors construction plans, submits versioned structural/MEP revisions, and performs technical stage verification before management sign-off.',
            dashboardFocus: 'Blueprint revisions, technical approval queue, structural compliance rejections.'
        },
        'Site Supervisor': {
            scope: 'Field Operations',
            summary: 'Updates daily stage checklists, uploads photographic inspection evidence, requests stage approvals, and executes Digital Site Handovers.',
            dashboardFocus: 'Assigned site stages, evidence vault uploads, shift handovers, field blockers.'
        },
        'Worker': {
            scope: 'Task Visibility',
            summary: 'Read-only access to assigned project schedules, approved blueprints, and safety instructions. Protected from modifying plans or approving work.',
            dashboardFocus: 'Assigned site locations, active stage tasks, safety notices, latest approved drawings.'
        },
        'Auditor': {
            scope: 'Independent Compliance',
            summary: 'Read-only oversight across all projects, approval chains, permission change histories, and immutable security audit logs with CSV export.',
            dashboardFocus: 'Denied access attempts, conflict radar warnings, approval turnaround times, CSV exports.'
        }
    };

    const STAGE_DETAILS = [
        {
            name: 'Foundation',
            code: 'STAGE 01',
            owner: 'Geotechnical & Site Supervisor',
            gate: 'Engineer + Project Manager Sign-Off',
            summary: 'Excavation, piling, soil bearing tests, and concrete curing verification prior to vertical erection.',
            checks: [
                'Geotechnical soil bearing report uploaded to Evidence Vault',
                'Reinforcement cage alignment inspected against Blueprint Rev 1.0',
                '28-day concrete cube compressive strength test logged'
            ]
        },
        {
            name: 'Structural Work',
            code: 'STAGE 02',
            owner: 'Structural Engineer & Supervisor',
            gate: 'Multi-Level Structural Sign-Off',
            summary: 'Primary steel frame, shear cores, post-tensioned floor slabs, and seismic load-path verification.',
            checks: [
                'Rebar spacing tolerances verified per structural drawings',
                'Laser plumb & verticality survey documented',
                'Non-destructive weld and concrete integrity tests archived'
            ]
        },
        {
            name: 'Roofing',
            code: 'STAGE 03',
            owner: 'Envelope & Field Supervisor',
            gate: 'Waterproofing & Structural Clearance',
            summary: 'Thermal insulation, membrane waterproofing, drainage scuppers, and solar mounting frames.',
            checks: [
                '72-hour ponding water-tightness test completed',
                'Parapet flashing and expansion joints sealed',
                'Rooftop mechanical plinths load-certified'
            ]
        },
        {
            name: 'Electrical',
            code: 'STAGE 04',
            owner: 'MEP Lead & Site Supervisor',
            gate: 'MEP Engineer + PM Clearance',
            summary: 'High/low tension distribution panels, busbar risers, earthing grids, and emergency backup switching.',
            checks: [
                'Insulation resistance (Megger) test recorded per floor',
                'Switchgear thermal imaging report attached',
                'Backup generator automatic transfer switch (ATS) tested'
            ]
        },
        {
            name: 'Plumbing',
            code: 'STAGE 05',
            owner: 'MEP Lead & Site Supervisor',
            gate: 'Hydrostatic & Municipal Clearance',
            summary: 'Potable risers, fire-suppression standpipes, greywater recycling, and stormwater retention.',
            checks: [
                '10-bar hydrostatic pressure test held for 24 hours with zero drop',
                'Fire hydrant riser flow-rate certification attached',
                'Backflow prevention assemblies verified'
            ]
        },
        {
            name: 'Finishing',
            code: 'STAGE 06',
            owner: 'Architectural Supervisor',
            gate: 'Quality Assurance Walkthrough',
            summary: 'Facade glazing, acoustic partitions, flooring tolerances, fire-rated doors, and interior fit-out.',
            checks: [
                'Curtain wall air/water infiltration check passed',
                'Floor flatness and ADA ramp gradient verified',
                'Snag list items closed with photographic proof'
            ]
        },
        {
            name: 'Final Inspection',
            code: 'STAGE 07',
            owner: 'Owner, PM & Compliance Auditor',
            gate: 'Final Commissioning & Handover',
            summary: 'Full regulatory compliance review, audit trail export, digital handover, and occupancy sign-off.',
            checks: [
                'All 6 preceding stages hold verified Approved status',
                'Zero unresolved critical security or approval bottlenecks',
                'Complete CSV compliance dossier & Evidence Vault archived'
            ]
        }
    ];

    function initMobileDrawer() {
        const openBtn = document.getElementById('openMobileMenu');
        const closeBtn = document.getElementById('closeMobileMenu');
        const drawer = document.getElementById('mobileDrawer');
        const backdrop = document.getElementById('mobileBackdrop');

        if (!drawer || !openBtn) return;
        const close = () => drawer.classList.remove('open');
        openBtn.addEventListener('click', () => drawer.classList.add('open'));
        if (closeBtn) closeBtn.addEventListener('click', close);
        if (backdrop) backdrop.addEventListener('click', close);
        drawer.querySelectorAll('a').forEach((link) => link.addEventListener('click', close));
    }

    function hydrateHeroMetrics() {
        const metrics = window.BuildFlowStore.getPortfolioMetrics();
        const projects = window.BuildFlowStore.getProjects();
        const activeEl = document.getElementById('heroMetricProjects');
        const progressEl = document.getElementById('heroMetricProgress');
        const approvalsEl = document.getElementById('heroMetricApprovals');

        if (activeEl) activeEl.textContent = String(metrics.totalProjects).padStart(2, '0');
        if (progressEl) progressEl.textContent = `${metrics.avgPortfolioProgress}%`;
        if (approvalsEl) approvalsEl.textContent = String(metrics.pendingApprovals).padStart(2, '0');

        // Hydrate top featured project card
        const featured = projects[0];
        if (featured) {
            const health = window.BuildFlowStore.calculateProjectHealth(featured);
            const nameEl = document.getElementById('heroFeaturedName');
            const healthEl = document.getElementById('heroFeaturedHealth');
            const codeEl = document.getElementById('heroFeaturedCode');
            if (nameEl) nameEl.textContent = featured.name;
            if (healthEl) healthEl.textContent = `${health}/100`;
            if (codeEl) codeEl.textContent = featured.code;
        }

        // Check active session to update header CTA
        const currentUser = window.BuildFlowAuth.getCurrentUser();
        if (currentUser) {
            const headerActions = document.getElementById('headerAuthActions');
            if (headerActions) {
                headerActions.innerHTML = `
          <a href="dashboard.html" class="btn btn-primary btn-sm">
            <i data-lucide="layout-dashboard"></i>
            Open Workspace (${currentUser.role})
          </a>
        `;
            }
        }
    }

    function initRoleExplorer() {
        const tabsWrap = document.getElementById('rbacTabs');
        const detailWrap = document.getElementById('rbacDetail');
        if (!tabsWrap || !detailWrap) return;

        const permissionsMatrix = window.BuildFlowStore.getPermissions();
        const permDefs = window.BuildFlowStore.PERMISSION_LIST;
        let activeRole = 'Owner';

        function render() {
            tabsWrap.innerHTML = window.BuildFlowStore.ROLES.map((role) => `
        <button type="button" class="rbac-tab ${role === activeRole ? 'active' : ''}" data-role="${role}">
          <div>
            <span class="rbac-tab__name">${role}</span>
            <span class="rbac-tab__scope">${ROLE_DESCRIPTIONS[role].scope}</span>
          </div>
          <i data-lucide="chevron-right" style="width:16px;height:16px;"></i>
        </button>
      `).join('');

            const rolePerms = permissionsMatrix[activeRole] || {};
            const allowedCount = permDefs.filter((p) => rolePerms[p.key]).length;
            const meta = ROLE_DESCRIPTIONS[activeRole];

            detailWrap.innerHTML = `
        <div class="rbac-detail__top">
          <div>
            <span class="badge badge-forest">${meta.scope}</span>
            <h3 style="font-size:1.4rem;margin-top:8px;">${activeRole}</h3>
            <p style="color:var(--concrete-500);margin-top:6px;font-size:0.92rem;">${meta.summary}</p>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div class="mono" style="font-size:1.35rem;font-weight:700;color:var(--forest-900);">${allowedCount}/${permDefs.length}</div>
            <div class="mono" style="font-size:0.7rem;color:var(--concrete-500);text-transform:uppercase;">Permissions</div>
          </div>
        </div>

        <div class="perm-grid">
          ${permDefs.map((p) => {
                const allowed = Boolean(rolePerms[p.key]);
                return `
              <div class="perm-chip ${allowed ? 'perm-chip--allowed' : 'perm-chip--denied'}">
                <i data-lucide="${allowed ? 'check-circle-2' : 'x-circle'}"></i>
                <span>${p.label}</span>
              </div>
            `;
            }).join('')}
        </div>

        <div class="notice-box notice-box--forest">
          <i data-lucide="layout-dashboard"></i>
          <div>
            <strong>Role-Specific Dashboard View:</strong> ${meta.dashboardFocus}
          </div>
        </div>
      `;

            tabsWrap.querySelectorAll('.rbac-tab').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeRole = btn.getAttribute('data-role');
                    render();
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    function initWorkflowExplorer() {
        const stepper = document.getElementById('workflowStepper');
        const panel = document.getElementById('workflowPanel');
        if (!stepper || !panel) return;

        let activeIndex = 0;

        function render() {
            stepper.innerHTML = STAGE_DETAILS.map((stg, idx) => `
        <button type="button" class="stage-pill ${idx === activeIndex ? 'active' : ''}" data-stage-idx="${idx}">
          <span class="stage-pill__num">${stg.code}</span>
          <span class="stage-pill__title">${stg.name}</span>
        </button>
      `).join('');

            const stage = STAGE_DETAILS[activeIndex];
            panel.innerHTML = `
        <div>
          <span class="badge badge-forest">${stage.code}</span>
          <h3 style="font-size:1.4rem;margin:10px 0 8px;">${stage.name}</h3>
          <p style="color:var(--concrete-500);font-size:0.93rem;">${stage.summary}</p>
          <ul class="workflow-checklist">
            ${stage.checks.map((item) => `
              <li>
                <i data-lucide="check-square"></i>
                <span>${item}</span>
              </li>
            `).join('')}
          </ul>
        </div>
        <div class="workflow-gate">
          <div class="eyebrow">Stage Governance Gate</div>
          <div>
            <div class="mono" style="font-size:0.72rem;color:var(--concrete-500);text-transform:uppercase;">Responsible Lead</div>
            <div style="font-weight:600;margin-top:2px;">${stage.owner}</div>
          </div>
          <div>
            <div class="mono" style="font-size:0.72rem;color:var(--concrete-500);text-transform:uppercase;">Required Sign-Off</div>
            <div style="font-weight:600;margin-top:2px;color:var(--forest-900);">${stage.gate}</div>
          </div>
          <div style="margin-top:auto;padding-top:12px;border-top:1px solid var(--concrete-200);font-size:0.82rem;color:var(--concrete-500);">
            Every checklist completion, evidence upload, approval, or rejection automatically writes an audit entry.
          </div>
        </div>
      `;

            stepper.querySelectorAll('.stage-pill').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeIndex = Number(btn.getAttribute('data-stage-idx'));
                    render();
                });
            });

            if (window.lucide) window.lucide.createIcons();
        }

        render();
    }

    function initAnalyticsPreview() {
        const canvas = document.getElementById('landingProgressChart');
        const healthFeed = document.getElementById('landingHealthFeed');
        const projects = window.BuildFlowStore.getProjects();

        if (healthFeed) {
            healthFeed.innerHTML = projects.map((p) => {
                const score = window.BuildFlowStore.calculateProjectHealth(p);
                const avgProgress = Math.round(
                    p.stages.reduce((acc, s) => acc + s.progress, 0) / p.stages.length
                );
                const badgeClass = score >= 80 ? 'badge-success' : score >= 60 ? 'badge-amber' : 'badge-red';
                return `
          <div class="health-row">
            <div class="health-row__top">
              <span>${p.name}</span>
              <span class="badge ${badgeClass}">Health ${score}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${score < 70 ? 'progress-fill--amber' : ''}" style="width:${avgProgress}%"></div>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;font-size:0.75rem;color:var(--concrete-500);" class="mono">
              <span>${p.code} • ${p.status}</span>
              <span>${avgProgress}% Stages Complete</span>
            </div>
          </div>
        `;
            }).join('');
        }

        if (canvas && window.Chart) {
            const labels = projects.map((p) => p.code);
            const progressData = projects.map((p) =>
                Math.round(p.stages.reduce((acc, s) => acc + s.progress, 0) / p.stages.length)
            );
            const healthData = projects.map((p) => window.BuildFlowStore.calculateProjectHealth(p));

            new window.Chart(canvas.getContext('2d'), {
                type: 'bar',
                data: {
                    labels,
                    datasets: [
                        {
                            label: 'Stage Completion (%)',
                            data: progressData,
                            backgroundColor: '#143b2b',
                            borderRadius: 3,
                            barPercentage: 0.58
                        },
                        {
                            label: 'Health Score (0-100)',
                            data: healthData,
                            backgroundColor: '#c26d0a',
                            borderRadius: 3,
                            barPercentage: 0.58
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: {
                                font: { family: "'JetBrains Mono', monospace", size: 11 },
                                color: '#393f3b'
                            }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            max: 100,
                            grid: { color: '#e2e0d8' },
                            ticks: {
                                font: { family: "'JetBrains Mono', monospace", size: 11 },
                                color: '#626764'
                            }
                        },
                        x: {
                            grid: { display: false },
                            ticks: {
                                font: { family: "'JetBrains Mono', monospace", size: 11 },
                                color: '#393f3b'
                            }
                        }
                    }
                }
            });
        }
    }

    function initFieldTools() {
        const concreteForm = document.getElementById('concreteEstimatorForm');
        const delayForm = document.getElementById('delayEstimatorForm');
        if (!concreteForm || !delayForm) return;

        const currency = new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            maximumFractionDigits: 0
        });
        const volume = (value) => `${value.toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })} m³`;

        function calculateConcrete() {
            const length = document.getElementById('pourLength').valueAsNumber;
            const width = document.getElementById('pourWidth').valueAsNumber;
            const depth = document.getElementById('pourDepth').valueAsNumber;
            const waste = document.getElementById('pourWaste').valueAsNumber;
            const truckCapacity = document.getElementById('truckCapacity').valueAsNumber;
            const result = document.getElementById('concreteEstimate');
            const volumeOutput = document.getElementById('concreteVolume');
            const trucksOutput = document.getElementById('concreteTrucks');
            const note = document.getElementById('concreteEstimateNote');

            if (!concreteForm.checkValidity()
                || ![length, width, depth, waste, truckCapacity].every(Number.isFinite)) {
                volumeOutput.textContent = '—';
                trucksOutput.textContent = '—';
                note.textContent = 'Enter valid dimensions, waste allowance, and truck capacity.';
                result.classList.add('field-tool-result--invalid');
                return;
            }

            const baseVolume = length * width * (depth / 100);
            const orderVolume = baseVolume * (1 + waste / 100);
            if (!Number.isFinite(orderVolume) || orderVolume <= 0) {
                volumeOutput.textContent = '—';
                trucksOutput.textContent = '—';
                note.textContent = 'These dimensions are too large to calculate safely.';
                result.classList.add('field-tool-result--invalid');
                return;
            }

            volumeOutput.textContent = volume(orderVolume);
            const truckloads = Math.ceil(orderVolume / truckCapacity);
            trucksOutput.textContent = `${truckloads} ${truckloads === 1 ? 'load' : 'loads'}`;
            note.textContent = `Base ${volume(baseVolume)} plus ${waste}% waste allowance.`;
            result.classList.remove('field-tool-result--invalid');
        }

        function calculateDelay() {
            const days = document.getElementById('delayDays').valueAsNumber;
            const dailyCost = document.getElementById('dailySiteCost').valueAsNumber;
            const budget = document.getElementById('contractBudget').valueAsNumber;
            const result = document.getElementById('delayEstimate');
            const costOutput = document.getElementById('delayCost');
            const shareOutput = document.getElementById('delayBudgetShare');
            const note = document.getElementById('delayEstimateNote');

            if (!delayForm.checkValidity()
                || ![days, dailyCost, budget].every(Number.isFinite)) {
                costOutput.textContent = '—';
                shareOutput.textContent = '—';
                note.textContent = 'Enter a valid delay, daily overhead, and contract budget.';
                result.classList.add('field-tool-result--invalid');
                return;
            }

            const exposure = days * dailyCost;
            const budgetShare = (exposure / budget) * 100;
            if (!Number.isFinite(exposure) || !Number.isFinite(budgetShare)) {
                costOutput.textContent = '—';
                shareOutput.textContent = '—';
                note.textContent = 'These values are too large to calculate safely.';
                result.classList.add('field-tool-result--invalid');
                return;
            }

            costOutput.textContent = currency.format(exposure);
            shareOutput.textContent = `${budgetShare.toFixed(2)}%`;
            note.textContent = `${days} days × ${currency.format(dailyCost)} daily overhead; excludes contractual penalties and indirect costs.`;
            result.classList.remove('field-tool-result--invalid');
        }

        concreteForm.addEventListener('submit', (event) => {
            event.preventDefault();
            calculateConcrete();
        });
        concreteForm.addEventListener('input', calculateConcrete);
        delayForm.addEventListener('submit', (event) => {
            event.preventDefault();
            calculateDelay();
        });
        delayForm.addEventListener('input', calculateDelay);
        calculateConcrete();
        calculateDelay();
    }

    function initAuditPreview() {
        const container = document.getElementById('landingAuditRows');
        if (!container) return;
        const logs = window.BuildFlowStore.getAuditLogs().slice(0, 5);

        container.innerHTML = logs.map((log) => {
            const isAllow = log.decision === 'ALLOW';
            return `
        <div class="audit-preview__row">
          <span class="decision-pill ${isAllow ? 'decision-pill--allow' : 'decision-pill--deny'}">${log.decision}</span>
          <div>
            <div style="color:#ffffff;font-weight:600;">${log.action}</div>
            <div style="color:rgba(255,255,255,0.58);font-size:0.72rem;">${log.user} (${log.role}) → ${log.resource}</div>
          </div>
          <span style="color:rgba(255,255,255,0.48);font-size:0.7rem;">perm:${log.permissionChecked}</span>
        </div>
      `;
        }).join('');
    }

    function bindResetDemoBtn() {
        const btn = document.getElementById('resetDemoLandingBtn');
        if (!btn) return;
        btn.addEventListener('click', () => {
            window.BuildFlowStore.resetDemoData();
            window.BuildFlowAuth.showToast('Demo Workspace Reset', 'Seeded projects, permissions, and audit logs restored.', 'forest');
            setTimeout(() => window.location.reload(), 650);
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        initMobileDrawer();
        hydrateHeroMetrics();
        initRoleExplorer();
        initWorkflowExplorer();
        initAnalyticsPreview();
        initFieldTools();
        initAuditPreview();
        bindResetDemoBtn();
        if (window.lucide) window.lucide.createIcons();
    });
})();