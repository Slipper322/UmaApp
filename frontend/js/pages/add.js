import { api } from '../api.js';
import { Toast } from '../toast.js';
import { UmaDumpImport } from './umadump.js';

/**
 * Модуль управления вводом данных:
 * - Умный OCR-парсер с защитой от ложных дубликатов
 * - Табличный ввод с поддержкой Ctrl+V и клавиатурной навигации
 * - Единая реактивная система профилей со звездочкой ⭐ для активного ростера
 */
export class AddPage {
    constructor() {
        this.allUmas = [];
        this.allProfiles = [];
        this.parsedItems = [];

        this.initTabs();
        this.initOcrUploader();
        this.initSmartClipboardPaste();
        this.initManualSheet();
        this.initProfileForm();
        this.umaDump = new UmaDumpImport();

        this.loadBaseData();

        document.addEventListener('v2_page-add_opened', () => {
            this.loadBaseData();
        });
    }

    async loadBaseData() {
        try {
            const [umas, profiles] = await Promise.all([
                api.request('/api/umas/'),
                api.request('/api/profiles/all')
            ]);
            this.allUmas = umas;
            this.allProfiles = profiles;
            this.updateUmaDropdown();
            this.refreshAllProfileDropdowns();
            this.umaDump.setProfiles(profiles);
        } catch (e) {
            console.error("Ошибка загрузки справочников:", e);
        }
    }

    initTabs() {
        const triggers = document.querySelectorAll('#page-add .tab-trigger');
        const panes = document.querySelectorAll('#page-add .tab-pane');

        triggers.forEach(btn => {
            btn.addEventListener('click', () => {
                triggers.forEach(t => t.classList.remove('active'));
                panes.forEach(p => p.classList.remove('active'));

                btn.classList.add('active');
                const targetId = btn.getAttribute('data-tab');
                const targetPane = document.getElementById(targetId);
                if (targetPane) targetPane.classList.add('active');
            });
        });
    }

    /**
     * Единый генератор HTML-опций для всех выпадающих списков приложения.
     * Активные в ростере профили всегда помечаются ⭐.
     */
    getProfileOptionsHtml(selectedId = null) {
        let html = `<option value="" disabled ${!selectedId ? 'selected' : ''}>-- Выберите профиль --</option>`;
        this.allProfiles.forEach(p => {
            const isSelected = p.id == selectedId;
            const star = p.active_slot ? ' ⭐' : '';
            html += `<option value="${p.id}" ${isSelected ? 'selected' : ''}>${p.uma_name} (${p.description})${star}</option>`;
        });
        return html;
    }

    refreshAllProfileDropdowns() {
        // Обновляем строки быстрого ввода
        document.querySelectorAll('.sheet-profile-select').forEach(sel => {
            const currentVal = sel.value;
            sel.innerHTML = this.getProfileOptionsHtml(currentVal);
            if (currentVal) sel.value = currentVal;
        });

        // Обновляем карточки OCR
        document.querySelectorAll('.ocr-profile-select').forEach(sel => {
            const currentVal = sel.value;
            sel.innerHTML = this.getProfileOptionsHtml(currentVal);
            if (currentVal) sel.value = currentVal;
        });

        // Если в таблице еще нет строк, создаем первую
        const container = document.getElementById('manual-rows-container');
        if (container && container.children.length === 0) {
            this.addManualRow();
        }
    }

    // =========================================================================
    // 1. УМНЫЙ ГЛОБАЛЬНЫЙ БУФЕР ОБМЕНА (CTRL + V)
    // =========================================================================
    initSmartClipboardPaste() {
        window.addEventListener('paste', (e) => {
            const addPage = document.getElementById('page-add');
            if (!addPage?.classList.contains('active')) return;

            // 1. Проверяем наличие скриншота/картинки в буфере
            const items = e.clipboardData?.items;
            if (items) {
                const imageFiles = [];
                for (let i = 0; i < items.length; i++) {
                    if (items[i].type.startsWith('image/')) {
                        const file = items[i].getAsFile();
                        if (file) imageFiles.push(file);
                    }
                }

                if (imageFiles.length > 0) {
                    e.preventDefault();
                    // Автоматически переключаем на вкладку OCR
                    document.querySelector('.tab-trigger[data-tab="tab-ocr"]')?.click();
                    Toast.info(`Вставка ${imageFiles.length} скриншота(ов)...`);
                    this.handleOcrFiles(imageFiles);
                    return;
                }
            }

            // 2. Проверяем наличие текста/чисел в буфере
            const text = (e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '').trim();
            if (text && /\d+/.test(text)) {
                // Если пользователь находится в текстовом поле ввода имени профиля — не перехватываем
                if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;

                e.preventDefault();
                // Автоматически переключаем на вкладку ручного ввода
                document.querySelector('.tab-trigger[data-tab="tab-manual"]')?.click();
                this.insertScoresFromText(text);
            }
        });
    }

    // =========================================================================
    // 2. OCR UPLOADER & ДЕДУПЛИКАЦИЯ
    // =========================================================================
    initOcrUploader() {
        const dropzone = document.getElementById('ocr-dropzone');
        const fileInput = document.getElementById('ocr-file-input');

        if (!dropzone || !fileInput) return;

        dropzone.addEventListener('click', () => fileInput.click());

        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropzone.classList.add('dragover');
        });

        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropzone.classList.remove('dragover');
            if (e.dataTransfer.files.length) {
                this.handleOcrFiles(Array.from(e.dataTransfer.files));
            }
        });

        fileInput.addEventListener('change', (e) => {
            if (e.target.files.length) {
                this.handleOcrFiles(Array.from(e.target.files));
            }
        });

        document.getElementById('btn-ocr-clear')?.addEventListener('click', () => {
            this.parsedItems = [];
            this.renderOcrReview();
        });

        document.getElementById('btn-ocr-save-all')?.addEventListener('click', () => {
            this.saveAllParsed();
        });
    }

    async handleOcrFiles(files) {
        const imageFiles = files.filter(f => f.type.startsWith('image/'));
        if (imageFiles.length === 0) {
            Toast.warning("Пожалуйста, загрузите изображения (.png, .jpg, .webp)");
            return;
        }

        Toast.info(`Обработка скриншотов (${imageFiles.length} шт.)...`);

        for (const file of imageFiles) {
            try {
                const res = await api.uploadScreenshot(file);
                if (res.status === 'success' && Array.isArray(res.data)) {
                    // Изолированные Set для текущего скриншота:
                    // 1. Отслеживает ID уже сопоставленных профилей
                    const matchedProfileIdsInScreenshot = new Set();
                    // 2. Отслеживает сырые нераспознанные строки во избежание их дублирования
                    const rawItemsInScreenshot = new Set();

                    res.data.forEach(item => {
                        const rawName = (item.name || '').trim();
                        const score = parseInt(item.score) || 0;

                        // Игнорируем полностью пустые строки
                        if (!rawName && score <= 0) return;

                        // Сопоставляем профиль
                        const matchedProfile = this.findBestProfileMatch(rawName);

                        if (matchedProfile) {
                            // Если профиль УЖЕ встретился на этом скриншоте — пропускаем дубликат
                            if (matchedProfileIdsInScreenshot.has(matchedProfile.id)) {
                                return;
                            }
                            matchedProfileIdsInScreenshot.add(matchedProfile.id);

                            this.parsedItems.push({
                                id: 'ocr_' + Math.random().toString(36).substring(2, 9),
                                rawName: rawName,
                                score: score,
                                matchedProfileId: matchedProfile.id,
                                status: 'matched'
                            });
                        } else {
                            // Нераспознанные профили не отбрасываем — даем пользователю выбрать вручную!
                            // Исключаем только повторы сырой строки на одном скриншоте
                            const rawKey = `${rawName}_${score}`;
                            if (rawItemsInScreenshot.has(rawKey)) {
                                return;
                            }
                            rawItemsInScreenshot.add(rawKey);

                            this.parsedItems.push({
                                id: 'ocr_' + Math.random().toString(36).substring(2, 9),
                                rawName: rawName,
                                score: score,
                                matchedProfileId: null,
                                status: 'unmatched'
                            });
                        }
                    });
                }
            } catch (err) {
                Toast.error(`Ошибка распознавания файла ${file.name}`);
            }
        }

        this.renderOcrReview();
    }

    findBestProfileMatch(ocrRawName) {
        if (!ocrRawName) return null;

        // Полнотекстовая Unicode нормализация: очищаем от знаков пунктуации и пробелов,
        // сохраняя все буквы любых языков (Latin, Cyrillic, CJK) и цифры
        const normalize = (str) => (str || '')
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]/gu, '');

        const target = normalize(ocrRawName);
        if (target.length < 2) return null;

        // Ищем всех кандидатов, чье имя Умы содержится внутри OCR текста
        const candidates = this.allProfiles.filter(p => {
            const pName = normalize(p.uma_name);
            if (pName.length < 2) return false;
            return target.includes(pName);
        });

        if (candidates.length === 0) return null;

        // Сортировка кандидатов по умному приоритету:
        // 1. Профиль, стоящий в активном ростере 5x3 прямо сейчас (active_slot)
        // 2. Длина имени (более длинные и точные имена имеют приоритет)
        // 3. Самый свежий созданный профиль (id desc)
        candidates.sort((a, b) => {
            const aActive = Boolean(a.active_slot);
            const bActive = Boolean(b.active_slot);
            if (aActive !== bActive) return bActive ? 1 : -1;

            const aLen = normalize(a.uma_name).length;
            const bLen = normalize(b.uma_name).length;
            if (aLen !== bLen) return bLen - aLen;

            return b.id - a.id;
        });

        return candidates[0];
    }

    renderOcrReview() {
        const section = document.getElementById('ocr-review-section');
        const container = document.getElementById('ocr-results-list');
        const summary = document.getElementById('ocr-summary-text');

        if (!section || !container) return;

        if (this.parsedItems.length === 0) {
            section.style.display = 'none';
            container.innerHTML = '';
            return;
        }

        section.style.display = 'block';
        container.innerHTML = '';

        const matchedCount = this.parsedItems.filter(i => i.matchedProfileId).length;
        if (summary) {
            summary.textContent = `Всего забегов: ${this.parsedItems.length} | Сопоставлено: ${matchedCount} | Требуют выбора: ${this.parsedItems.length - matchedCount}`;
        }

        this.parsedItems.forEach((item, index) => {
            const row = document.createElement('div');
            row.className = `ocr-card-row ${item.status}`;
            row.id = `row-${item.id}`;

            const selectedProfile = this.allProfiles.find(p => p.id === item.matchedProfileId);
            const avatarUrl = selectedProfile ? selectedProfile.uma_image : 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="%23221544"/></svg>';

            row.innerHTML = `
                <span class="text-muted" style="font-size:12px; font-weight:600;">#${index + 1}</span>
                <span class="ocr-raw-name" title="OCR Текст: ${item.rawName}">🔍 ${item.rawName}</span>
                <div>
                    <input type="number" class="form-control ocr-score-input" value="${item.score}" placeholder="PTS" style="font-weight:700;">
                </div>
                <div class="profile-select-wrapper">
                    <img src="${avatarUrl}" class="profile-avatar-preview">
                    <select class="form-control ocr-profile-select" style="flex:1;">
                        ${this.getProfileOptionsHtml(item.matchedProfileId)}
                    </select>
                </div>
                <div>
                    <button class="btn btn-ghost btn-sm btn-del-ocr" style="color:var(--color-danger);" title="Удалить строку">✕</button>
                </div>
            `;

            const selectEl = row.querySelector('.ocr-profile-select');
            const avatarEl = row.querySelector('.profile-avatar-preview');
            const scoreInput = row.querySelector('.ocr-score-input');

            selectEl.addEventListener('change', () => {
                const pid = parseInt(selectEl.value);
                item.matchedProfileId = pid;
                item.status = 'matched';
                row.className = `ocr-card-row matched`;
                const prof = this.allProfiles.find(p => p.id === pid);
                if (prof) avatarEl.src = prof.uma_image;
            });

            scoreInput.addEventListener('change', () => {
                item.score = parseInt(scoreInput.value) || 0;
            });

            row.querySelector('.btn-del-ocr').addEventListener('click', () => {
                this.parsedItems = this.parsedItems.filter(i => i.id !== item.id);
                this.renderOcrReview();
            });

            container.appendChild(row);
        });
    }

    async saveAllParsed() {
        const readyItems = this.parsedItems.filter(i => i.matchedProfileId && i.score > 0);
        if (readyItems.length === 0) {
            Toast.warning("Нет готовых строк для сохранения. Выберите профили.");
            return;
        }

        const saveBtn = document.getElementById('btn-ocr-save-all');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Сохранение...';

        let savedCount = 0;
        const remaining = [];

        for (const item of this.parsedItems) {
            if (item.matchedProfileId && item.score > 0) {
                try {
                    await api.request(`/api/runs/target/${item.matchedProfileId}`, 'POST', { score: item.score });
                    savedCount++;
                } catch (e) {
                    remaining.push(item);
                }
            } else {
                remaining.push(item);
            }
        }

        this.parsedItems = remaining;
        saveBtn.disabled = false;
        saveBtn.textContent = '💾 Сохранить в базу';

        if (savedCount > 0) {
            Toast.success(`Успешно сохранено забегов: ${savedCount}`);
            document.dispatchEvent(new CustomEvent('runsDataChanged'));
        }
        this.renderOcrReview();
    }

    // =========================================================================
    // 3. ТАБЛИЧНЫЙ СЕРИЙНЫЙ ВВОД
    // =========================================================================
    initManualSheet() {
        const addBtn = document.getElementById('btn-add-manual-row');
        const saveBtn = document.getElementById('btn-manual-save-all');
        const pasteBtn = document.getElementById('btn-manual-paste-modal');

        addBtn?.addEventListener('click', () => this.addManualRow());
        saveBtn?.addEventListener('click', () => this.saveManualRows());
        pasteBtn?.addEventListener('click', () => this.pasteScoresFromClipboard());
    }

    addManualRow(defaultProfileId = null, defaultScore = '') {
        const container = document.getElementById('manual-rows-container');
        if (!container) return;

        // Если профиль не передан, наследуем его из предыдущей строки
        if (!defaultProfileId) {
            const prevSelects = container.querySelectorAll('.sheet-profile-select');
            if (prevSelects.length > 0) {
                defaultProfileId = prevSelects[prevSelects.length - 1].value;
            }
        }

        const row = document.createElement('div');
        row.className = 'sheet-row';
        const rowIndex = container.children.length + 1;

        row.innerHTML = `
            <span class="sheet-row-num">${rowIndex}</span>
            <div>
                <select class="form-control sheet-profile-select">
                    ${this.getProfileOptionsHtml(defaultProfileId)}
                </select>
            </div>
            <div>
                <input type="number" class="form-control sheet-score-input" placeholder="Очки (PTS)" value="${defaultScore}" style="font-weight:700;">
            </div>
            <div style="text-align:center;">
                <button class="btn btn-ghost btn-sm sheet-del-btn" style="color:var(--color-danger);">✕</button>
            </div>
        `;

        const scoreInput = row.querySelector('.sheet-score-input');
        scoreInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.addManualRow();
            }
        });

        row.querySelector('.sheet-del-btn').addEventListener('click', () => {
            row.remove();
            this.renumberSheetRows();
        });

        container.appendChild(row);
        scoreInput.focus();
    }

    renumberSheetRows() {
        const rows = document.querySelectorAll('#manual-rows-container .sheet-row');
        rows.forEach((r, idx) => {
            const num = r.querySelector('.sheet-row-num');
            if (num) num.textContent = idx + 1;
        });
    }

    async pasteScoresFromClipboard() {
        try {
            let text = '';
            if (navigator.clipboard && navigator.clipboard.readText) {
                text = await navigator.clipboard.readText();
            }
            if (!text) {
                text = prompt("Вставьте столбец PTS (или просто нажмите Ctrl+V на странице):");
            }
            if (!text) return;
            this.insertScoresFromText(text);
        } catch (err) {
            const fallbackText = prompt("Вставьте столбец PTS:");
            if (fallbackText) this.insertScoresFromText(fallbackText);
        }
    }

    insertScoresFromText(text) {
        const numbers = text
            .split(/[\r\n\t,; ]+/)
            .map(s => s.trim())
            .filter(s => /^\d+$/.test(s) && parseInt(s) > 0);

        if (numbers.length === 0) {
            Toast.warning("В буфере обмена не найдено чисел PTS");
            return;
        }

        const prevSelects = document.querySelectorAll('#manual-rows-container .sheet-profile-select');
        const defaultProfileId = prevSelects.length > 0 ? prevSelects[prevSelects.length - 1].value : null;

        numbers.forEach(scoreStr => {
            this.addManualRow(defaultProfileId, parseInt(scoreStr));
        });
        Toast.success(`Успешно вставлено ${numbers.length} строк(и)`);
    }

    async saveManualRows() {
        const rows = document.querySelectorAll('#manual-rows-container .sheet-row');
        let saved = 0;

        for (const row of Array.from(rows)) {
            const pid = row.querySelector('.sheet-profile-select')?.value;
            const score = row.querySelector('.sheet-score-input')?.value;

            if (pid && score && parseInt(score) > 0) {
                try {
                    await api.request(`/api/runs/target/${pid}`, 'POST', { score: parseInt(score) });
                    row.remove();
                    saved++;
                } catch (e) {
                    row.style.background = 'rgba(239, 68, 68, 0.15)';
                }
            }
        }

        this.renumberSheetRows();
        if (saved > 0) {
            Toast.success(`Сохранено ${saved} забегов`);
            document.dispatchEvent(new CustomEvent('runsDataChanged'));
        }
        if (document.querySelectorAll('#manual-rows-container .sheet-row').length === 0) {
            this.addManualRow();
        }
    }

    // =========================================================================
    // 4. СОЗДАНИЕ ПРОФИЛЕЙ
    // =========================================================================
    updateUmaDropdown() {
        const select = document.getElementById('v2-create-uma-select');
        if (!select) return;

        select.innerHTML = '<option value="" disabled selected>-- Выберите Уму --</option>';
        this.allUmas.forEach(u => {
            select.innerHTML += `<option value="${u.id}">${u.name}</option>`;
        });
    }

    initProfileForm() {
        const form = document.getElementById('form-v2-create-profile');
        if (!form) return;

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const umaId = parseInt(document.getElementById('v2-create-uma-select').value);
            const desc = document.getElementById('v2-create-desc-input').value.trim();

            if (!umaId || !desc) {
                Toast.warning("Заполните все поля");
                return;
            }

            try {
                await api.request('/api/profiles/', 'POST', { uma_id: umaId, description: desc });
                Toast.success(`Профиль "${desc}" успешно создан!`);
                form.reset();
                await this.loadBaseData();
                document.dispatchEvent(new CustomEvent('profilesUpdated'));
            } catch (err) {
                Toast.error("Ошибка при создании профиля");
            }
        });
    }
}
