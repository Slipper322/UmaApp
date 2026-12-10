/**
 * Единый модуль математических и аналитических расчетов Uma Analytics v2:
 * - Smart MVP Points (боевой рейтинг)
 * - Расчет групповых и глобальных тоталов (Avg, Max, Min)
 * - Определение MVP и LVP (абсолютных и групповых)
 * - Цветовые градиенты HSL для ранжирования
 */

/**
 * Рассчитывает сбалансированный показатель Smart MVP Points:
 * Учитывает:
 * 1. Взвешенное ядро: 60% Avg + 25% Floor 20% (защита от провала) + 15% Peak 20% (бонус рекорда)
 * 2. Штраф за волатильность (CV%): стабильные персонажи надежнее фармят очки
 * 3. Вес опыта (N): логарифмическая зрелость выборки, созревающая к N >= 12 забегам
 */
export function calcMvpScore(stats) {
    if (!stats || !stats.avg) return 0;

    const avg = Number(stats.avg) || 0;
    const floor = Number(stats.floor_risk) || (stats.min ? Number(stats.min) : avg * 0.8);
    const peak = Number(stats.peak_potential) || (stats.max ? Number(stats.max) : avg * 1.2);
    const cv = Number(stats.cv) || 15;
    const count = Number(stats.count) || 1;

    // 1. Взвешенное ядро очков
    const coreScore = (0.60 * avg) + (0.25 * floor) + (0.15 * peak);

    // 2. Множитель стабильности (штраф за высокий разброс)
    const stabilityMultiplier = Math.max(0.70, 1 - (cv / 200));

    // 3. Вес зрелости выборки (отсекает случайные разовые проки при N=1..3)
    const confidenceWeight = Math.min(1.0, 0.40 + (0.60 * (Math.min(count, 12) / 12)));

    return Math.round(coreScore * stabilityMultiplier * confidenceWeight);
}

/**
 * Расчет суммарных тоталов (Avg, Max, Min) для переданного списка персонажей
 */
export function calcTotals(profilesList) {
    let sumAvg = 0;
    let sumMax = 0;
    let sumMin = 0;

    profilesList.forEach(p => {
        if (p && p.stats) {
            sumAvg += Number(p.stats.avg) || 0;
            sumMax += Number(p.stats.max) || 0;
            sumMin += Number(p.stats.min) || 0;
        }
    });

    return {
        avg: Math.round(sumAvg),
        max: Math.round(sumMax),
        min: Math.round(sumMin)
    };
}

/**
 * Анализирует ростер и возвращает ID абсолютных и групповых лидеров (MVP) и аутсайдеров (LVP)
 */
export function identifyMvpAndLvp(rosterDict) {
    const allAssigned = [];
    const groupMap = {};

    // Собираем всех участников с рассчитанными MVP очками
    for (const [dist, profs] of Object.entries(rosterDict)) {
        groupMap[dist] = [];
        profs.forEach(p => {
            if (p && p.stats) {
                const score = calcMvpScore(p.stats);
                const item = { id: p.id, dist, score };
                allAssigned.push(item);
                groupMap[dist].push(item);
            }
        });
    }

    if (allAssigned.length === 0) {
        return {
            absoluteMvpId: null,
            absoluteLvpId: null,
            groupMvpIds: [],
            groupLvpIds: []
        };
    }

    // Абсолютный MVP и Абсолютный LVP
    allAssigned.sort((a, b) => b.score - a.score);
    const absoluteMvpId = allAssigned[0].id;
    const absoluteLvpId = allAssigned.length > 1 ? allAssigned[allAssigned.length - 1].id : null;

    // Групповые лидеры и аутсайдеры
    const groupMvpIds = [];
    const groupLvpIds = [];

    for (const [_, items] of Object.entries(groupMap)) {
        if (items.length > 0) {
            items.sort((a, b) => b.score - a.score);
            groupMvpIds.push(items[0].id);
            if (items.length > 1) {
                groupLvpIds.push(items[items.length - 1].id);
            }
        }
    }

    return {
        absoluteMvpId,
        absoluteLvpId,
        groupMvpIds,
        groupLvpIds
    };
}

/**
 * Возвращает цвет HSL с плавным переходом от Зеленого (120°) через Желтый (55°) к Красному (0°)
 */
export function getRankColor(rankIndex, totalCount = 15, isInverse = false) {
    let ratio = Math.max(0, Math.min(1, rankIndex / Math.max(1, totalCount - 1)));
    if (isInverse) ratio = 1 - ratio;

    const hue = Math.round(120 * (1 - ratio));
    return `hsl(${hue}, 85%, 48%)`;
}