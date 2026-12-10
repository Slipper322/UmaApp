import math
import statistics
from backend.core.logger import get_logger

logger = get_logger(__name__)

class StatsService:
    @staticmethod
    def calculate_profile_stats(scores: list[int], global_avg: float = None, global_std: float = None) -> dict:
        """
        Исчерпывающий анализ производительности профиля (30+ метрик).
        Ожидается, что scores отсортированы от НОВЫХ к СТАРЫМ (DESC).
        """
        try:
            if not scores:
                return StatsService._empty_stats()

            n = len(scores)
            total = sum(scores)
            avg = total / n
            max_val = max(scores)
            min_val = min(scores)

            # Базовое распределение
            sorted_s = sorted(scores)
            median = statistics.median(scores)
            std_dev = statistics.stdev(scores) if n > 1 else 0.0
            variance = std_dev ** 2

            # Перцентили и квартили
            p90 = sorted_s[int(n * 0.9)] if n >= 10 else max_val
            p10 = sorted_s[int(n * 0.1)] if n >= 10 else min_val
            
            q1 = sorted_s[int(n * 0.25)] if n >= 4 else min_val
            q3 = sorted_s[int(n * 0.75)] if n >= 4 else max_val
            iqr = q3 - q1

            # Вариативность и Стабильность
            cv = (std_dev / avg * 100) if avg > 0 else 0.0
            stability = max(0.0, 100.0 - cv)
            reliability = 1.0 / (std_dev + 1.0)
            volatility_band = (p90 - p10) / median if median > 0 else 0.0

            # Выбросы
            lower_bound = q1 - 1.5 * iqr
            upper_bound = q3 + 1.5 * iqr
            outliers = sum(1 for s in scores if s < lower_bound or s > upper_bound)

            # Успешность
            success_count = sum(1 for s in scores if s >= avg)
            fail_count = n - success_count
            success_rate = (success_count / n) * 100
            sf_ratio = success_count / fail_count if fail_count > 0 else success_count

            # Временные рамки (scores идут от новых к старым)
            recent_5 = scores[:5]
            recent_5_avg = sum(recent_5) / len(recent_5) if recent_5 else 0
            
            initial_3 = scores[-3:] if n >= 3 else scores
            initial_3_avg = sum(initial_3) / len(initial_3) if initial_3 else 0
            
            abs_diff = scores[0] - scores[-1] # Последний добавленный минус самый первый

            # Мои новые метрики (Momentum, Streak, Peak, Floor, Fatigue)
            momentum = ((recent_5_avg - initial_3_avg) / initial_3_avg * 100) if initial_3_avg > 0 else 0.0
            
            top_20_pct_count = max(1, int(n * 0.2))
            peak_potential = sum(sorted_s[-top_20_pct_count:]) / top_20_pct_count
            floor_risk = sum(sorted_s[:top_20_pct_count]) / top_20_pct_count

            current_streak = 0
            max_streak = 0
            for s in reversed(scores): # Идем хронологически
                if s >= avg:
                    current_streak += 1
                    max_streak = max(max_streak, current_streak)
                else:
                    current_streak = 0

            # Тренды (Slope линейной регрессии)
            def calc_slope(y_vals):
                count = len(y_vals)
                if count < 2: return 0.0
                x = list(range(count))
                mean_x = sum(x) / count
                mean_y = sum(y_vals) / count
                cov = sum((x[i] - mean_x) * (y_vals[i] - mean_y) for i in range(count))
                var_x = sum((x[i] - mean_x)**2 for i in range(count))
                return cov / var_x if var_x > 0 else 0.0

            trend_slope = calc_slope(list(reversed(scores)))
            fatigue_index = calc_slope(list(reversed(scores[:10]))) # Трэнд только последних 10

            # Формы распределения (Асимметрия и Эксцесс - упрощенно)
            skewness = 0.0
            kurtosis = 0.0
            if n > 2 and std_dev > 0:
                skewness = (n / ((n - 1) * (n - 2))) * sum(((x - avg) / std_dev) ** 3 for x in scores)
            if n > 3 and std_dev > 0:
                kurtosis = ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * sum(((x - avg) / std_dev) ** 4 for x in scores) - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3))

            # Confidence Interval 95%
            ci_95 = 1.96 * (std_dev / math.sqrt(n)) if n > 0 else 0.0

            # Глобальные сравнения и Индексы
            has_global = global_avg is not None and global_std is not None and global_std > 0
            z_score = (avg - global_avg) / global_std if has_global else 0.0
            cpi = avg * (success_rate / 100.0) * math.log(n + 1) # Composite Performance Index (с логарифмом для баланса)
            risk_score = (cv / avg * 1000) if avg > 0 else 0.0 # Выше волатильность и ниже среднее = выше риск

            return {
                "count": n, "total": total, "avg": round(avg, 2), "median": round(median, 2),
                "max": max_val, "min": min_val, "std_dev": round(std_dev, 2), "variance": round(variance, 2),
                "p90": p90, "p10": p10, "iqr": iqr, "cv": round(cv, 2), "stability": round(stability, 2),
                "volatility_band": round(volatility_band, 3), "reliability": round(reliability, 4),
                "outliers": outliers, "success_rate": round(success_rate, 2), "sf_ratio": round(sf_ratio, 2),
                "recent_5_avg": round(recent_5_avg, 2), "initial_3_avg": round(initial_3_avg, 2),
                "abs_diff": abs_diff, "momentum": round(momentum, 2), "peak_potential": round(peak_potential, 2),
                "floor_risk": round(floor_risk, 2), "max_streak": max_streak, "trend_slope": round(trend_slope, 2),
                "fatigue_index": round(fatigue_index, 2), "skewness": round(skewness, 3), "kurtosis": round(kurtosis, 3),
                "ci_95": round(ci_95, 2), "z_score": round(z_score, 3), "cpi": round(cpi, 2), "risk_score": round(risk_score, 3),
                "team_carry_weight": 0.0
            }
        except Exception as e:
            logger.error(f"Error calculating stats: {str(e)}", exc_info=True)
            raise e

    @staticmethod
    def _empty_stats():
        return {
            "count": 0, "total": 0, "avg": 0, "median": 0, "max": 0, "min": 0, "std_dev": 0, "variance": 0,
            "p90": 0, "p10": 0, "iqr": 0, "cv": 0, "stability": 0, "volatility_band": 0, "reliability": 0,
            "outliers": 0, "success_rate": 0, "sf_ratio": 0, "recent_5_avg": 0, "initial_3_avg": 0,
            "abs_diff": 0, "momentum": 0, "peak_potential": 0, "floor_risk": 0, "max_streak": 0,
            "trend_slope": 0, "fatigue_index": 0, "skewness": 0, "kurtosis": 0, "ci_95": 0,
            "z_score": 0, "cpi": 0, "risk_score": 0, "team_carry_weight": 0
        }