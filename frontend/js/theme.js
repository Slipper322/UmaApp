/**
 * Менеджер тем и цветовых палитр с сохранением в localStorage.
 */
export class ThemeManager {
    static init() {
        const savedTheme = localStorage.getItem('uma_v2_theme') || 'midnight';
        const savedAccent = localStorage.getItem('uma_v2_accent') || 'purple';

        this.applyTheme(savedTheme);
        this.applyAccent(savedAccent);
        this.initEvents();
    }

    static applyTheme(theme) {
        const root = document.documentElement;
        if (theme === 'midnight') {
            root.removeAttribute('data-theme');
        } else {
            root.setAttribute('data-theme', theme);
        }
        localStorage.setItem('uma_v2_theme', theme);
    }

    static applyAccent(accent) {
        const root = document.documentElement;
        if (accent === 'purple') {
            root.removeAttribute('data-accent');
        } else {
            root.setAttribute('data-accent', accent);
        }
        localStorage.setItem('uma_v2_accent', accent);
    }

    static initEvents() {
        const modal = document.getElementById('modal-theme');
        const openBtn = document.getElementById('btn-open-theme-modal');
        const closeBtn = document.getElementById('btn-close-theme-modal');
        const okBtn = document.getElementById('btn-theme-ok');

        if (openBtn) openBtn.onclick = () => modal.classList.add('active');
        if (closeBtn) closeBtn.onclick = () => modal.classList.remove('active');
        if (okBtn) okBtn.onclick = () => modal.classList.remove('active');

        modal.onclick = (e) => {
            if (e.target === modal) modal.classList.remove('active');
        };

        document.querySelectorAll('[data-set-theme]').forEach(btn => {
            btn.onclick = () => this.applyTheme(btn.getAttribute('data-set-theme'));
        });

        document.querySelectorAll('[data-set-accent]').forEach(btn => {
            btn.onclick = () => this.applyAccent(btn.getAttribute('data-set-accent'));
        });
    }
}