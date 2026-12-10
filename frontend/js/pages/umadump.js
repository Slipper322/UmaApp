import { api } from '../api.js';
import { Toast } from '../toast.js';

const normalizeName = name => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export class UmaDumpImport {
    constructor() {
        this.input = document.getElementById('umadump-file-input');
        this.review = document.getElementById('umadump-review');
        this.builds = document.getElementById('umadump-builds');
        this.summary = document.getElementById('umadump-summary');
        this.errors = document.getElementById('umadump-errors');
        this.save = document.getElementById('btn-umadump-save');
        this.clear = document.getElementById('btn-umadump-clear');
        this.rows = new Map();
        this.profileChoices = new Map();
        this.profiles = [];
        this.failures = [];
        this.skipped = 0;
        this.busy = '';

        this.input.addEventListener('change', () => this.loadFiles());
        this.save.addEventListener('click', () => this.saveSelected());
        this.clear.addEventListener('click', () => {
            this.rows.clear();
            this.profileChoices.clear();
            this.failures = [];
            this.skipped = 0;
            this.render();
        });
        this.render();
    }

    setProfiles(profiles) {
        this.profiles = profiles;
        this.render();
    }

    async loadFiles() {
        const files = Array.from(this.input.files);
        this.input.value = '';
        this.failures = [];
        this.busy = 'Чтение реплеев…';
        this.render();
        for (const file of files) {
            const form = new FormData();
            form.append('file', file);
            try {
                const result = await api.request('/api/runs/umadump/preview', 'POST', form);
                this.skipped += result.skipped_count;
                for (const run of result.runs) {
                    if (this.rows.has(run.source_key)) {
                        this.skipped++;
                    } else {
                        this.rows.set(run.source_key, run);
                    }
                }
            } catch (error) {
                this.failures.push(file.name + ' · ' + error.message);
            }
        }
        this.busy = '';
        this.render();
    }

    render() {
        this.builds.replaceChildren();
        this.errors.replaceChildren();
        this.errors.hidden = this.failures.length === 0;
        for (const message of this.failures) {
            const error = document.createElement('li');
            error.textContent = message;
            this.errors.append(error);
        }
        this.review.hidden = !(this.rows.size || this.skipped || this.failures.length || this.busy);
        this.builds.hidden = this.rows.size === 0;
        this.input.disabled = this.clear.disabled = Boolean(this.busy);

        const byBuild = new Map();
        const buildCounts = new Map();
        for (const run of this.rows.values()) {
            if (!byBuild.has(run.build_key)) {
                byBuild.set(run.build_key, []);
                buildCounts.set(run.character, (buildCounts.get(run.character) ?? 0) + 1);
            }
            byBuild.get(run.build_key).push(run);
        }
        this.groups = [];
        for (const runs of byBuild.values()) {
            const row = document.createElement('div');
            row.className = 'sheet-row umadump-row';
            const [run] = runs;
            const title = document.createElement('strong');
            title.textContent = run.character + ' · ' + run.distance;
            const veteran = document.createElement('div');
            veteran.className = 'text-muted';
            const slots = [...new Set(runs.map(item => item.slot))].sort();
            veteran.textContent = 'Билд ' + run.veteran_id + ' · слоты ' + slots.join(', ');
            const label = document.createElement('div');
            label.append(title, veteran);

            const scores = runs.map(item => item.score.toLocaleString('ru-RU'));
            const points = document.createElement(runs.length === 1 ? 'span' : 'details');
            if (runs.length === 1) {
                points.textContent = scores[0] + ' PTS';
            } else {
                const summary = document.createElement('summary');
                summary.textContent = runs.length + ' заб. · PTS';
                points.append(summary, scores.join(' · '));
            }

            const select = document.createElement('select');
            select.className = 'form-control';
            select.setAttribute('aria-label', 'Профиль для ' + title.textContent + ' · ' + run.veteran_id);
            select.add(new Option('— Выберите профиль —', ''));
            const name = normalizeName(run.character);
            for (const profile of this.profiles) {
                const star = profile.active_slot ? ' ⭐' : '';
                select.add(new Option(profile.uma_name + ' (' + profile.description + ')' + star, profile.id));
            }
            const matches = this.profiles.filter(profile => normalizeName(profile.uma_name) === name);
            const suggested = matches.length === 1 && buildCounts.get(run.character) === 1
                ? String(matches[0].id) : '';
            select.value = this.profileChoices.get(run.build_key) ?? suggested;
            select.disabled = Boolean(this.busy);
            select.addEventListener('change', () => {
                this.profileChoices.set(run.build_key, select.value);
                this.updateSummary();
            });

            row.append(label, points, select);
            this.builds.append(row);
            this.groups.push({ runs, select });
        }
        this.updateSummary();
    }

    updateSummary() {
        const selected = this.groups.reduce((count, { runs, select }) => count + (select.value ? runs.length : 0), 0);
        const duplicates = this.skipped ? ' · повторов пропущено ' + this.skipped : '';
        this.summary.textContent = this.busy || 'К сохранению ' + selected + ' из ' + this.rows.size + duplicates;
        this.save.disabled = Boolean(this.busy) || selected === 0;
    }

    async saveSelected() {
        const runs = this.groups.flatMap(({ runs, select }) => select.value
            ? runs.map(({ source_key, score, run_date }) => ({
                source_key, score, run_date, profile_id: Number(select.value)
            })) : []);
        this.busy = 'Сохранение…';
        this.failures = [];
        this.render();
        try {
            const result = await api.request('/api/runs/umadump', 'POST', runs);
            runs.forEach(run => this.rows.delete(run.source_key));
            this.skipped += result.skipped_count;
            Toast.success('Сохранено забегов UmaDump: ' + result.added_count);
            if (result.added_count) document.dispatchEvent(new CustomEvent('runsDataChanged'));
        } catch (error) {
            this.failures.push(error.message);
        } finally {
            this.busy = '';
            this.render();
        }
    }
}
