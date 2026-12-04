/* ==========================================================================
   BUILDFLOW — CHART.JS ANALYTICS BUILDERS (WITH OFFLINE SVG FALLBACK)
   Uses Chart.js when available; automatically renders crisp live SVG charts
   if the CDN is blocked or offline.
   ========================================================================== */

(function (global) {
    'use strict';

    const chartInstances = {};

    function destroyIfExists(id) {
        if (chartInstances[id]) {
            chartInstances[id].destroy();
            delete chartInstances[id];
        }
    }

    function esc(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /* ------------------------------------------------------------------------
       OFFLINE FALLBACK 1: GROUPED BAR CHART (PROGRESS VS HEALTH)
       ------------------------------------------------------------------------ */
    function renderFallbackBarChart(canvas, labels, progressValues, healthValues) {
        const wrap = canvas.parentElement;
        if (!wrap) return;

        if (!labels.length) {
            wrap.innerHTML = `<div class="empty-state"><p>No project records available to chart.</p></div>`;
            return;
        }

        wrap.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:14px;">
        <div style="display:flex;flex-direction:column;gap:12px;overflow-y:auto;padding-right:4px;">
          ${labels.map((code, i) => {
            const prog = Math.max(0, Math.min(100, progressValues[i] || 0));
            const health = Math.max(0, Math.min(100, healthValues[i] || 0));
            return `
              <div>
                <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:0.75rem;margin-bottom:5px;">
                  <strong>${esc(code)}</strong>
                  <span style="color:var(--concrete-500);">Progress ${prog}% • Health ${health}</span>
                </div>
                <div style="display:flex;flex-direction:column;gap:4px;">
                  <div style="height:10px;background:var(--concrete-200);border-radius:2px;overflow:hidden;">
                    <div style="height:100%;width:${prog}%;background:#143b2b;"></div>
                  </div>
                  <div style="height:10px;background:var(--concrete-200);border-radius:2px;overflow:hidden;">
                    <div style="height:100%;width:${health}%;background:#c26d0a;"></div>
                  </div>
                </div>
              </div>
            `;
        }).join('')}
        </div>
        <div style="display:flex;gap:16px;justify-content:center;font-family:var(--font-mono);font-size:0.72rem;color:var(--concrete-700);padding-top:8px;border-top:1px solid var(--concrete-200);">
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span style="width:10px;height:10px;background:#143b2b;display:inline-block;border-radius:2px;"></span>
            Stage Completion (%)
          </span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span style="width:10px;height:10px;background:#c26d0a;display:inline-block;border-radius:2px;"></span>
            Health Score
          </span>
        </div>
      </div>
    `;
    }

    /* ------------------------------------------------------------------------
       OFFLINE FALLBACK 2: SVG DONUT CHART (7-STAGE BREAKDOWN)
       ------------------------------------------------------------------------ */
    function renderFallbackDonutChart(canvas, segments) {
        const wrap = canvas.parentElement;
        if (!wrap) return;

        const total = segments.reduce((sum, s) => sum + s.value, 0);
        if (!total) {
            wrap.innerHTML = `<div class="empty-state"><p>No stage records available to chart.</p></div>`;
            return;
        }

        const radius = 58;
        const circumference = 2 * Math.PI * radius;
        let offset = 0;

        const arcs = segments
            .filter((s) => s.value > 0)
            .map((s) => {
                const dash = (s.value / total) * circumference;
                const arc = `
          <circle
            cx="75" cy="75" r="${radius}"
            fill="transparent"
            stroke="${s.color}"
            stroke-width="20"
            stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
            stroke-dashoffset="${(-offset).toFixed(2)}"
            transform="rotate(-90 75 75)"
          />
        `;
                offset += dash;
                return arc;
            })
            .join('');

        wrap.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:16px;">
        <div style="position:relative;width:150px;height:150px;">
          <svg viewBox="0 0 150 150" width="150" height="150" aria-label="7-Stage Execution Breakdown">
            ${arcs}
          </svg>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:var(--font-mono);">
            <strong style="font-size:1.35rem;color:var(--concrete-900);">${total}</strong>
            <span style="font-size:0.66rem;color:var(--concrete-500);text-transform:uppercase;">Stages</span>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px 14px;font-family:var(--font-mono);font-size:0.72rem;color:var(--concrete-700);">
          ${segments.map((s) => `
            <span style="display:inline-flex;align-items:center;gap:6px;">
              <span style="width:10px;height:10px;background:${s.color};display:inline-block;border-radius:2px;"></span>
              ${esc(s.label)} (${s.value})
            </span>
          `).join('')}
        </div>
      </div>
    `;
    }

    /* ------------------------------------------------------------------------
       PUBLIC CHART RENDERERS
       ------------------------------------------------------------------------ */
    function renderProjectProgressChart(canvasId, projects) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        const list = Array.isArray(projects) ? projects : [];
        const labels = list.map((p) => p.code);
        const progressValues = list.map((p) => {
            const stages = p.stages || [];
            return stages.length
                ? Math.round(stages.reduce((acc, s) => acc + (Number(s.progress) || 0), 0) / stages.length)
                : 0;
        });
        const healthValues = list.map((p) => global.BuildFlowStore.calculateProjectHealth(p));

        if (!global.Chart) {
            renderFallbackBarChart(canvas, labels, progressValues, healthValues);
            return;
        }

        destroyIfExists(canvasId);
        chartInstances[canvasId] = new global.Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Stage Completion (%)',
                        data: progressValues,
                        backgroundColor: '#143b2b',
                        borderRadius: 3,
                        barPercentage: 0.6
                    },
                    {
                        label: 'Health Score',
                        data: healthValues,
                        backgroundColor: '#c26d0a',
                        borderRadius: 3,
                        barPercentage: 0.6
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
                        ticks: { font: { family: "'JetBrains Mono', monospace", size: 11 }, color: '#626764' }
                    },
                    x: {
                        grid: { display: false },
                        ticks: { font: { family: "'JetBrains Mono', monospace", size: 11 }, color: '#393f3b' }
                    }
                }
            }
        });
    }

    function renderStageStatusChart(canvasId, projects) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        let completed = 0;
        let inProgress = 0;
        let notStarted = 0;
        let rejected = 0;

        (projects || []).forEach((p) => {
            (p.stages || []).forEach((s) => {
                if (s.approvalStatus === 'Rejected') {
                    rejected++;
                } else if (s.status === 'Completed') {
                    completed++;
                } else if (s.status === 'In Progress') {
                    inProgress++;
                } else {
                    notStarted++;
                }
            });
        });

        const segments = [
            { label: 'Completed', value: completed, color: '#143b2b' },
            { label: 'In Progress', value: inProgress, color: '#c26d0a' },
            { label: 'Not Started', value: notStarted, color: '#c8c5bc' },
            { label: 'Rejected / Rework', value: rejected, color: '#b42318' }
        ];

        if (!global.Chart) {
            renderFallbackDonutChart(canvas, segments);
            return;
        }

        destroyIfExists(canvasId);
        chartInstances[canvasId] = new global.Chart(canvas.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: segments.map((s) => s.label),
                datasets: [
                    {
                        data: segments.map((s) => s.value),
                        backgroundColor: segments.map((s) => s.color),
                        borderWidth: 2,
                        borderColor: '#ffffff'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '64%',
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            padding: 14,
                            font: { family: "'JetBrains Mono', monospace", size: 11 },
                            color: '#393f3b'
                        }
                    }
                }
            }
        });
    }

    global.BuildFlowCharts = {
        renderProjectProgressChart,
        rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63: renderProjectProgressChart,
        renderStageStatusChart
    };
})(window);