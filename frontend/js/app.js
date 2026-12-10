import { api } from './api.js';
import { Toast } from './toast.js';
import { ThemeManager } from './theme.js';
import { AddPage } from './pages/add.js';
import { RosterPage } from './pages/roster.js';
import { StatsPage } from './pages/stats.js';
import { ComparePage } from './pages/compare.js';
import { TopListsPage } from './pages/toplists.js';
import { AdminPage } from './pages/admin.js';
import { VeteransPage } from './pages/veterans.js';

class AppV2 {
    constructor() {
        this.sidebar = document.getElementById('sidebar');
        this.toggleBtn = document.getElementById('btn-sidebar-toggle');
        this.navItems = document.querySelectorAll('.sidebar-nav .nav-item');
        this.pages = document.querySelectorAll('.v2-page');
        this.pageTitle = document.getElementById('page-title');

        this.pageTitlesMap = {
            'page-roster': 'Тактическая доска Ростера 5x3',
            'page-add': 'Умный ввод данных & OCR-парсер',
            'page-veterans': 'Мои умы и Team Trials',
            'page-stats': 'Аналитика и Метрики',
            'page-toplists': 'Глобальные Топ-листы',
            'page-compare': 'Сравнение Профилей',
            'page-admin': 'База Данных & Настройки'
        };

        this.init();
    }

    init() {
        ThemeManager.init();
        this.initSidebar();
        this.initNavigation();
        this.loadTickerStats();
        this.addPage = new AddPage();
        this.veteransPage = new VeteransPage();
        this.rosterPage = new RosterPage();
        this.statsPage = new StatsPage();
        this.comparePage = new ComparePage();
        this.topListsPage = new TopListsPage();
        this.adminPage = new AdminPage();

        // Реактивное обновление счетчиков шапки при изменении ростера или забегов
        document.addEventListener('rosterChanged', () => this.loadTickerStats());
        document.addEventListener('runsDataChanged', () => this.loadTickerStats());
    }

    initSidebar() {
        const isCollapsed = localStorage.getItem('uma_sidebar_collapsed') === 'true';
        if (isCollapsed) {
            this.sidebar.classList.add('collapsed');
            this.toggleBtn.textContent = '▶';
        }

        this.toggleBtn.addEventListener('click', () => {
            const collapsed = this.sidebar.classList.toggle('collapsed');
            this.toggleBtn.textContent = collapsed ? '▶' : '◀';
            localStorage.setItem('uma_sidebar_collapsed', collapsed);
        });
    }

    initNavigation() {
        this.navItems.forEach(item => {
            item.addEventListener('click', () => {
                const targetPage = item.getAttribute('data-page');
                this.switchPage(targetPage);
            });
        });
    }

    switchPage(pageId) {
        this.navItems.forEach(btn => btn.classList.remove('active'));
        const activeNav = document.querySelector(`.sidebar-nav [data-page="${pageId}"]`);
        if (activeNav) activeNav.classList.add('active');

        this.pages.forEach(p => p.classList.remove('active'));
        const targetSection = document.getElementById(pageId);
        if (targetSection) targetSection.classList.add('active');

        if (this.pageTitlesMap[pageId]) {
            this.pageTitle.textContent = this.pageTitlesMap[pageId];
        }

        // Диспатч событий для подгрузки данных соответствующими модулями
        document.dispatchEvent(new CustomEvent(`v2_${pageId}_opened`));
    }

    async loadTickerStats() {
        try {
            const data = await api.request('/api/stats/dashboard');
            if (data) {
                if (data.global) {
                    document.getElementById('ticker-avg').textContent = (data.global.avg || 0).toLocaleString();
                }

                // Расчет глобального тотала матча по 15 бегунам активного ростера
                if (data.roster) {
                    let totalAvg = 0, totalMax = 0, totalMin = 0;
                    for (const [_, profs] of Object.entries(data.roster)) {
                        profs.forEach(p => {
                            if (p && p.stats) {
                                totalAvg += Number(p.stats.avg) || 0;
                                totalMax += Number(p.stats.max) || 0;
                                totalMin += Number(p.stats.min) || 0;
                            }
                        });
                    }
                    const elTotalAvg = document.getElementById('ticker-total-avg');
                    const elTotalMin = document.getElementById('ticker-total-min');
                    const elTotalMax = document.getElementById('ticker-total-max');

                    if (elTotalAvg) elTotalAvg.textContent = Math.round(totalAvg).toLocaleString();
                    if (elTotalMin) elTotalMin.textContent = Math.round(totalMin).toLocaleString();
                    if (elTotalMax) elTotalMax.textContent = Math.round(totalMax).toLocaleString();
                }
            }
        } catch (e) {
            console.warn("Ticker stats load skipped", e);
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.appV2 = new AppV2();
});
