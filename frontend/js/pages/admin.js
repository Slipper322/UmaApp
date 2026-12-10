import { api } from '../api.js';
import { Toast } from '../toast.js';

/**
 * Модуль администратора и базы данных:
 * - 3-колоночный редактор (Умы -> Профили -> Забеги)
 * - Каскадная сортировка Ум: по количеству профилей (desc) -> по имени (asc)
 * - Фильтр: «Все» / «С профилями (>0)»
 * - Синхронизация с Game8 API и загрузка 650.json
 */
export class AdminPage {
    constructor() {
        this.allUmas = [];
        this.selectedUmaId = null;
        this.selectedProfileId = null;
        this.umaFilter = 'all'; // 'all' | 'with_profiles'

        this.listUmas = document.getElementById('admin-list-umas');
        this.listProfiles = document.getElementById('admin-list-profiles');
        this.listRuns = document.getElementById('admin-list-runs');

        this.editModal = document.getElementById('modal-admin-edit');
        this.editTitle = document.getElementById('modal-admin-edit-title');
        this.editBody = document.getElementById('modal-admin-edit-body');
        this.editSaveBtn = document.getElementById('btn-save-admin-edit');

        this.initEvents();
    }

    initEvents() {
        document.addEventListener('v2_page-admin_opened', () => this.loadUmas());
        document.addEventListener('profilesUpdated', () => this.loadUmas());

        // Переключение подвкладок админки (Редактор / Актуализация / Сводка)
        document.querySelectorAll('[data-admin-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-admin-tab]').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.admin-tab-pane').forEach(p => p.style.display = 'none');

                btn.classList.add('active');
                const targetPane = document.getElementById(btn.getAttribute('data-admin-tab'));
                if (targetPane) targetPane.style.display = 'block';
            });
        });

        // Поиск Умы
        document.getElementById('input-admin-uma-search')?.addEventListener('input', (e) => {
            this.renderUmasList(e.target.value.toLowerCase().trim());
        });

        // Фильтры списка Ум: Все / С профилями
        document.querySelectorAll('[data-admin-uma-filter]').forEach(chip => {
            chip.addEventListener('click', () => {
                document.querySelectorAll('[data-admin-uma-filter]').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                this.umaFilter = chip.getAttribute('data-admin-uma-filter');
                const searchQuery = (document.getElementById('input-admin-uma-search')?.value || '').toLowerCase().trim();
                this.renderUmasList(searchQuery);
            });
        });

        // Закрытие модалки редактирования
        document.getElementById('btn-close-admin-edit-modal')?.addEventListener('click', () => this.editModal.classList.remove('active'));
        document.getElementById('btn-cancel-admin-edit')?.addEventListener('click', () => this.editModal.classList.remove('active'));
        this.editModal?.addEventListener('click', (e) => {
            if (e.target === this.editModal) this.editModal.classList.remove('active');
        });

        // Синхронизация Gametora
        document.getElementById('btn-v2-actualize-umas')?.addEventListener('click', () => this.handleActualizeGametora());

        // Загрузка JSON
        document.getElementById('btn-v2-upload-json')?.addEventListener('click', () => this.handleUploadJson());
    }

    // =========================================================================
    // 1. КОЛОНКА 1: УМЫ (СОРТИРОВКА & ПОДСЧЕТ ПРОФИЛЕЙ)
    // =========================================================================
    async loadUmas() {
        if (!this.listUmas) return;
        try {
            const [umas, allProfiles] = await Promise.all([
                api.request('/api/umas/'),
                api.request('/api/profiles/all')
            ]);

            // Подсчет профилей для каждой Умы (по uma_id и по имени)
            const countById = {};
            const countByName = {};

            allProfiles.forEach(p => {
                if (p.uma_id) {
                    countById[p.uma_id] = (countById[p.uma_id] || 0) + 1;
                }
                if (p.uma_name) {
                    const normName = p.uma_name.trim().toLowerCase();
                    countByName[normName] = (countByName[normName] || 0) + 1;
                }
            });

            this.allUmas = umas.map(u => {
                const cId = countById[u.id];
                const cName = countByName[(u.name || '').trim().toLowerCase()];
                const count = (cId !== undefined) ? cId : (cName || 0);
                return { ...u, profileCount: count };
            });

            // Каскадная сортировка:
            // 1. Количество профилей (убывание)
            // 2. Имя по алфавиту (возрастание)
            this.allUmas.sort((a, b) => {
                if (b.profileCount !== a.profileCount) {
                    return b.profileCount - a.profileCount;
                }
                return a.name.localeCompare(b.name);
            });

            // Обновляем счетчики на чипах
            const totalCount = this.allUmas.length;
            const withProfilesCount = this.allUmas.filter(u => u.profileCount > 0).length;

            const btnAll = document.getElementById('btn-admin-filter-all');
            const btnActive = document.getElementById('btn-admin-filter-active');
            if (btnAll) btnAll.textContent = `Все (${totalCount})`;
            if (btnActive) btnActive.textContent = `С профилями (${withProfilesCount})`;

            document.getElementById('admin-count-umas').textContent = totalCount;

            const searchQuery = (document.getElementById('input-admin-uma-search')?.value || '').toLowerCase().trim();
            this.renderUmasList(searchQuery);
        } catch (e) {
            console.error("Ошибка загрузки Ум:", e);
        }
    }

    renderUmasList(filterQuery = '') {
        if (!this.listUmas) return;
        this.listUmas.innerHTML = '';

        // Фильтрация по поиску и по наличию профилей
        const filtered = this.allUmas.filter(u => {
            const matchesSearch = !filterQuery || u.name.toLowerCase().includes(filterQuery);
            if (!matchesSearch) return false;

            if (this.umaFilter === 'with_profiles') {
                return u.profileCount > 0;
            }
            return true;
        });

        if (filtered.length === 0) {
            this.listUmas.innerHTML = `<div class="text-muted" style="text-align:center; padding:30px;">Персонажи не найдены</div>`;
            return;
        }

        filtered.forEach(u => {
            const card = document.createElement('div');
            card.className = `admin-entry-card ${this.selectedUmaId === u.id ? 'active' : ''}`;

            const badgeColor = u.profileCount > 0 ? 'background:rgba(168, 85, 247, 0.2); color:var(--accent-brand);' : 'background:rgba(255, 255, 255, 0.05); color:var(--text-muted);';

            card.innerHTML = `
                <div style="display:flex; align-items:center; gap:10px; overflow:hidden;">
                    <img src="${u.image_url}" class="admin-entry-avatar" alt="${u.name}">
                    <div style="overflow:hidden;">
                        <span style="font-size:13px; font-weight:700; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                            ${u.name}
                        </span>
                        <span class="badge" style="font-size:10px; margin-top:2px; ${badgeColor}">
                            ${u.profileCount} ${this.declension(u.profileCount, ['билд', 'билда', 'билдов'])}
                        </span>
                    </div>
                </div>
                <div class="admin-card-actions">
                    <button class="btn btn-ghost btn-sm btn-del-uma" style="color:var(--color-danger); padding:4px 6px;" title="Удалить Уму">✕</button>
                </div>
            `;

            card.addEventListener('click', (e) => {
                if (e.target.closest('.btn-del-uma')) return;
                this.selectedUmaId = u.id;
                this.selectedProfileId = null;
                this.renderUmasList(filterQuery);
                this.loadProfiles();
            });

            card.querySelector('.btn-del-uma').addEventListener('click', () => this.deleteItem('umas', u.id, u.name));
            this.listUmas.appendChild(card);
        });
    }

    declension(number, titles) {
        const cases = [2, 0, 1, 1, 1, 2];
        return titles[(number % 100 > 4 && number % 100 < 20) ? 2 : cases[(number % 10 < 5) ? number % 10 : 5]];
    }

    // =========================================================================
    // 2. КОЛОНКА 2: ПРОФИЛИ
    // =========================================================================
    async loadProfiles() {
        if (!this.listProfiles) return;
        if (!this.selectedUmaId) {
            this.listProfiles.innerHTML = `<div class="text-muted" style="text-align:center; padding:30px;">Выберите персонажа слева</div>`;
            this.listRuns.innerHTML = `<div class="text-muted" style="text-align:center; padding:30px;">Выберите профиль по центру</div>`;
            return;
        }

        try {
            const profs = await api.request(`/api/admin/umas/${this.selectedUmaId}/profiles`);
            document.getElementById('admin-count-profiles').textContent = profs.length;
            this.listProfiles.innerHTML = '';
            this.listRuns.innerHTML = `<div class="text-muted" style="text-align:center; padding:30px;">Выберите профиль по центру</div>`;

            if (profs.length === 0) {
                this.listProfiles.innerHTML = `
                    <div class="text-muted" style="text-align:center; padding:30px;">
                        Нет созданных профилей.<br>
                        <small>Создайте профиль во вкладке «Ввод & OCR»</small>
                    </div>
                `;
                return;
            }

            profs.forEach(p => {
                const card = document.createElement('div');
                card.className = `admin-entry-card ${this.selectedProfileId === p.id ? 'active' : ''}`;
                card.innerHTML = `
                    <div style="overflow:hidden; flex:1;">
                        <div style="font-size:13px; font-weight:700;">${p.description}</div>
                        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
                            ${p.active_slot ? `<span class="badge badge-brand" style="font-size:10px;">${p.active_slot}</span>` : 'Не в ростере'}
                        </div>
                    </div>
                    <div class="admin-card-actions">
                        <button class="btn btn-ghost btn-sm btn-edit-profile" title="Редактировать">✏️</button>
                        <button class="btn btn-ghost btn-sm btn-del-profile" style="color:var(--color-danger);" title="Удалить">✕</button>
                    </div>
                `;

                card.addEventListener('click', (e) => {
                    if (e.target.closest('button')) return;
                    this.selectedProfileId = p.id;
                    this.loadProfiles();
                    this.loadRuns();
                });

                card.querySelector('.btn-edit-profile').addEventListener('click', () => this.openEditProfileModal(p));
                card.querySelector('.btn-del-profile').addEventListener('click', () => this.deleteItem('profiles', p.id, p.description));

                this.listProfiles.appendChild(card);
            });
        } catch (e) {
            console.error("Ошибка загрузки профилей:", e);
        }
    }

    // =========================================================================
    // 3. КОЛОНКА 3: ЗАБЕГИ
    // =========================================================================
    async loadRuns() {
        if (!this.listRuns) return;
        if (!this.selectedProfileId) {
            this.listRuns.innerHTML = `<div class="text-muted" style="text-align:center; padding:30px;">Выберите профиль по центру</div>`;
            return;
        }

        try {
            const runs = await api.request(`/api/admin/profiles/${this.selectedProfileId}/runs`);
            document.getElementById('admin-count-runs').textContent = runs.length;
            this.listRuns.innerHTML = '';

            if (runs.length === 0) {
                this.listRuns.innerHTML = `<div class="text-muted" style="text-align:center; padding:30px;">Нет забегов у этого профиля</div>`;
                return;
            }

            runs.forEach(r => {
                const card = document.createElement('div');
                card.className = 'admin-entry-card';
                card.innerHTML = `
                    <div style="display:flex; align-items:center; gap:10px;">
                        <b style="font-size:14px; color:var(--color-success);">${r.score.toLocaleString()} PTS</b>
                        <small class="text-muted" style="font-size:11px;">${r.date || 'Недавно'}</small>
                    </div>
                    <div class="admin-card-actions">
                        <button class="btn btn-ghost btn-sm btn-edit-run" title="Изменить">✏️</button>
                        <button class="btn btn-ghost btn-sm btn-del-run" style="color:var(--color-danger);" title="Удалить">✕</button>
                    </div>
                `;

                card.querySelector('.btn-edit-run').addEventListener('click', () => this.openEditRunModal(r));
                card.querySelector('.btn-del-run').addEventListener('click', () => this.deleteItem('runs', r.id, `${r.score} PTS`));

                this.listRuns.appendChild(card);
            });
        } catch (e) {
            console.error("Ошибка загрузки забегов:", e);
        }
    }

    // =========================================================================
    // 4. МОДАЛЬНЫЕ ОКНА РЕДАКТИРОВАНИЯ
    // =========================================================================
    openEditProfileModal(profile) {
        this.editTitle.textContent = "Редактировать профиль";
        this.editBody.innerHTML = `
            <div>
                <label style="font-size:13px; font-weight:600; display:block; margin-bottom:6px;">Описание / Билд:</label>
                <input type="text" class="form-control" id="edit-profile-desc" value="${profile.description}" required>
            </div>
            <div>
                <label style="font-size:13px; font-weight:600; display:block; margin-bottom:6px;">Привязать к персонажу:</label>
                <select class="form-control" id="edit-profile-uma">
                    ${this.allUmas.map(u => `
                        <option value="${u.id}" ${u.id === this.selectedUmaId ? 'selected' : ''}>${u.name}</option>
                    `).join('')}
                </select>
            </div>
        `;

        this.editSaveBtn.onclick = async () => {
            const desc = document.getElementById('edit-profile-desc').value.trim();
            const umaId = parseInt(document.getElementById('edit-profile-uma').value);
            if (!desc || !umaId) return;

            try {
                await api.request(`/api/admin/profiles/${profile.id}`, 'PUT', { description: desc, uma_id: umaId });
                Toast.success("Профиль успешно обновлен");
                this.editModal.classList.remove('active');
                this.loadProfiles();
                document.dispatchEvent(new CustomEvent('profilesUpdated'));
            } catch (err) {
                Toast.error("Ошибка обновления профиля");
            }
        };

        this.editModal.classList.add('active');
    }

    async openEditRunModal(run) {
        this.editTitle.textContent = "Редактировать забег";
        const profs = await api.request(`/api/admin/umas/${this.selectedUmaId}/profiles`);

        this.editBody.innerHTML = `
            <div>
                <label style="font-size:13px; font-weight:600; display:block; margin-bottom:6px;">Счет забега (PTS):</label>
                <input type="number" class="form-control" id="edit-run-score" value="${run.score}" required>
            </div>
            <div>
                <label style="font-size:13px; font-weight:600; display:block; margin-bottom:6px;">Перенести в профиль:</label>
                <select class="form-control" id="edit-run-profile">
                    ${profs.map(p => `
                        <option value="${p.id}" ${p.id === this.selectedProfileId ? 'selected' : ''}>${p.description}</option>
                    `).join('')}
                </select>
            </div>
        `;

        this.editSaveBtn.onclick = async () => {
            const score = parseInt(document.getElementById('edit-run-score').value);
            const profId = parseInt(document.getElementById('edit-run-profile').value);
            if (!score || !profId) return;

            try {
                await api.request(`/api/admin/runs/${run.id}`, 'PUT', { score: score, profile_id: profId });
                Toast.success("Забег обновлен");
                this.editModal.classList.remove('active');
                this.loadRuns();
                document.dispatchEvent(new CustomEvent('runsDataChanged'));
            } catch (e) {
                Toast.error("Ошибка сохранения забега");
            }
        };

        this.editModal.classList.add('active');
    }

    async deleteItem(type, id, label) {
        if (!confirm(`Вы действительно хотите удалить "${label}"?`)) return;

        try {
            await api.request(`/api/admin/${type}/${id}`, 'DELETE');
            Toast.success(`Запись "${label}" успешно удалена`);

            if (type === 'umas') {
                this.selectedUmaId = null;
                this.selectedProfileId = null;
                this.loadUmas();
                this.loadProfiles();
            } else if (type === 'profiles') {
                this.selectedProfileId = null;
                this.loadProfiles();
                document.dispatchEvent(new CustomEvent('profilesUpdated'));
            } else if (type === 'runs') {
                this.loadRuns();
                document.dispatchEvent(new CustomEvent('runsDataChanged'));
            }
        } catch (e) {
            Toast.error("Ошибка при удалении записи");
        }
    }

    // =========================================================================
    // 5. UPDATER (GAMETORA & JSON)
    // =========================================================================
    async handleActualizeGametora() {
        const btn = document.getElementById('btn-v2-actualize-umas');
        btn.disabled = true;
        btn.textContent = "Синхронизация...";
        Toast.info("Подключение к Gametora...");

        try {
            const res = await api.request('/api/settings/actualize-umas', 'POST');
            Toast.success(`База актуализирована! Добавлено: ${res.added}, Обновлено: ${res.updated}`);
            this.loadUmas();
        } catch (e) {
            Toast.error("Не удалось синхронизировать базу с Gametora");
        } finally {
            btn.disabled = false;
            btn.textContent = "⚡ Запустить актуализацию";
        }
    }

    async handleUploadJson() {
        const fileInput = document.getElementById('input-v2-json-file');
        const btn = document.getElementById('btn-v2-upload-json');

        if (!fileInput.files.length) {
            Toast.warning("Сначала выберите файл 650.json");
            return;
        }

        btn.disabled = true;
        btn.textContent = "Загрузка...";
        Toast.info("Парсинг JSON файла...");

        const formData = new FormData();
        formData.append('file', fileInput.files[0]);

        try {
            const response = await fetch(`${api.baseUrl}/api/settings/actualize-umas-json`, {
                method: 'POST',
                body: formData
            });
            const res = await response.json();
            Toast.success(`Успешно! Добавлено: ${res.added}, Обновлено: ${res.updated}`);
            this.loadUmas();
            fileInput.value = '';
        } catch (e) {
            Toast.error("Ошибка при обработке JSON файла");
        } finally {
            btn.disabled = false;
            btn.textContent = "Загрузить";
        }
    }
}