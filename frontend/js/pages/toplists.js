import { api } from '../api.js';
import { calcMvpScore, getRankColor } from '../analytics.js';

export class TopListsPage {
    constructor() {
        this.container = document.getElementById('v2-toplists-grid');
        this.currentFilter = 'all';
        this.activeProfiles = [];

        this.initEvents();
    }

    initEvents() {
        document.addEventListener('v2_page-toplists_opened', () => this.loadTopLists());
        document.addEventListener('runsDataChanged', () => this.loadTopLists());
        document.addEventListener('rosterChanged', () => this.loadTopLists());

        document.getElementById('btn-refresh-toplists')?.addEventListener('click', () => this.loadTopLists());

        document.querySelectorAll('[data-top-filter]').forEach(chip => {
            chip.addEventListener('click', () => {
                document.querySelectorAll('[data-top-filter]').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                this.currentFilter = chip.getAttribute('data-top-filter');
                this.renderBoards();
            });
        });
    }

    async loadTopLists() {
        if (!this.container) return;
        this.container.innerHTML = `<div class="text-muted" style="grid-column:1/-1; text-align:center; padding:40px;">Загрузка лидербордов ростера...</div>`;

        try {
            const dash = await api.request('/api/stats/dashboard');
            const list = [];
            if (dash && dash.roster) {
                for (const [dist, profs] of Object.entries(dash.roster)) {
                    profs.forEach((p, idx) => {
                        if (p && p.stats) {
                            const mvp = calcMvpScore(p.stats);
                            list.push({
                                ...p,
                                active_dist: `${dist} #${idx + 1}`,
                                stats: { ...p.stats, mvp_score: mvp }
                            });
                        }
                    });
                }
            }

            this.activeProfiles = list;
            this.renderBoards();
        } catch (e) {
            this.container.innerHTML = `<div style="grid-column:1/-1; color:var(--color-danger); text-align:center; padding:40px;">Ошибка загрузки топ-листов</div>`;
        }
    }

    renderBoards() {
        if (!this.container) return;
        this.container.innerHTML = '';

        if (this.activeProfiles.length === 0) {
            this.container.innerHTML = `<div class="text-muted" style="grid-column:1/-1; text-align:center; padding:40px;">В активном ростере пока нет персонажей</div>`;
            return;
        }

        // 12 Рейтингов по 15 персонажам активного ростера (MVP Points во главе списка)
        const boards = [
            // Боевая мощь
            { id: 'top_mvp', title: 'Smart MVP (Боевой рейтинг)', icon: '👑', cat: 'power', key: 'mvp_score', desc: 'Взвешенная формула: среднее, дно, пик, волатильность и опыт', isAsc: false },
            { id: 'top_avg', title: 'Средний PTS', icon: '🏆', cat: 'power', key: 'avg', desc: 'Базовая боевая мощь', isAsc: false },
            { id: 'top_max', title: 'Рекорды (Max PTS)', icon: '🚀', cat: 'power', key: 'max', desc: 'Абсолютный пик забегов', isAsc: false },
            { id: 'top_cpi', title: 'CPI Индекс силы', icon: '💎', cat: 'power', key: 'cpi', desc: 'Сбалансированная оценка силы', isAsc: false },
            { id: 'top_carry', title: 'Вклад в команду (Carry %)', icon: '👑', cat: 'power', key: 'team_carry_weight', desc: 'Доля очков команды', isAsc: false },

            // Надежность и потенциал
            { id: 'top_stable', title: 'Надежность (Stability %)', icon: '🛡️', cat: 'stability', key: 'stability', desc: 'Минимальный разброс очков', isAsc: false },
            { id: 'top_peak', title: 'Пиковый потенциал (Top 20%)', icon: '⛰️', cat: 'stability', key: 'peak_potential', desc: 'Среднее лучших 20% забегов', isAsc: false },
            { id: 'top_floor', title: 'Порог надежности (Floor 20%)', icon: '🧱', cat: 'stability', key: 'floor_risk', desc: 'Дно при худшем раскладе', isAsc: false },
            { id: 'top_streak', title: 'Стрик побед (>Avg)', icon: '🔥', cat: 'stability', key: 'max_streak', desc: 'Забегов подряд выше среднего', isAsc: false },

            // Зона риска и анти-топы
            { id: 'top_fatigue', title: 'Усталость (Fatigue Trend)', icon: '📉', cat: 'risk', key: 'fatigue_index', desc: 'Падение за 10 последних игр', isAsc: true },
            { id: 'worst_avg', title: 'Анти-Топ: Низкий средний PTS', icon: '🔻', cat: 'risk', key: 'avg', desc: 'Худший средний результат в ростере', isAsc: true },
            { id: 'worst_min', title: 'Анти-Топ: Худший единичный (Min)', icon: '⚠️', cat: 'risk', key: 'min', desc: 'Абсолютно худший забег за все время', isAsc: true }
        ];

        const filtered = boards.filter(b => this.currentFilter === 'all' || b.cat === this.currentFilter);

        filtered.forEach(board => {
            const sorted = [...this.activeProfiles].sort((a, b) => {
                const valA = (a.stats && a.stats[board.key] !== undefined) ? a.stats[board.key] : 0;
                const valB = (b.stats && b.stats[board.key] !== undefined) ? b.stats[board.key] : 0;
                return board.isAsc ? valA - valB : valB - valA;
            });

            const boardEl = document.createElement('div');
            boardEl.className = 'toplist-board';

            boardEl.innerHTML = `
                <div class="toplist-header">
                    <span class="toplist-title"><span>${board.icon}</span> ${board.title}</span>
                    <span class="badge ${board.isAsc ? 'badge-danger' : 'badge-brand'}">${board.isAsc ? 'Анти-Топ' : 'Лидеры'}</span>
                </div>
                <div class="toplist-body">
                    ${sorted.map((item, idx) => {
                        const val = item.stats ? item.stats[board.key] : 0;
                        const medals = ['🥇', '🥈', '🥉'];
                        const rankLabel = idx < 3 ? medals[idx] : `#${idx + 1}`;
                        const rankClass = idx < 3 ? `rank-${idx + 1}` : '';

                        // Плавная HSL-интерполяция цвета чисел: от зеленого к красному
                        const valColor = getRankColor(idx, sorted.length, board.isAsc);

                        return `
                            <div class="toplist-row ${rankClass}">
                                <div class="toplist-runner-info">
                                    <span class="toplist-rank-num">${rankLabel}</span>
                                    <img src="${item.uma_image}" class="toplist-avatar" alt="${item.uma_name}">
                                    <div style="overflow:hidden;">
                                        <b style="display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                                            ${item.uma_name}
                                        </b>
                                        <small class="text-muted" style="font-size:10px;">${item.active_dist || item.description}</small>
                                    </div>
                                </div>
                                <b style="font-size:13px; color:${valColor};">
                                    ${(val || 0).toLocaleString()}
                                </b>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;

            this.container.appendChild(boardEl);
        });
    }
}