import { api } from '../api.js';
import { Toast } from '../toast.js';
import { calcMvpScore } from '../analytics.js';

export class ComparePage {
    constructor() {
        this.selectedIds = [];
        this.compareData = [];
        this.charts = {};
        this.currentMode = 'manual'; // 'manual' | 'roster' | 'uma_builds'
        this.activeFilter = 'all';

        this.tray = document.getElementById('v2-compare-tray');
        this.dash = document.getElementById('v2-compare-dashboard');
        this.modal = document.getElementById('modal-compare-selector');
        this.buildsBar = document.getElementById('compare-builds-selector-bar');
        this.buildsSelect = document.getElementById('select-compare-uma-builds');

        this.initEvents();
    }

    initEvents() {
        document.addEventListener('v2_page-compare_opened', () => this.handlePageOpened());
        document.addEventListener('runsDataChanged', () => {
            if (this.selectedIds.length > 0) this.updateComparison();
        });

        document.getElementById('btn-clear-all-compare')?.addEventListener('click', () => {
            this.selectedIds = [];
            this.renderTray();
            this.updateComparison();
        });

        // Модальное окно Compare
        document.getElementById('btn-close-compare-modal')?.addEventListener('click', () => {
            this.modal?.classList.remove('active');
        });
        this.modal?.addEventListener('click', (e) => {
            if (e.target === this.modal) this.modal.classList.remove('active');
        });
        document.getElementById('input-compare-search')?.addEventListener('input', () => {
            this.triggerModalRerender();
        });

        // Чипы фильтров в модалке сравнения
        this.modal?.querySelectorAll('[data-comp-filter]').forEach(chip => {
            chip.addEventListener('click', () => {
                this.modal?.querySelectorAll('[data-comp-filter]').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                this.activeFilter = chip.getAttribute('data-comp-filter');
                this.triggerModalRerender();
            });
        });

        // Табы режимов (Ручной / Ростер / Билды)
        document.querySelectorAll('[data-comp-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-comp-mode]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.setMode(btn.getAttribute('data-comp-mode'));
            });
        });

        // Выбор Умы для сравнения её билдов
        this.buildsSelect?.addEventListener('change', () => {
            const umaName = this.buildsSelect.value;
            this.loadUmaBuilds(umaName);
        });

        // Табы визуализации (Diff таблица / Графики)
        document.querySelectorAll('[data-comp-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-comp-tab]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                const tab = btn.getAttribute('data-comp-tab');
                const diffPane = document.getElementById('comp-pane-diff');
                const chartsPane = document.getElementById('comp-pane-charts');

                if (tab === 'tab-diff-matrix') {
                    diffPane.style.display = 'block';
                    chartsPane.style.display = 'none';
                } else {
                    diffPane.style.display = 'none';
                    chartsPane.style.display = 'block';
                    // Реактивно перерисовываем графики при открытии их вкладки (предотвращает схлопывание 0x0px)
                    if (this.compareData.length > 0) {
                        setTimeout(() => this.renderCharts(this.compareData), 50);
                    }
                }
            });
        });
    }

    handlePageOpened() {
        if (this.currentMode === 'roster') {
            this.loadActiveRosterMode();
        } else if (this.currentMode === 'uma_builds') {
            this.populateBuildsDropdown();
        } else {
            this.renderTray();
        }
    }

    async setMode(mode) {
        this.currentMode = mode;
        if (mode === 'manual') {
            this.buildsBar.style.display = 'none';
            this.renderTray();
        } else if (mode === 'roster') {
            this.buildsBar.style.display = 'none';
            await this.loadActiveRosterMode();
        } else if (mode === 'uma_builds') {
            this.buildsBar.style.display = 'flex';
            await this.populateBuildsDropdown();
        }
    }

    async loadActiveRosterMode() {
        try {
            const rosterData = await api.request('/api/profiles/active-roster');
            const profs = Object.values(rosterData.roster || {});
            this.selectedIds = profs.map(p => p.id);
            this.renderTray();
            this.updateComparison();
        } catch (e) {
            console.error("Ошибка загрузки активного ростера:", e);
        }
    }

    async populateBuildsDropdown() {
        try {
            const all = await api.request('/api/profiles/all');
            // Группируем по имени uma_name
            const groups = {};
            all.forEach(p => {
                const name = (p.uma_name || '').trim();
                if (!name) return;
                if (!groups[name]) groups[name] = { name: name, profiles: [] };
                groups[name].profiles.push(p);
            });

            // Оставляем только тех Ум, у которых создано от 2 профилей
            const multiBuilds = Object.values(groups).filter(g => g.profiles.length > 1);

            this.buildsSelect.innerHTML = '<option value="" disabled selected>-- Выберите Уму с несколькими билдами --</option>';
            multiBuilds.forEach(g => {
                this.buildsSelect.innerHTML += `<option value="${g.name}">${g.name} (${g.profiles.length} билда)</option>`;
            });

            if (multiBuilds.length > 0) {
                this.buildsSelect.value = multiBuilds[0].name;
                this.loadUmaBuilds(multiBuilds[0].name);
            } else {
                Toast.info("В базе пока нет Ум с несколькими профилями");
                this.selectedIds = [];
                this.renderTray();
                this.updateComparison();
            }
        } catch (e) {
            console.error("Ошибка группировки билдов:", e);
        }
    }

    async loadUmaBuilds(umaName) {
        if (!umaName) return;
        try {
            const all = await api.request('/api/profiles/all');
            this.selectedIds = all
                .filter(p => (p.uma_name || '').trim() === umaName)
                .map(p => p.id);

            this.renderTray();
            this.updateComparison();
        } catch (e) {
            console.error("Ошибка загрузки профилей Умы:", e);
        }
    }

    async renderTray() {
        if (!this.tray) return;
        this.tray.innerHTML = '';

        try {
            const allProfiles = await api.request('/api/profiles/all');

            this.selectedIds.forEach((id, idx) => {
                const prof = allProfiles.find(p => p.id === id);
                if (!prof) return;

                const card = document.createElement('div');
                card.className = 'compare-candidate-card';
                card.innerHTML = `
                    <img src="${prof.uma_image}" class="compare-candidate-avatar" alt="${prof.uma_name}">
                    <div style="overflow:hidden; flex:1;">
                        <span style="font-size:13px; font-weight:700; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                            ${prof.uma_name}
                        </span>
                        <span style="font-size:11px; color:var(--text-muted); display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                            ${prof.description}
                        </span>
                    </div>
                    ${this.currentMode === 'manual' ? `
                        <button class="btn btn-ghost btn-sm btn-remove-candidate" style="color:var(--color-danger); padding:4px 6px;">✕</button>
                    ` : ''}
                `;

                if (this.currentMode === 'manual') {
                    card.querySelector('.btn-remove-candidate')?.addEventListener('click', () => {
                        this.selectedIds.splice(idx, 1);
                        this.renderTray();
                        this.updateComparison();
                    });
                }

                this.tray.appendChild(card);
            });

            // В ручном режиме разрешаем добавлять до 15 персонажей
            if (this.currentMode === 'manual' && this.selectedIds.length < 15) {
                const addBtn = document.createElement('button');
                addBtn.className = 'btn-add-candidate';
                addBtn.innerHTML = `<span>➕</span> Добавить (${this.selectedIds.length}/15)`;
                addBtn.addEventListener('click', () => this.openSelectorModal(allProfiles));
                this.tray.appendChild(addBtn);
            }
        } catch (e) {
            console.error("Ошибка рендера трея:", e);
        }
    }

    openSelectorModal(allProfiles) {
        if (!this.modal) return;
        this.cachedAllProfiles = allProfiles;
        const searchInput = document.getElementById('input-compare-search');
        if (searchInput) searchInput.value = '';

        this.activeFilter = 'all';
        this.modal.querySelectorAll('[data-comp-filter]').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-comp-filter') === 'all');
        });

        this.modal.classList.add('active');
        this.triggerModalRerender();
    }

    triggerModalRerender() {
        const list = document.getElementById('modal-compare-list');
        const searchInput = document.getElementById('input-compare-search');
        if (!list || !this.cachedAllProfiles) return;

        const query = (searchInput?.value || '').toLowerCase().trim();
        list.innerHTML = '';

        const available = this.cachedAllProfiles.filter(p => {
            if (this.selectedIds.includes(p.id)) return false;

            const matchesQuery = !query ||
                p.uma_name.toLowerCase().includes(query) ||
                p.description.toLowerCase().includes(query);

            if (!matchesQuery) return false;

            if (this.activeFilter === 'free') return !p.active_slot;
            if (this.activeFilter === 'assigned') return Boolean(p.active_slot);
            return true;
        });

        if (available.length === 0) {
            list.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:30px; color:var(--text-muted);">Нет доступных персонажей</div>`;
            return;
        }

        available.forEach(p => {
            const card = document.createElement('div');
            card.className = 'selector-profile-card';
            card.innerHTML = `
                <img src="${p.uma_image}" alt="${p.uma_name}">
                <div style="overflow:hidden; flex:1;">
                    <div style="font-size:13px; font-weight:700;">${p.uma_name}</div>
                    <div style="font-size:11px; color:var(--text-muted);">${p.description}</div>
                </div>
                ${p.active_slot ? `<span class="badge badge-brand" style="font-size:10px;">${p.active_slot}</span>` : ''}
            `;
            card.addEventListener('click', () => {
                this.selectedIds.push(p.id);
                this.modal.classList.remove('active');
                this.renderTray();
                this.updateComparison();
            });
            list.appendChild(card);
        });
    }

    async updateComparison() {
        if (!this.dash) return;

        if (this.selectedIds.length === 0) {
            this.dash.style.display = 'none';
            return;
        }

        try {
            const params = this.selectedIds.map(id => `profile_ids=${id}`).join('&');
            const res = await api.request(`/api/stats/compare?${params}`);

            if (res.status === 'success' && Array.isArray(res.data)) {
                this.compareData = res.data;
                this.dash.style.display = 'block';
                this.renderDiffTable(res.data);
                this.renderCharts(res.data);
            }
        } catch (e) {
            console.error("Ошибка сравнения:", e);
        }
    }

    renderDiffTable(data) {
        const thead = document.querySelector('#v2-compare-diff-table thead tr');
        const tbody = document.querySelector('#v2-compare-diff-table tbody');
        if (!thead || !tbody) return;

        thead.innerHTML = `<th>Метрика Enterprise</th>` + data.map(d => `
            <th>
                <img src="${d.uma_image}" style="width:32px; height:32px; border-radius:var(--radius-full); margin-bottom:4px; vertical-align:middle;">
                <div>${d.uma_name}</div>
                <span class="text-muted" style="font-size:11px; font-weight:500;">${d.description}</span>
            </th>
        `).join('');

        tbody.innerHTML = '';

        // Рассчитываем Smart MVP Points для каждого сравниваемого кандидата
        data.forEach(d => {
            if (d.stats) d.stats.mvp_points = calcMvpScore(d.stats);
        });

        // Полный перечень метрик во главе со Smart MVP Points
        const metrics = [
            { key: 'mvp_points', name: '👑 Smart MVP Points', desc: 'Формула: (0.6×Avg + 0.25×Floor + 0.15×Peak) × (1 - CV/200) × Вес_опыта(N)', isInverse: false },
            { key: 'avg', name: 'Средний PTS', desc: 'Базовая боевая мощь', isInverse: false },
            { key: 'median', name: 'Медиана', desc: 'Типичный забег без крайнего рандома', isInverse: false },
            { key: 'max', name: 'Рекорд (Max)', desc: 'Идеальный пиковый результат', isInverse: false },
            { key: 'cpi', name: 'CPI Индекс', desc: 'Комплексный индекс силы и опыта', isInverse: false },
            { key: 'z_score', name: 'Z-Score (vs Аккаунт)', desc: 'Отклонение от среднего уровня всех Ум', isInverse: false },
            { key: 'peak_potential', name: 'Пик (Top 20%)', desc: 'Потолок при благосклонном RNG', isInverse: false },
            { key: 'floor_risk', name: 'Риск дна (Bot 20%)', desc: 'Дно при тотальном невезении', isInverse: false },
            { key: 'stability', name: 'Надежность (1-100)', desc: 'Стабильность результатов', isInverse: false },
            { key: 'cv', name: 'Коэф. вариации (%)', desc: 'Процент разброса (меньше = лучше)', isInverse: true },
            { key: 'volatility_band', name: 'Коридор волатильности', desc: 'Разброс 90%-10% перцентилей', isInverse: true },
            { key: 'trend_slope', name: 'Тренд (Slope)', desc: 'Вектор прогресса обучения', isInverse: false },
            { key: 'momentum', name: 'Импульс (%)', desc: 'Чистый прирост формы', isInverse: false },
            { key: 'fatigue_index', name: 'Усталость (за 10)', desc: 'Динамика последних 10 попыток', isInverse: false },
            { key: 'success_rate', name: 'Успешность (>Avg %)', desc: 'Доля забегов выше личного среднего', isInverse: false },
            { key: 'sf_ratio', name: 'S/F Соотношение', desc: 'Отношение удачных забегов к неудачным', isInverse: false },
            { key: 'max_streak', name: 'Макс. стрик побед', desc: 'Серия хороших забегов подряд', isInverse: false },
            { key: 'outliers', name: 'Выбросы (IQR)', desc: 'Количество аномальных забегов', isInverse: true },
            { key: 'skewness', name: 'Асимметрия (Skewness)', desc: '>0 чаще рекорды, <0 чаще провалы', isInverse: false },
            { key: 'kurtosis', name: 'Эксцесс (Kurtosis)', desc: 'Плотность концентрации вокруг среднего', isInverse: false },
            { key: 'risk_score', name: 'Индекс риска', desc: 'Отношение разброса к среднему', isInverse: true }
        ];

        metrics.forEach(m => {
            const values = data.map(d => d.stats[m.key] !== undefined ? d.stats[m.key] : 0);
            const maxVal = Math.max(...values);
            const minVal = Math.min(...values);

            let rowHtml = `<tr><td><span title="${m.desc}">${m.name}</span></td>`;
            values.forEach(v => {
                let colorClass = '';
                if (maxVal !== minVal) {
                    if (m.isInverse) {
                        if (v === minVal) colorClass = 'val-best';
                        if (v === maxVal) colorClass = 'val-worst';
                    } else {
                        if (v === maxVal) colorClass = 'val-best';
                        if (v === minVal) colorClass = 'val-worst';
                    }
                }
                rowHtml += `<td><span class="${colorClass}">${v.toLocaleString()}</span></td>`;
            });
            rowHtml += `</tr>`;
            tbody.innerHTML += rowHtml;
        });
    }

    renderCharts(data) {
        if (!data || data.length === 0) return;

        const labels = data.map(d => d.uma_name);
        const palette = ['#A855F7', '#06B6D4', '#10B981', '#F59E0B', '#F43F5E', '#EC4899', '#3B82F6', '#14B8A6'];

        Chart.defaults.color = '#94A3B8';
        Chart.defaults.scale.grid.color = 'rgba(255, 255, 255, 0.06)';

        // 1. Radar Chart
        try {
            if (this.charts.radar) { this.charts.radar.destroy(); this.charts.radar = null; }
            const normalize = (arr) => {
                const max = Math.max(...arr) || 1;
                return arr.map(v => Math.round((v / max) * 100));
            };

            const nAvg = normalize(data.map(d => d.stats.avg));
            const nMax = normalize(data.map(d => d.stats.max));
            const nCpi = normalize(data.map(d => d.stats.cpi));
            const nStab = normalize(data.map(d => d.stats.stability));
            const nSucc = normalize(data.map(d => d.stats.success_rate));

            const radarDatasets = data.map((d, i) => ({
                label: d.uma_name,
                data: [nAvg[i], nMax[i], nCpi[i], nStab[i], nSucc[i]],
                backgroundColor: palette[i % palette.length] + '25',
                borderColor: palette[i % palette.length],
                borderWidth: 2,
                pointRadius: 3
            }));

            this.charts.radar = new Chart(document.getElementById('comp-chart-radar'), {
                type: 'radar',
                data: {
                    labels: ['Avg PTS', 'Max PTS', 'CPI Index', 'Stability', 'Success %'],
                    datasets: radarDatasets
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        r: {
                            suggestedMin: 0,
                            suggestedMax: 100,
                            ticks: {
                                showLabelBackdrop: false,
                                color: 'rgba(255, 255, 255, 0.45)',
                                font: { size: 10 }
                            },
                            angleLines: { color: 'rgba(255, 255, 255, 0.08)' },
                            grid: { color: 'rgba(255, 255, 255, 0.08)' },
                            pointLabels: { color: '#E2E8F0', font: { size: 11, weight: 600 } }
                        }
                    }
                }
            });
        } catch (e) {
            console.error("Radar Chart Error:", e);
        }

        // 2. Bar Chart
        try {
            if (this.charts.bar) { this.charts.bar.destroy(); this.charts.bar = null; }
            this.charts.bar = new Chart(document.getElementById('comp-chart-bar'), {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [
                        { label: 'Пик (Top 20%)', data: data.map(d => d.stats.peak_potential), backgroundColor: '#10B981' },
                        { label: 'Средний PTS', data: data.map(d => d.stats.avg), backgroundColor: '#A855F7' },
                        { label: 'Риск дна (Bot 20%)', data: data.map(d => d.stats.floor_risk), backgroundColor: '#EF4444' }
                    ]
                },
                options: { responsive: true, maintainAspectRatio: false }
            });
        } catch (e) {
            console.error("Bar Chart Error:", e);
        }

        // 3. Line Chart
        try {
            if (this.charts.line) { this.charts.line.destroy(); this.charts.line = null; }
            const extractedHistories = data.map(d => {
                const h = d.history || [];
                return h.map(x => (typeof x === 'object' && x !== null) ? x.score : x);
            });

            const lengths = extractedHistories.map(h => h.length).filter(l => l > 0);
            const runLimit = lengths.length > 0 ? Math.min(Math.min(...lengths), 30) : 10;

            const lineDatasets = data.map((d, i) => ({
                label: d.uma_name,
                data: extractedHistories[i].slice(0, runLimit).reverse(),
                borderColor: palette[i % palette.length],
                tension: 0.3,
                fill: false
            }));

            this.charts.line = new Chart(document.getElementById('comp-chart-line'), {
                type: 'line',
                data: {
                    labels: Array.from({ length: runLimit }, (_, i) => `#${i + 1}`),
                    datasets: lineDatasets
                },
                options: { responsive: true, maintainAspectRatio: false }
            });
        } catch (e) {
            console.error("Line Chart Error:", e);
        }

        // 4. Bubble Scatter
        try {
            if (this.charts.scatter) { this.charts.scatter.destroy(); this.charts.scatter = null; }
            const scatterDatasets = data.map((d, i) => ({
                label: d.uma_name,
                data: [{ x: d.stats.count, y: d.stats.avg, r: Math.max(5, Math.min(25, d.stats.cv || 10)) }],
                backgroundColor: palette[i % palette.length] + '80',
                borderColor: palette[i % palette.length]
            }));

            this.charts.scatter = new Chart(document.getElementById('comp-chart-scatter'), {
                type: 'bubble',
                data: { datasets: scatterDatasets },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: { title: { display: true, text: 'Объем забегов (Опыт)' } },
                        y: { title: { display: true, text: 'Средний балл (Avg PTS)' } }
                    }
                }
            });
        } catch (e) {
            console.error("Scatter Chart Error:", e);
        }
    }
}