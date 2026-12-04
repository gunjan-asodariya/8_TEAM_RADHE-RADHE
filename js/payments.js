(function () {
    'use strict';

    const store = window.BuildFlowStore;
    const esc = (value) => window.BuildFlowApp.escapeHtml(value);
    const statusClass = (status) => {
        if (status === 'Paid') return 'badge-success';
        if (status === 'Overdue') return 'badge-red';
        return 'badge-amber';
    };

    function initPaymentsPage() {
        const user = window.BuildFlowApp.initShell({
            activeNav: 'payments',
            pageTitle: 'Payments & Payables',
            breadcrumb: 'Finance'
        });
        if (!user) return;

        const projectMap = new Map(store.getProjects().map((project) => [project.id, project]));
        const projectFilter = document.getElementById('paymentProjectFilter');
        projectFilter.innerHTML += store.getProjects().map((project) =>
            `<option value="${esc(project.id)}">${esc(project.code)} — ${esc(project.name)}</option>`
        ).join('');

        function getPayments() {
            return store.getPayments().map((payment) => ({
                ...payment,
                project: projectMap.get(payment.projectId)
            }));
        }

        function render() {
            const payments = getPayments();
            const outstanding = payments
                .filter((payment) => payment.status !== 'Paid')
                .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
            const overdue = payments.filter((payment) => payment.status === 'Overdue');
            const paid = payments.filter((payment) => payment.status === 'Paid');
            const paidTotal = paid.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
            const today = new Date().toISOString().slice(0, 10);
            const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
            const dueSoon = payments.filter((payment) =>
                payment.status === 'Pending' && payment.dueDate >= today && payment.dueDate <= nextWeek
            );

            document.getElementById('paymentsSummaryStrip').innerHTML = `
                <article class="kpi-card">
                    <div class="kpi-card__top"><span class="kpi-card__label">Outstanding</span><span class="kpi-card__icon kpi-card__icon--amber"><i data-lucide="wallet"></i></span></div>
                    <div class="kpi-card__value">${window.BuildFlowApp.formatCurrency(outstanding)}</div>
                    <div class="kpi-card__meta">Pending and overdue payables</div>
                </article>
                <article class="kpi-card">
                    <div class="kpi-card__top"><span class="kpi-card__label">Overdue</span><span class="kpi-card__icon kpi-card__icon--red"><i data-lucide="alarm-clock"></i></span></div>
                    <div class="kpi-card__value">${String(overdue.length).padStart(2, '0')}</div>
                    <div class="kpi-card__meta">${window.BuildFlowApp.formatCurrency(overdue.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))} requires attention</div>
                </article>
                <article class="kpi-card">
                    <div class="kpi-card__top"><span class="kpi-card__label">Due Soon</span><span class="kpi-card__icon"><i data-lucide="calendar-clock"></i></span></div>
                    <div class="kpi-card__value">${String(dueSoon.length).padStart(2, '0')}</div>
                    <div class="kpi-card__meta">Due within the next 7 days</div>
                </article>
                <article class="kpi-card">
                    <div class="kpi-card__top"><span class="kpi-card__label">Paid to Date</span><span class="kpi-card__icon"><i data-lucide="badge-indian-rupee"></i></span></div>
                    <div class="kpi-card__value">${window.BuildFlowApp.formatCurrency(paidTotal)}</div>
                    <div class="kpi-card__meta">${paid.length} recorded settlements</div>
                </article>
            `;

            const query = document.getElementById('paymentSearch').value.trim().toLowerCase();
            const projectId = projectFilter.value;
            const status = document.getElementById('paymentStatusFilter').value;
            const filtered = payments.filter((payment) => {
                const searchText = [
                    payment.vendor,
                    payment.description,
                    payment.id,
                    payment.reference,
                    payment.project?.name,
                    payment.project?.code
                ].join(' ').toLowerCase();
                return (!query || searchText.includes(query))
                    && (projectId === 'ALL' || payment.projectId === projectId)
                    && (status === 'ALL' || payment.status === status);
            }).sort((a, b) => {
                const aTime = new Date(a.dueDate).getTime() || 0;
                const bTime = new Date(b.dueDate).getTime() || 0;
                return aTime - bTime;
            });

            const tbody = document.getElementById('paymentsTableBody');
            tbody.innerHTML = filtered.length ? filtered.map((payment) => `
                <tr>
                    <td><span class="payments-table__name">${esc(payment.vendor)}</span><span class="payments-table__meta">${esc(payment.description)} · ${esc(payment.id)}</span></td>
                    <td>${esc(payment.project?.code || 'Unassigned')}<span class="payments-table__meta">${esc(payment.project?.name || 'Project no longer exists')}</span></td>
                    <td>${window.BuildFlowApp.formatDate(payment.dueDate)}</td>
                    <td><span class="badge ${statusClass(payment.status)}">${esc(payment.status)}</span></td>
                    <td class="payments-amount">${window.BuildFlowApp.formatCurrency(payment.amount)}</td>
                    <td>${payment.status === 'Paid'
                        ? `${esc(payment.method || 'Recorded')}<span class="payments-table__meta">${esc(payment.reference || 'No reference')}</span>`
                        : '<span class="payments-table__meta">Not settled</span>'}</td>
                    <td>${payment.status !== 'Paid'
                        ? `<button type="button" class="btn btn-secondary btn-sm payment-action" data-mark-paid="${esc(payment.id)}">Mark paid</button>`
                        : '<span class="payments-table__meta">Complete</span>'}</td>
                </tr>
            `).join('') : `
                <tr><td colspan="7"><div class="empty-state"><i data-lucide="receipt"></i><h4>No payables found</h4><p>Try changing your filters or record a new payable.</p></div></td></tr>
            `;

            document.querySelectorAll('[data-mark-paid]').forEach((button) => {
                button.addEventListener('click', () => markPaid(button.getAttribute('data-mark-paid')));
            });
            if (window.lucide) window.lucide.createIcons();
        }

        function markPaid(paymentId) {
            const authorization = window.BuildFlowPermissions.authorizeAction({
                permission: 'edit',
                actionName: 'Record Payment Settlement',
                resource: paymentId
            });
            if (!authorization.allowed) return;

            const payments = store.getPayments();
            const payment = payments.find((item) => item.id === paymentId);
            if (!payment || payment.status === 'Paid') {
                window.BuildFlowAuth.showToast('Payment Not Updated', 'This payable is no longer available or has already been settled.', 'amber');
                render();
                return;
            }

            payment.status = 'Paid';
            payment.method = 'Manual Record';
            payment.reference = `DEMO-${Date.now().toString().slice(-8)}`;
            payment.paidAt = new Date().toISOString();
            const result = store.savePayments(payments);
            if (!result.ok) {
                window.BuildFlowAuth.showToast('Unable to Save', result.error, 'red');
                return;
            }
            store.appendAuditLog({
                user: user.name,
                role: user.role,
                action: 'Record Payment Settlement',
                resource: paymentId,
                permissionChecked: 'edit',
                decision: 'ALLOW',
                explanation: 'Payment status manually recorded in the local demo ledger; no funds were transferred.'
            });
            window.BuildFlowAuth.showToast('Settlement Recorded', 'The payable was marked paid in this browser demo.', 'forest');
            render();
        }

        function openRecordForm() {
            const authorization = window.BuildFlowPermissions.authorizeAction({
                permission: 'create',
                actionName: 'Record Project Payable',
                resource: 'Payments Ledger'
            });
            if (!authorization.allowed) return;

            const projects = store.getProjects();
            if (!projects.length) {
                window.BuildFlowAuth.showToast('No Projects Found', 'Create a project before recording a payable.', 'amber');
                return;
            }
            const bodyHtml = `
                <form id="recordPayableForm" novalidate>
                    <div class="form-grid-2">
                        <div class="form-group">
                            <label class="form-label" for="payableProject">Project *</label>
                            <select class="form-control" id="payableProject" required>
                                ${projects.map((project) => `<option value="${esc(project.id)}">${esc(project.code)} — ${esc(project.name)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label" for="payableVendor">Vendor *</label>
                            <input class="form-control" id="payableVendor" maxlength="100" required />
                        </div>
                        <div class="form-group">
                            <label class="form-label" for="payableDescription">Description *</label>
                            <input class="form-control" id="payableDescription" maxlength="160" required />
                        </div>
                        <div class="form-group">
                            <label class="form-label" for="payableAmount">Amount (INR) *</label>
                            <input class="form-control" id="payableAmount" type="number" min="0.01" step="0.01" required />
                        </div>
                        <div class="form-group">
                            <label class="form-label" for="payableDueDate">Due date *</label>
                            <input class="form-control" id="payableDueDate" type="date" required />
                        </div>
                    </div>
                    <p class="payments-demo-note">This creates a pending record only. It will not charge or pay anyone.</p>
                </form>
            `;
            window.BuildFlowApp.openModal({
                title: 'Record a Project Payable',
                bodyHtml,
                footerHtml: '<button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button><button type="submit" form="recordPayableForm" class="btn btn-primary btn-sm">Save Payable</button>'
            });

            document.getElementById('recordPayableForm').addEventListener('submit', (event) => {
                event.preventDefault();
                const vendor = document.getElementById('payableVendor').value.trim();
                const description = document.getElementById('payableDescription').value.trim();
                const amount = Number(document.getElementById('payableAmount').value);
                const dueDate = document.getElementById('payableDueDate').value;
                const projectId = document.getElementById('payableProject').value;
                if (!vendor || !description || !Number.isFinite(amount) || amount <= 0 || !dueDate || Number.isNaN(Date.parse(`${dueDate}T00:00:00`))) {
                    window.BuildFlowAuth.showToast('Check Payable Details', 'Enter a vendor, description, valid due date, and amount greater than zero.', 'amber');
                    return;
                }

                const payments = store.getPayments();
                const numericIds = payments.map((item) => /^PAY-(\d+)$/.exec(String(item.id || ''))).filter(Boolean).map((match) => Number(match[1]));
                const nextId = numericIds.length ? Math.max(...numericIds) + 1 : 1;
                payments.unshift({
                    id: `PAY-${String(nextId).padStart(4, '0')}`,
                    projectId,
                    vendor,
                    description,
                    amount,
                    dueDate,
                    status: dueDate < new Date().toISOString().slice(0, 10) ? 'Overdue' : 'Pending',
                    method: '',
                    reference: '',
                    createdAt: new Date().toISOString(),
                    paidAt: null
                });
                const result = store.savePayments(payments);
                if (!result.ok) {
                    window.BuildFlowAuth.showToast('Unable to Save', result.error, 'red');
                    return;
                }
                store.appendAuditLog({
                    user: user.name,
                    role: user.role,
                    action: 'Record Project Payable',
                    resource: `PAY-${String(nextId).padStart(4, '0')}`,
                    permissionChecked: 'create',
                    decision: 'ALLOW',
                    explanation: 'Pending payable added to the local demo ledger.'
                });
                window.BuildFlowApp.closeModal();
                window.BuildFlowAuth.showToast('Payable Recorded', 'A pending item was added to the local ledger.', 'forest');
                render();
            });
        }

        document.getElementById('paymentSearch').addEventListener('input', render);
        projectFilter.addEventListener('change', render);
        document.getElementById('paymentStatusFilter').addEventListener('change', render);
        document.getElementById('recordPaymentBtn').addEventListener('click', openRecordForm);
        document.getElementById('exportPaymentsBtn').addEventListener('click', () => {
            const rows = getPayments().map((payment) => [
                payment.id,
                payment.project?.code || '',
                payment.project?.name || '',
                payment.vendor,
                payment.description,
                payment.dueDate,
                payment.status,
                payment.amount,
                payment.method,
                payment.reference
            ]);
            window.BuildFlowApp.exportCSV(
                'buildflow-payments.csv',
                ['ID', 'Project Code', 'Project', 'Vendor', 'Description', 'Due Date', 'Status', 'Amount INR', 'Settlement Method', 'Reference'],
                rows
            );
        });

        render();
    }

    document.addEventListener('DOMContentLoaded', initPaymentsPage);
})();
