import { api } from '../api.js';
import { Toast } from '../toast.js';

const tracks = ['Sprint', 'Mile', 'Medium', 'Long', 'Dirt'];
const styles = ['front', 'pace', 'late', 'end'];
const styleAptitudes = ['nige', 'senko', 'sashi', 'oikomi'];
const grade = value => '–GFEDCBAS'[value] ?? '–';
const points = value => Math.round(value).toLocaleString('ru-RU');
const normalize = name => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
};

export class VeteransPage {
    constructor() {
        this.page = document.getElementById('page-veterans');
        this.list = document.getElementById('veterans-list');
        this.file = document.getElementById('veterans-file');
        this.sync = document.getElementById('veterans-sync');
        this.status = document.getElementById('veterans-status');
        this.errors = document.getElementById('veterans-errors');
        this.account = document.getElementById('veterans-account');
        this.search = document.getElementById('veterans-search');
        this.form = document.getElementById('trials-simulation');
        this.start = document.getElementById('trials-start');
        this.cancel = document.getElementById('trials-cancel');
        this.progress = document.getElementById('trials-progress');
        this.results = document.getElementById('trials-results');
        this.veterans = [];
        this.profiles = [];

        document.addEventListener('v2_page-veterans_opened', () => this.refresh());
        setInterval(() => {
            if (this.page.classList.contains('active') && this.configured && !this.syncing) this.refresh();
        }, 10000);
        this.file.addEventListener('change', () => {
            const [file] = this.file.files;
            if (!file) return;
            const body = new FormData();
            body.append('file', file);
            this.file.value = '';
            this.syncCollection('/api/umadump/veterans', body);
        });
        this.sync.addEventListener('click', () => this.syncCollection('/api/umadump/sync'));
        this.search.addEventListener('input', () => this.renderVeterans());
        this.account.addEventListener('change', () => {
            this.stopSimulation('');
            this.results.replaceChildren();
            this.renderVeterans();
        });
        this.form.addEventListener('submit', event => {
            event.preventDefault();
            this.simulate();
        });
        this.cancel.addEventListener('click', () => this.stopSimulation('Симуляция остановлена.'));
    }

    async refresh() {
        if (this.refreshing) return;
        this.refreshing = true;
        try {
            const [status, veterans, profiles] = await Promise.all([
                api.request('/api/umadump/status'),
                api.request('/api/umadump/veterans'),
                api.request('/api/profiles/all')
            ]);
            this.configured = status.configured;
            const scan = status.scanned_at ? new Date(status.scanned_at).toLocaleString('ru-RU') : 'ожидается';
            const source = status.configured
                ? 'Последняя проверка папки · ' + scan
                : 'Выберите trained_chara_data.json или настройте папку экспорта.';
            this.status.textContent = source + ' · Билдов: ' + status.veterans
                + ' · Забегов ждут сопоставления: ' + status.pending;
            this.showErrors(status.errors);
            const revision = JSON.stringify([veterans, profiles]);
            if (revision !== this.revision) {
                this.revision = revision;
                this.veterans = veterans;
                this.profiles = profiles;
                this.renderAccounts();
                this.renderVeterans();
            }
        } catch (error) {
            this.showErrors([error.message]);
        } finally {
            this.refreshing = false;
            this.sync.disabled = !this.configured || Boolean(this.syncing);
        }
    }

    showErrors(messages) {
        this.errors.replaceChildren(...messages.map(message => element('li', message)));
        this.errors.hidden = messages.length === 0;
    }

    async syncCollection(endpoint, data = null) {
        this.syncing = this.sync.disabled = this.file.disabled = true;
        try {
            const result = await api.request(endpoint, 'POST', data);
            await this.refresh();
            if (result.added_count) document.dispatchEvent(new CustomEvent('runsDataChanged'));
            if (!result.errors?.length) Toast.success('Данные UmaDump обновлены');
        } catch (error) {
            this.showErrors([error.message]);
        } finally {
            this.syncing = this.file.disabled = false;
            this.sync.disabled = !this.configured;
        }
    }

    renderAccounts() {
        const selected = this.account.value;
        const accounts = [...new Set(this.veterans.map(veteran => veteran.account))];
        this.account.replaceChildren(...accounts.map(account => new Option(account, account)));
        if (accounts.includes(selected)) this.account.value = selected;
        document.getElementById('veterans-account-field').hidden = accounts.length < 2;
    }

    renderVeterans() {
        const search = normalize(this.search.value);
        const pool = this.veterans.filter(veteran => veteran.account === this.account.value && veteran.available);
        const visible = pool.filter(veteran => normalize(veteran.name + veteran.title).includes(search))
            .sort((a, b) => b.rankScore - a.rankScore || a.name.localeCompare(b.name));
        const linked = new Set(this.veterans.map(veteran => veteran.profileId));
        this.list.replaceChildren(...visible.map(veteran => this.veteranDetails(veteran, linked)));
        if (!visible.length) this.list.append(element('p', pool.length ? 'Билды не найдены.' : 'Импортируйте список воспитанных ум.', 'text-muted'));
        this.start.disabled = Boolean(this.worker) || pool.length === 0;
    }

    veteranDetails(veteran, linked) {
        const details = element('details');
        const title = [veteran.name, veteran.title, 'Рейтинг ' + points(veteran.rankScore), veteran.activeSlot]
            .filter(Boolean).join(' · ');
        details.append(element('summary', title));
        const stats = 'SPD ' + veteran.speed + ' / STA ' + veteran.stamina + ' / POW ' + veteran.power
            + ' / GUT ' + veteran.guts + ' / WIT ' + veteran.wit;
        const apt = veteran.aptitudes;
        const aptitudes = [
            'Turf ' + grade(apt.turf), 'Dirt ' + grade(apt.dirt), 'Sprint ' + grade(apt.short),
            'Mile ' + grade(apt.mile), 'Medium ' + grade(apt.middle), 'Long ' + grade(apt.long),
            ...styles.map((style, index) => style + ' ' + grade(apt[styleAptitudes[index]]))
        ].join(' · ');
        details.append(element('p', stats), element('p', aptitudes, 'text-muted'));
        const skills = element('p', '', 'text-muted');
        details.append(skills);
        details.addEventListener('toggle', async () => {
            if (!details.open || skills.textContent) return;
            this.skillNamesPromise ??= fetch('/vendor/uma-tt/skill-names.json')
                .then(response => response.json()).catch(() => ({}));
            const names = await this.skillNamesPromise;
            skills.textContent = veteran.skills.map(skill => (names[skill.id] || '#' + skill.id)
                + (skill.level > 1 ? ' Lv. ' + skill.level : '')).join(' · ');
        });
        if (veteran.profileId) {
            const profile = this.profiles.find(item => item.id === veteran.profileId);
            details.append(element('p', 'Профиль · ' + (profile?.description ?? veteran.profileId), 'text-muted'));
        }
        const alternatives = this.profiles.filter(profile =>
            !linked.has(profile.id) && normalize(profile.uma_name) === normalize(veteran.name)
        );
        if (veteran.profileId && !alternatives.length) return details;
        const toolbar = element('div', '', 'veterans-toolbar');
        const select = element('select', '', 'form-control');
        select.setAttribute('aria-label', 'Профиль для ' + title);
        select.add(new Option(veteran.profileId ? 'Выбрать другой профиль' : 'Создать новый профиль', ''));
        for (const profile of alternatives) {
            select.add(new Option(profile.description || profile.uma_name, profile.id));
        }
        const save = element('button', 'Привязать профиль', 'btn btn-secondary btn-sm');
        const feedback = element('span', '', 'text-muted');
        save.disabled = Boolean(veteran.profileId);
        select.addEventListener('change', () => { save.disabled = Boolean(veteran.profileId && !select.value); });
        save.addEventListener('click', async () => {
            save.disabled = true;
            try {
                await api.request('/api/umadump/veterans/' + veteran.id + '/profile', 'POST',
                    { profile_id: select.value ? Number(select.value) : null });
                await this.refresh();
                document.dispatchEvent(new CustomEvent('profilesUpdated'));
            } catch (error) {
                feedback.textContent = error.message;
            } finally {
                save.disabled = false;
            }
        });
        toolbar.append(select, save, feedback);
        details.append(toolbar);
        return details;
    }

    simulate() {
        const account = this.veterans.filter(veteran => veteran.account === this.account.value);
        const veterans = account.filter(veteran => veteran.available);
        if (!veterans.length) return;
        const baseline = Object.fromEntries(tracks.map(track => [track.toLowerCase(), []]));
        for (const veteran of account) {
            const [distance, position] = veteran.activeSlot?.split('_') ?? [];
            if (!baseline[distance]) continue;
            const bestStyle = styleAptitudes.reduce((best, apt, index) =>
                veteran.aptitudes[apt] > veteran.aptitudes[styleAptitudes[best]] ? index : best, 0);
            baseline[distance].push({
                veteranId: veteran.id,
                style: styles[(veteran.rosterStyle || veteran.runningStyle) - 1] ?? styles[bestStyle],
                isAce: position === '1',
            });
        }
        const form = this.form.elements;
        const options = {
            objective: form.objective.value,
            matches: Number(form.matchCount.value),
            supportBonusPct: Number(form.supportBonusPct.value),
            oppMargin: Number(form.oppMargin.value),
            mood: Number(form.mood.value),
            screenSeeds: 8,
        };
        this.results.replaceChildren();
        const baselineCount = Object.values(baseline).reduce((sum, squad) => sum + squad.length, 0);
        const activeCount = this.profiles.filter(profile => profile.active_slot).length;
        if (baselineCount < activeCount) {
            this.results.append(element('p', 'У активного состава привязано ' + baselineCount + ' из '
                + activeCount + ' профилей. Для полного сравнения привяжите остальные билды.', 'text-muted'));
        }
        this.worker = new Worker(new URL('../simulation-worker.js', import.meta.url), { type: 'module' });
        this.start.disabled = true;
        this.cancel.hidden = false;
        this.progress.textContent = 'Запуск симуляции…';
        this.worker.onerror = () => this.stopSimulation('Симулятор не запустился.');
        this.worker.onmessage = ({ data }) => {
            if (data.stage) {
                this.progress.textContent = data.stage + (data.total ? ' · ' + data.done + ' / ' + data.total : '');
            } else if (data.error) {
                this.stopSimulation(data.error);
            } else {
                this.stopSimulation('Прогнаны все билды выбранного аккаунта.');
                this.renderSimulations(data);
            }
        };
        this.worker.postMessage({ veterans, baseline, baselineVeterans: account, options });
    }

    stopSimulation(message) {
        this.worker?.terminate();
        this.worker = null;
        this.cancel.hidden = true;
        this.start.disabled = !this.veterans.some(item => item.available && item.account === this.account.value);
        this.progress.textContent = message;
    }

    renderSimulations({ results, current, ranked }) {
        if (current) this.results.append(this.renderLineup(current, 'Текущий состав', false));
        results.forEach((result, index) => {
            this.results.append(this.renderLineup(result, index ? 'Вариант ' + (index + 1) : 'Рекомендация', true));
        });
        const details = element('details', '', 'trials-result');
        details.append(element('summary', 'Результаты всех билдов по дистанциям'));
        const track = element('select', '', 'form-control');
        track.setAttribute('aria-label', 'Дистанция личных прогонов');
        tracks.forEach(name => track.add(new Option(name, name.toLowerCase())));
        const list = element('ol', '', 'veterans-list');
        const draw = () => {
            const veterans = new Map(this.veterans.map(item => [item.id, item]));
            list.replaceChildren(...ranked.filter(item => item.track === track.value).map(score => {
                const veteran = veterans.get(score.veteranId);
                return element('li', (veteran ? veteran.name + ' ' + veteran.title : '#' + score.veteranId)
                    + ' · ' + styles[score.style - 1] + ' · ' + points(score.avgPts) + ' PTS');
            }));
        };
        track.addEventListener('change', draw);
        draw();
        details.append(track, list);
        this.results.append(details);
    }

    renderLineup(result, label, canApply) {
        const section = element('section', '', 'trials-result');
        const grid = element('div', '', 'trials-lineup');
        const slots = [];
        const byId = new Map(this.veterans.map(veteran => [veteran.id, veteran]));
        for (const name of tracks) {
            const track = result.tracks[name.toLowerCase()];
            const column = element('div', '', 'trials-track');
            const runners = [...track.runners].sort((a, b) => Number(b.isAce) - Number(a.isAce));
            const list = element('ol');
            for (const [index, runner] of runners.entries()) {
                const veteran = byId.get(runner.id);
                const actual = veteran?.actualRuns
                    ? ' · факт ' + points(veteran.actualAverage) + ' PTS (' + veteran.actualRuns + ')' : '';
                list.append(element('li', runner.name + ' ' + runner.title + ' · ' + runner.style
                    + (runner.isAce ? ' · ACE' : '') + ' · ' + points(runner.avgIndivPts) + ' PTS' + actual));
                slots.push({ veteran_id: runner.id, distance: name.toLowerCase(),
                    position: index + 1, style: styles.indexOf(runner.style) + 1 });
            }
            column.append(element('strong', name + ' · победы ' + track.winPct + '%'), list);
            grid.append(column);
        }
        section.append(element('h4', label + ' · ' + slots.length + '/15'));
        section.append(element('p', points(result.meanScore) + ' PTS в среднем · P90 ' + points(result.p90Score)
            + ' · ' + result.matchesSimulated + ' матчей', 'text-muted'), grid);
        if (result.warnings.length) section.append(element('p', result.warnings.join(' · '), 'text-muted'));
        if (canApply && slots.length) {
            const apply = element('button', 'Поставить в ростер', 'btn btn-secondary btn-sm');
            const feedback = element('span', '', 'text-muted');
            apply.addEventListener('click', async () => {
                if (!window.confirm('Заменить активный ростер этим составом (' + slots.length + '/15)?')) return;
                apply.disabled = true;
                try {
                    await api.request('/api/umadump/roster', 'POST', slots);
                    await this.refresh();
                    document.dispatchEvent(new CustomEvent('profilesUpdated'));
                    document.dispatchEvent(new CustomEvent('rosterChanged'));
                    Toast.success('Активный ростер обновлён');
                } catch (error) {
                    feedback.textContent = error.message;
                } finally {
                    apply.disabled = false;
                }
            });
            section.append(apply, feedback);
        }
        return section;
    }
}
