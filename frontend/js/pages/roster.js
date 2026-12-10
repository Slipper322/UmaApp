import { api } from '../api.js';
import { Toast } from '../toast.js';
import { calcMvpScore, calcTotals, identifyMvpAndLvp } from '../analytics.js';

/**
 * Модуль тактического ростера 5x3 (Team Race)
 * - Сетка по 5 дистанциям (Sprint, Mile, Medium, Long, Dirt)
 * - 3 слота на дистанцию (Ace #1, #2, #3)
 * - Быстрое удаление (✕) и умный селектор с фильтрацией и поиском
 */
export class RosterPage {
    constructor() {
        this.boardContainer = document.getElementById('v2-roster-board');
        this.modal = document.getElementById('modal-roster-selector');
        this.modalList = document.getElementById('modal-roster-list');
        this.searchInput = document.getElementById('input-roster-search');

        this.currentSlot = null;
        this.currentDistName = '';
        this.currentSlotNum = 1;

        this.allProfiles = [];
        this.activeRoster = {};
        this.activeFilter = 'all';

        this.columns = [
            { id: 'sprint', name: 'Sprint', label: 'Короткие', badgeClass: 'dist-badge-sprint', icon: '⚡' },
            { id: 'mile',   name: 'Mile',   label: 'Мили',     badgeClass: 'dist-badge-mile',   icon: '🌿' },
            { id: 'medium', name: 'Medium', label: 'Средние',  badgeClass: 'dist-badge-medium', icon: '🎯' },
            { id: 'long',   name: 'Long',   label: 'Длинные',  badgeClass: 'dist-badge-long',   icon: '🏔️' },
            { id: 'dirt',   name: 'Dirt',   label: 'Грунт',    badgeClass: 'dist-badge-dirt',   icon: '🏜️' }
        ];

        this.init();
    }

    init() {
        this.renderBoardSkeleton();
        this.initModalEvents();
        this.loadRoster();

        document.getElementById('btn-refresh-roster')?.addEventListener('click', () => {
            this.loadRoster();
            Toast.info("Статус ростера обновлен");
        });

        document.addEventListener('v2_page-roster_opened', () => this.loadRoster());
        document.addEventListener('profilesUpdated', () => this.loadRoster());
    }

    renderBoardSkeleton() {
        if (!this.boardContainer) return;
        this.boardContainer.innerHTML = '';

        this.columns.forEach(col => {
            const colEl = document.createElement('div');
            colEl.className = 'roster-column';
            colEl.innerHTML = `
                <div class="roster-col-header">
                    <span class="roster-col-title">
                        <span>${col.icon}</span> ${col.name}
                    </span>
                    <span class="badge ${col.badgeClass}">${col.label}</span>
                </div>
                <div class="roster-col-body" id="col-body-${col.id}">
                    ${[1, 2, 3].map(slotNum => `
                        <div class="roster-slot-card empty" id="slot-card-${col.id}_${slotNum}">
                            <span>+ Назначить #${slotNum}</span>
                        </div>
                    `).join('')}
                </div>
            `;

            // Навешиваем клики на слоты
            for (let i = 1; i <= 3; i++) {
                const slotId = `${col.id}_${i}`;
                const slotCard = colEl.querySelector(`#slot-card-${slotId}`);
                slotCard.addEventListener('click', (e) => {
                    // Если кликнули по кнопке быстрой очистки ✕
                    if (e.target.closest('.btn-slot-clear-hover')) {
                        e.stopPropagation();
                        this.clearSlot(slotId);
                        return;
                    }
                    this.openSelector(slotId, col.name, i);
                });
            }

            this.boardContainer.appendChild(colEl);
        });
    }

    async loadRoster() {
        try {
            const [dashData, allProfs, rosterData] = await Promise.all([
                api.request('/api/stats/dashboard'),
                api.request('/api/profiles/all'),
                api.request('/api/profiles/active-roster')
            ]);

            this.activeRoster = rosterData.roster || {};
            this.dashRoster = dashData.roster || {};
            this.allProfiles = allProfs;
            this.updateSlotsDisplay();
        } catch (e) {
            console.error("Ошибка загрузки ростера:", e);
        }
    }

    updateSlotsDisplay() {
        // Выявляем абсолютных и групповых лидеров и аутсайдеров
        const indicators = identifyMvpAndLvp(this.dashRoster || {});

        this.columns.forEach(col => {
            const distKey = col.name; // 'Sprint', 'Mile', etc.
            const groupRunners = this.dashRoster[distKey] || [];
            const colTotals = calcTotals(groupRunners);

            // Обновляем слоты
            for (let i = 1; i <= 3; i++) {
                const slotId = `${col.id}_${i}`;
                const card = document.getElementById(`slot-card-${slotId}`);
                if (!card) continue;

                const assigned = this.activeRoster[slotId];
                if (assigned) {
                    let cardClasses = 'roster-slot-card filled';
                    let roleBadge = `<span class="slot-role-badge">#${i}</span>`;

                    // Расчет бейджей MVP и LVP
                    if (assigned.id === indicators.absoluteMvpId) {
                        cardClasses += ' is-absolute-mvp';
                        roleBadge = `<span class="slot-role-badge role-badge-abs-mvp">👑 MVP TEAM</span>`;
                    } else if (indicators.groupMvpIds.includes(assigned.id)) {
                        cardClasses += ' is-group-mvp';
                        roleBadge = `<span class="slot-role-badge role-badge-group-mvp">👑 MVP</span>`;
                    } else if (assigned.id === indicators.absoluteLvpId) {
                        cardClasses += ' is-absolute-lvp';
                        roleBadge = `<span class="slot-role-badge role-badge-abs-lvp">⚠️ TEAM LVP</span>`;
                    } else if (indicators.groupLvpIds.includes(assigned.id)) {
                        cardClasses += ' is-group-lvp';
                        roleBadge = `<span class="slot-role-badge role-badge-group-lvp">🔻 LVP</span>`;
                    }

                    card.className = cardClasses;
                    card.innerHTML = `
                        <img src="${assigned.uma_image}" class="slot-avatar" alt="${assigned.uma_name}">
                        <div class="slot-info">
                            <span class="slot-uma-name" title="${assigned.uma_name}">${assigned.uma_name}</span>
                            <span class="slot-desc" title="${assigned.description}">${assigned.description}</span>
                        </div>
                        ${roleBadge}
                        <button class="btn-slot-clear-hover" title="Очистить слот">✕</button>
                    `;
                } else {
                    card.className = 'roster-slot-card empty';
                    card.innerHTML = `<span>+ Назначить #${i}</span>`;
                }
            }

            // Обновляем подвал групповых тоталов в колонке
            const colBody = document.getElementById(`col-body-${col.id}`);
            if (colBody) {
                let footer = colBody.parentElement.querySelector('.roster-col-footer');
                if (!footer) {
                    footer = document.createElement('div');
                    footer.className = 'roster-col-footer';
                    colBody.parentElement.appendChild(footer);
                }
                footer.innerHTML = `
                    <div class="footer-total-line">
                        <span>Avg Σ:</span>
                        <b style="color:var(--color-success);">${colTotals.avg.toLocaleString()} PTS</b>
                    </div>
                    <div class="footer-total-sub">
                        <span>Min Σ: ${colTotals.min.toLocaleString()}</span>
                        <span>Max Σ: ${colTotals.max.toLocaleString()}</span>
                    </div>
                `;
            }
        });
    }

    // =========================================================================
    // СЕЛЕКТОР ПЕРСОНАЖЕЙ (МОДАЛКА)
    // =========================================================================
    initModalEvents() {
        const closeBtn = document.getElementById('btn-close-roster-modal');
        const cancelBtn = document.getElementById('btn-modal-cancel');
        const clearSlotBtn = document.getElementById('btn-modal-clear-slot');

        closeBtn?.addEventListener('click', () => this.closeSelector());
        cancelBtn?.addEventListener('click', () => this.closeSelector());

        clearSlotBtn?.addEventListener('click', () => {
            if (this.currentSlot) {
                this.clearSlot(this.currentSlot);
                this.closeSelector();
            }
        });

        this.modal?.addEventListener('click', (e) => {
            if (e.target === this.modal) this.closeSelector();
        });

        // Поиск
        this.searchInput?.addEventListener('input', () => this.renderProfilesList());

        // Чипы фильтров (строго внутри модалки ростера)
        this.modal?.querySelectorAll('.selector-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                this.modal?.querySelectorAll('.selector-chip').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                this.activeFilter = chip.getAttribute('data-filter');
                this.renderProfilesList();
            });
        });

        // Закрытие по Escape
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.modal?.classList.contains('active')) {
                this.closeSelector();
            }
        });
    }

    openSelector(slotId, distName, slotNum) {
        this.currentSlot = slotId;
        this.currentDistName = distName;
        this.currentSlotNum = slotNum;

        const title = document.getElementById('modal-roster-title');
        const subtitle = document.getElementById('modal-roster-subtitle');
        if (title) title.textContent = `Выбор для ${distName} #${slotNum}`;
        if (subtitle) {
            const currentProf = this.activeRoster[slotId];
            subtitle.textContent = currentProf 
                ? `Текущий выбор: ${currentProf.uma_name} (${currentProf.description})`
                : `Слот сейчас свободен`;
        }

        if (this.searchInput) this.searchInput.value = '';
        this.activeFilter = 'all';
        document.querySelectorAll('.selector-chip').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-filter') === 'all');
        });

        this.modal?.classList.add('active');
        this.renderProfilesList();
    }

    closeSelector() {
        this.modal?.classList.remove('active');
    }

    renderProfilesList() {
        if (!this.modalList) return;
        this.modalList.innerHTML = '';

        const query = (this.searchInput?.value || '').toLowerCase().trim();

        // Фильтрация
        let list = this.allProfiles.filter(p => {
            const matchesQuery = !query || 
                p.uma_name.toLowerCase().includes(query) || 
                p.description.toLowerCase().includes(query);

            if (!matchesQuery) return false;

            if (this.activeFilter === 'free') {
                return !p.active_slot;
            }
            if (this.activeFilter === 'assigned') {
                return Boolean(p.active_slot);
            }
            return true;
        });

        // Сортировка: сначала свободные, затем назначенные
        list.sort((a, b) => {
            if (a.active_slot === this.currentSlot) return -1;
            if (b.active_slot === this.currentSlot) return 1;
            return (a.active_slot ? 1 : 0) - (b.active_slot ? 1 : 0);
        });

        if (list.length === 0) {
            this.modalList.innerHTML = `
                <div style="grid-column: 1 / -1; text-align:center; padding: 30px; color:var(--text-muted);">
                    Профили не найдены
                </div>
            `;
            return;
        }

        list.forEach(p => {
            const isCurrentSlot = Boolean(this.currentSlot && p.active_slot === this.currentSlot);
            const isOtherSlot = Boolean(p.active_slot && !isCurrentSlot);

            const card = document.createElement('div');
            card.className = `selector-profile-card ${isCurrentSlot ? 'current-assigned' : ''} ${isOtherSlot ? 'other-assigned' : ''}`;

            let slotBadge = '';
            if (isCurrentSlot) {
                slotBadge = `<span class="badge badge-brand" style="margin-left:auto; font-size:10px;">В этом слоте</span>`;
            } else if (isOtherSlot) {
                slotBadge = `<span class="badge badge-warning" style="margin-left:auto; font-size:10px;" title="Будет перемещен">${p.active_slot}</span>`;
            }

            card.innerHTML = `
                <img src="${p.uma_image}" alt="${p.uma_name}">
                <div style="overflow:hidden; flex:1;">
                    <div style="font-size:13px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                        ${p.uma_name}
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                        ${p.description}
                    </div>
                </div>
                ${slotBadge}
            `;

            card.addEventListener('click', () => this.assignSlot(p.id, p.uma_name));
            this.modalList.appendChild(card);
        });
    }

    async assignSlot(profileId, umaName) {
        try {
            // Если слот уже занят другим персонажем, предварительно освобождаем его,
            // предотвращая конфликт UNIQUE constraint в SQLite
            if (this.activeRoster[this.currentSlot] && this.activeRoster[this.currentSlot].id !== profileId) {
                await api.request('/api/profiles/remove-slot', 'POST', { slot: this.currentSlot });
            }

            await api.request(`/api/profiles/${profileId}/activate-slot`, 'POST', { slot: this.currentSlot });
            Toast.success(`${umaName} назначен(а) в слот ${this.currentDistName} #${this.currentSlotNum}`);
            this.closeSelector();
            await this.loadRoster();

            document.dispatchEvent(new CustomEvent('rosterChanged'));
        } catch (error) {
            Toast.error(error.message || "Ошибка назначения слота");
        }
    }

    async clearSlot(slotId) {
        try {
            await api.request('/api/profiles/remove-slot', 'POST', { slot: slotId });
            Toast.info(`Слот ${slotId} очищен`);
            await this.loadRoster();

            document.dispatchEvent(new CustomEvent('rosterChanged'));
        } catch (e) {
            Toast.error("Ошибка очистки слота");
        }
    }
}