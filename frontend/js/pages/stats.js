import { api } from '../api.js';
import { calcMvpScore, calcTotals, identifyMvpAndLvp } from '../analytics.js';

/**
 * Модуль аналитики и статистики:
 * - Тоталы суммарного матча команды в KPI
 * - Горизонтальная лента персонажей, отсортированная по Smart MVP
 * - Индикатор MVP Points с тултипом расчета
 * - Статистически обоснованные бейджи статуса (устранены ложные срабатывания)
 * - 4 смысловые группы метрик и графики Chart.js
 */
export class StatsPage {
    constructor() {
        this.dashboardData = null;
        this.selectedProfileId = null;
        this.charts = {};

        this.initEvents();
    }

    initEvents() {
        document.addEventListener('v2_page-stats_opened', () => this.loadData());
        document.addEventListener('runsDataChanged', () => this.loadData());
        document.addEventListener('rosterChanged', () => this.loadData());

        // Переключение табов графиков
        document.querySelectorAll('[data-stats-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-stats-tab]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                const targetTab = btn.getAttribute('data-stats-tab');
                document.getElementById('pane-chart-line').style.display = targetTab === 'chart-line' ? 'block' : 'none';
                document.getElementById('pane-chart-bubble').style.display = targetTab === 'chart-bubble' ? 'block' : 'none';
                document.getElementById('pane-chart-table').style.display = targetTab === 'chart-table' ? 'block' : 'none';
            });
        });
    }

    async loadData() {
        try {
            this.dashboardData = await api.request('/api/stats/dashboard');
            this.renderGlobalKPI();
            this.renderRosterTape();

            const allProfiles = this.extractAllProfiles();
            if (allProfiles.length > 0) {
                // Если персонаж уже был выбран, обновляем его, иначе выбираем абсолютного MVP (первого в списке)
                const currentExists = allProfiles.find(p => p.id === this.selectedProfileId);
                const target = currentExists || allProfiles[0];
                this.selectCharacter(target);
            }
        } catch (e) {
            console.error("Ошибка загрузки аналитики:", e);
        }
    }

    extractAllProfiles() {
        if (!this.dashboardData || !this.dashboardData.roster) return [];
        const list = [];
        for (const [dist, profs] of Object.entries(this.dashboardData.roster)) {
            profs.forEach((p, idx) => {
                if (p) {
                    const mvp = calcMvpScore(p.stats);
                    list.push({ ...p, distName: dist, slotIndex: idx + 1, mvpScore: mvp });
                }
            });
        }
        return list;
    }

    renderGlobalKPI() {
        const all = this.extractAllProfiles();
        const totals = calcTotals(all);

        document.getElementById('kpi-team-avg').textContent = totals.avg.toLocaleString();
        document.getElementById('kpi-team-max').textContent = totals.max.toLocaleString();
        document.getElementById('kpi-team-min').textContent = totals.min.toLocaleString();
        document.getElementById('kpi-roster-count').textContent = `${all.length} / 15`;
    }

    renderRosterTape() {
        const tape = document.getElementById('stats-roster-tape');
        if (!tape) return;
        tape.innerHTML = '';

        const all = this.extractAllProfiles();
        if (all.length === 0) {
            tape.innerHTML = `<span class="text-muted" style="padding:10px;">В ростере пока нет назначенных персонажей</span>`;
            return;
        }

        // Сортировка ленты строго по убыванию Smart MVP Points
        all.sort((a, b) => b.mvpScore - a.mvpScore);

        const indicators = identifyMvpAndLvp(this.dashboardData.roster || {});

        all.forEach(p => {
            const isAbsMvp = p.id === indicators.absoluteMvpId;
            const isGroupMvp = indicators.groupMvpIds.includes(p.id);
            const isSelected = p.id === this.selectedProfileId;

            const card = document.createElement('div');
            card.className = `stats-tape-card ${isAbsMvp || isGroupMvp ? 'is-leader' : ''} ${isSelected ? 'active' : ''}`;
            card.id = `tape-card-${p.id}`;

            card.innerHTML = `
                <img src="${p.uma_image}" class="stats-tape-avatar" alt="${p.uma_name}">
                <div style="overflow:hidden; display:flex; flex-direction:column;">
                    <span style="font-size:12px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                        ${p.uma_name}
                    </span>
                    <span style="font-size:10px; color:var(--text-muted);">
                        ${p.distName} #${p.slotIndex} • <b style="color:#FBBF24;">MVP: ${p.mvpScore.toLocaleString()}</b>
                    </span>
                </div>
            `;

            card.addEventListener('click', () => {
                document.querySelectorAll('.stats-tape-card').forEach(c => c.classList.remove('active'));
                card.classList.add('active');
                this.selectCharacter(p);
            });

            tape.appendChild(card);
        });
    }

    selectCharacter(prof) {
        this.selectedProfileId = prof.id;

        const detail = document.getElementById('stats-detail-wrapper');
        detail.style.display = 'flex';

        // 1. Шапка профиля
        document.getElementById('stat-hero-img').src = prof.uma_image;
        document.getElementById('stat-hero-name').textContent = prof.uma_name;
        document.getElementById('stat-hero-desc').textContent = prof.description;
        document.getElementById('stat-hero-slot').textContent = `${prof.distName || 'Ростер'} #${prof.slotIndex || '1'}`;

        // 2. Расчет и отображение Smart MVP + обоснованных бейджей
        const indicators = identifyMvpAndLvp(this.dashboardData?.roster || {});
        const badgesContainer = document.getElementById('stat-hero-badges');
        badgesContainer.innerHTML = '';

        const m = prof.stats || {};
        const count = Number(m.count) || 0;
        const mvpScore = calcMvpScore(m);
        const mvpFormulaTooltip = "Smart MVP = (0.6×Avg + 0.25×Floor + 0.15×Peak) × (1 - CV/200) × Вес_опыта(N)";

        // Плашка Smart MVP с подробной подсказкой
        badgesContainer.innerHTML += `
            <span class="badge" style="background:rgba(245, 158, 11, 0.2); color:#FBBF24; border:1px solid #F59E0B;" title="${mvpFormulaTooltip}">
                👑 MVP Points: ${mvpScore.toLocaleString()}
            </span>
        `;

        // Бейдж роли в ростере (на основе формулы)
        if (prof.id === indicators.absoluteMvpId) {
            badgesContainer.innerHTML += `<span class="badge badge-brand" title="Абсолютный лидер команды по формуле Smart MVP">👑 ABSOLUTE MVP</span>`;
        } else if (indicators.groupMvpIds.includes(prof.id)) {
            badgesContainer.innerHTML += `<span class="badge badge-brand" title="Лидер дистанции ${prof.distName}">👑 Лидер ${prof.distName}</span>`;
        } else if (prof.id === indicators.absoluteLvpId) {
            badgesContainer.innerHTML += `<span class="badge badge-danger" title="Самый низкий показатель боевой эффективности в команде">⚠️ TEAM LVP</span>`;
        } else if (indicators.groupLvpIds.includes(prof.id)) {
            badgesContainer.innerHTML += `<span class="badge badge-warning" title="Аутсайдер дистанции ${prof.distName}">🔻 LVP ${prof.distName}</span>`;
        }

        // Статистически обоснованные бейджи надежности и тренда
        if (count < 3) {
            badgesContainer.innerHTML += `<span class="badge badge-warning" title="Меньше 3 забегов: выборка еще не созрела">⚠️ Мало забегов (${count})</span>`;
        } else {
            if (count >= 5 && m.stability >= 80) {
                badgesContainer.innerHTML += `<span class="badge badge-success" title="Забегов >= 5 и надежность >= 80%: минимальный риск провала">🛡️ Надежный оплот</span>`;
            }
            if (count >= 5 && m.trend_slope >= 20) {
                badgesContainer.innerHTML += `<span class="badge badge-success" title="Забегов >= 5 и устойчивый рост результатов">📈 Восходящий тренд</span>`;
            } else if (count >= 5 && m.fatigue_index <= -30) {
                badgesContainer.innerHTML += `<span class="badge badge-danger" title="Падение показателей за последние 10 забегов">📉 Спад формы</span>`;
            }
        }

        // 3. Смысловая группировка 20+ метрик
        this.renderMetricsGroups(m, mvpScore, mvpFormulaTooltip);

        // 4. Графики и таблица забегов
        this.renderCharts(prof);
        this.renderRunsTable(prof.history || [], m.avg || 0);
    }

    renderMetricsGroups(m, mvpScore, mvpTooltip) {
        const container = document.getElementById('stats-metrics-quad');
        if (!container) return;

        const cell = (title, val, color = '', tooltip = '') => `
            <div class="metric-cell" ${tooltip ? `title="${tooltip}"` : ''}>
                <span class="metric-cell-title">${title}</span>
                <span class="metric-cell-val" ${color ? `style="color:${color};"` : ''}>${val}</span>
            </div>
        `;

        container.innerHTML = `
            <!-- Группа 1: Ядро боевой мощи -->
            <div class="metric-group-card">
                <div class="metric-group-header">
                    <span>⚔️ Базовая боевая мощь (Core)</span>
                    <span class="text-muted" style="font-size:12px;">Забегов: ${m.count || 0}</span>
                </div>
                <div class="metric-items-subgrid">
                    ${cell('Smart MVP', mvpScore.toLocaleString(), '#FBBF24', mvpTooltip)}
                    ${cell('Средний PTS', (m.avg || 0).toLocaleString(), 'var(--color-success)')}
                    ${cell('Медиана', (m.median || 0).toLocaleString(), 'var(--color-warning)')}
                    ${cell('Рекорд (Max)', (m.max || 0).toLocaleString(), 'var(--accent-brand)')}
                    ${cell('Минимум (Min)', (m.min || 0).toLocaleString(), 'var(--color-danger)')}
                    ${cell('Объем забегов', m.count || 0)}
                </div>
            </div>

            <!-- Группа 2: Эффективность и вклад -->
            <div class="metric-group-card">
                <div class="metric-group-header">
                    <span>💎 Эффективность и Вклад (Impact)</span>
                    <span class="badge badge-brand">CPI: ${(m.cpi || 0).toLocaleString()}</span>
                </div>
                <div class="metric-items-subgrid">
                    ${cell('CPI Индекс', (m.cpi || 0).toLocaleString(), '#FBBF24')}
                    ${cell('Вклад в ростер', `${m.team_carry_weight || 0}%`)}
                    ${cell('Z-Score (Аккаунт)', m.z_score || 0)}
                    ${cell('Успешность (>Avg)', `${m.success_rate || 0}%`)}
                    ${cell('Стрик (>Avg)', m.max_streak || 0)}
                    ${cell('S/F Соотношение', m.sf_ratio || 0)}
                </div>
            </div>

            <!-- Группа 3: Надежность и риски -->
            <div class="metric-group-card">
                <div class="metric-group-header">
                    <span>🛡️ Надежность и Риски (Consistency)</span>
                    <span class="text-muted" style="font-size:12px;">Стабильность: ${m.stability || 0}%</span>
                </div>
                <div class="metric-items-subgrid">
                    ${cell('Надежность', `${m.stability || 0}%`, 'var(--color-success)')}
                    ${cell('Пик (Top 20%)', (m.peak_potential || 0).toLocaleString(), 'var(--color-success)')}
                    ${cell('Риск дна (Bot 20%)', (m.floor_risk || 0).toLocaleString(), 'var(--color-danger)')}
                    ${cell('Коридор волатильности', (m.volatility_band || 0).toLocaleString())}
                    ${cell('Аномалии (IQR)', m.outliers || 0, m.outliers > 0 ? 'var(--color-warning)' : '')}
                    ${cell('Коэф. вариации', `${m.cv || 0}%`)}
                </div>
            </div>

            <!-- Группа 4: Динамика и тренды -->
            <div class="metric-group-card">
                <div class="metric-group-header">
                    <span>📈 Динамика и Форма (Momentum)</span>
                    <span class="text-muted" style="font-size:12px;">Slope: ${m.trend_slope > 0 ? '+' : ''}${m.trend_slope || 0}</span>
                </div>
                <div class="metric-items-subgrid">
                    ${cell('Тренд (Slope)', `${m.trend_slope > 0 ? '+' : ''}${m.trend_slope || 0}`, m.trend_slope >= 0 ? 'var(--color-success)' : 'var(--color-danger)')}
                    ${cell('Усталость (за 10)', m.fatigue_index || 0, (m.fatigue_index || 0) >= 0 ? 'var(--color-success)' : 'var(--color-danger)')}
                    ${cell('Импульс', `${m.momentum || 0}%`)}
                    ${cell('Skewness', m.skewness || 0)}
                    ${cell('Доверительный 95%', `±${m.ci_95 || 0}`)}
                    ${cell('Эксцесс (Kurtosis)', m.kurtosis || 0)}
                </div>
            </div>
        `;
    }

    renderCharts(prof) {
        const rawHistory = prof.history || [];
        const scores = rawHistory.map(h => (typeof h === 'object' && h !== null ? h.score : h)).reverse();
        const labels = scores.map((_, i) => `#${i + 1}`);
        const m = prof.stats || {};

        Chart.defaults.color = '#94A3B8';
        Chart.defaults.scale.grid.color = 'rgba(255, 255, 255, 0.06)';

        // 1. График истории забегов + Линейный тренд
        if (this.charts.line) this.charts.line.destroy();
        const ctxLine = document.getElementById('stat-chart-line').getContext('2d');

        const trendData = [];
        if (m.trend_slope !== undefined && scores.length > 1) {
            const sumScores = scores.reduce((a, b) => a + b, 0);
            const sumIndices = scores.reduce((acc, _, i) => acc + i, 0);
            const b = (sumScores - m.trend_slope * sumIndices) / scores.length;
            for (let i = 0; i < scores.length; i++) {
                trendData.push(Math.round(m.trend_slope * i + b));
            }
        }

        const gradient = ctxLine.createLinearGradient(0, 0, 0, 300);
        gradient.addColorStop(0, 'rgba(168, 85, 247, 0.35)');
        gradient.addColorStop(1, 'rgba(168, 85, 247, 0.0)');

        this.charts.line = new Chart(ctxLine, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'PTS Забега',
                        data: scores,
                        borderColor: '#A855F7',
                        borderWidth: 2,
                        backgroundColor: gradient,
                        fill: true,
                        tension: 0.3,
                        pointBackgroundColor: '#A855F7',
                        pointRadius: 4,
                        pointHoverRadius: 6,
                        order: 2
                    },
                    {
                        label: 'Вектор Тренда',
                        data: trendData,
                        borderColor: '#F59E0B',
                        borderDash: [6, 4],
                        pointRadius: 0,
                        borderWidth: 2,
                        fill: false,
                        order: 1
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'top' },
                    tooltip: {
                        callbacks: {
                            afterLabel: (ctx) => {
                                const diff = ctx.parsed.y - (m.avg || 0);
                                return `Отклонение от среднего: ${diff >= 0 ? '+' : ''}${diff.toLocaleString()} PTS`;
                            }
                        }
                    }
                }
            }
        });

        // 2. Bubble Scatter: Разброс от медианы
        if (this.charts.bubble) this.charts.bubble.destroy();
        const ctxBubble = document.getElementById('stat-chart-bubble').getContext('2d');

        const bubbleData = scores.map(s => ({
            x: s,
            y: Math.abs(s - (m.median || 0)),
            r: 6
        }));

        this.charts.bubble = new Chart(ctxBubble, {
            type: 'bubble',
            data: {
                datasets: [{
                    label: 'Забег (PTS vs Отклонение от медианы)',
                    data: bubbleData,
                    backgroundColor: 'rgba(6, 182, 212, 0.6)',
                    borderColor: '#06B6D4'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: { title: { display: true, text: 'Очки забега (PTS)' } },
                    y: { title: { display: true, text: 'Абс. отклонение от медианы' } }
                }
            }
        });
    }

    renderRunsTable(history, avgScore) {
        const tbody = document.querySelector('#stat-runs-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        if (history.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted" style="padding:20px;">Нет забегов</td></tr>`;
            return;
        }

        history.forEach((run, idx) => {
            const score = typeof run === 'object' && run !== null ? run.score : run;
            const date = typeof run === 'object' && run !== null ? run.date : 'Недавно';

            const diff = score - avgScore;
            const diffColor = diff >= 0 ? 'var(--color-success)' : 'var(--color-danger)';
            const diffSign = diff >= 0 ? '+' : '';

            tbody.innerHTML += `
                <tr>
                    <td>#${history.length - idx}</td>
                    <td>${date || 'Недавно'}</td>
                    <td><b style="font-size:14px;">${score.toLocaleString()}</b></td>
                    <td style="color:${diffColor}; font-weight:700;">${diffSign}${diff.toLocaleString()} PTS</td>
                </tr>
            `;
        });
    }
}