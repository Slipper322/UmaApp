from fastapi import APIRouter, Depends, HTTPException, Query
from typing import List
from sqlalchemy.orm import Session
from backend.database.connection import get_db
from backend.database.models import Profile, RunResult
from backend.database.crud import profile as crud_profile
from backend.database.crud import run as crud_run
from backend.services.stats_service import StatsService
from backend.core.logger import get_logger
import statistics

logger = get_logger(__name__)
router = APIRouter(prefix="/api/stats", tags=["Stats"])

def get_global_metrics(db: Session):
    all_runs = db.query(RunResult).all()
    scores =[r.score for r in all_runs]
    if not scores: return 0.0, 0.0, 0
    return sum(scores)/len(scores), statistics.stdev(scores) if len(scores)>1 else 0.0, sum(scores)

@router.get("/dashboard")
async def get_dashboard_stats(db: Session = Depends(get_db)):
    try:
        active_profs = crud_profile.get_active_profiles(db)
        roster_data = {"Sprint": [], "Mile": [], "Medium": [], "Long":[], "Dirt":[]}
        all_active_scores =[]
        
        g_avg, g_std, g_sum = get_global_metrics(db)

        # 1. Собираем данные
        for p in active_profs:
            runs = crud_run.get_runs_by_profile(db, p.id)
            scores =[r.score for r in runs]
            all_active_scores.extend(scores)
            
            dist_key = p.active_slot.split('_')[0].capitalize()
            if dist_key not in roster_data:
                logger.warning(f"Unknown active_slot '{p.active_slot}' for profile ID {p.id}")
                continue

            p_stats = StatsService.calculate_profile_stats(scores, g_avg, g_std)
            # Считаем вес в команде (Team Carry Weight)
            p_stats["team_carry_weight"] = round((p_stats["total"] / g_sum * 100), 2) if g_sum > 0 else 0.0

            roster_data[dist_key].append({
                "id": p.id,
                "uma_name": p.uma.name,
                "uma_image": p.uma.image_url,
                "description": p.description,
                "stats": p_stats,
                "history":[{"score": r.score, "date": r.run_date.strftime("%Y-%m-%d %H:%M")} for r in runs]
            })

        global_stats = StatsService.calculate_profile_stats(all_active_scores, g_avg, g_std)

        # 2. Агрегация по дистанциям и поиск лидеров
        dist_summaries = {}
        for dist, profs in roster_data.items():
            dist_scores =[]
            best_prof_id = None
            best_cpi = -1

            for prof in profs:
                dist_scores.extend([h["score"] for h in prof["history"]])
                # Лидер группы определяется по CPI (Composite Performance Index)
                if prof["stats"]["cpi"] > best_cpi:
                    best_cpi = prof["stats"]["cpi"]
                    best_prof_id = prof["id"]

            dist_summaries[dist] = {
                "stats": StatsService.calculate_profile_stats(dist_scores, g_avg, g_std),
                "leader_id": best_prof_id
            }

        return {
            "status": "success",
            "global": global_stats,
            "dist_summaries": dist_summaries,
            "roster": roster_data
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/compare")
async def get_compare_stats(profile_ids: List[int] = Query(...), db: Session = Depends(get_db)):
    try:
        g_avg, g_std, _ = get_global_metrics(db)
        results =[]
        for pid in profile_ids:
            prof = crud_profile.get_profile_by_id(db, pid)
            if prof:
                runs_db = crud_run.get_runs_by_profile(db, prof.id)
                scores =[r.score for r in runs_db]
                stats = StatsService.calculate_profile_stats(scores, g_avg, g_std)
                results.append({
                    "id": prof.id,
                    "uma_name": prof.uma.name,
                    "uma_image": prof.uma.image_url,
                    "description": prof.description,
                    "stats": stats,
                    "history": scores 
                })
        return {"status": "success", "data": results}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/top-lists")
async def get_top_lists(db: Session = Depends(get_db)):
    try:
        all_profiles = db.query(Profile).all()
        g_avg, g_std, g_sum = get_global_metrics(db) # Извлекаем g_sum
        
        profiles_data =[]

        for prof in all_profiles:
            runs = crud_run.get_runs_by_profile(db, prof.id)
            if not runs: continue
            
            scores =[r.score for r in runs]
            p_stats = StatsService.calculate_profile_stats(scores, g_avg, g_std)
            
            # ИСПРАВЛЕНИЕ: Вычисляем вес в команде для Топ-листа
            p_stats["team_carry_weight"] = round((p_stats["total"] / g_sum * 100), 2) if g_sum > 0 else 0.0
            
            profiles_data.append({
                "id": prof.id,
                "uma_name": prof.uma.name,
                "description": prof.description,
                "active_dist": prof.active_slot.split('_')[0].capitalize() if prof.active_slot else "Inactive",
                "stats": p_stats
            })
            
        def get_top(key, reverse=True, limit=10, active_only=False):
            lst = [p for p in profiles_data if p["active_dist"] != "Inactive"] if active_only else profiles_data
            return sorted(lst, key=lambda x: x["stats"][key], reverse=reverse)[:limit]

        return {
            "status": "success",
            # Базовые Топы
            "top_avg": get_top("avg"),
            "top_max": get_top("max"),
            "top_volume": get_top("count"),
            
            # Продвинутая аналитика (Топ 10)
            "top_cpi": get_top("cpi"), # Лучшие по комплексному индексу
            "top_momentum": get_top("momentum"), # Самый сильный прогресс с начала
            "top_streak": get_top("max_streak"), # Самые длинные серии выше среднего
            "top_peak": get_top("peak_potential"), # Лучшие показатели в топ-20% забегов
            "top_carry": get_top("team_carry_weight", active_only=True), # Кто тащит ростер
            
            # Статистическая надежность
            "top_stable": get_top("cv", reverse=False), # Меньше CV = стабильнее
            "top_reliable": get_top("reliability"),
            "top_zscore": get_top("z_score"),
            
            # Анти-топы (Риски)
            "worst_avg": get_top("avg", reverse=False),
            "top_risk": get_top("risk_score"), # Рискованные активы
            "top_fatigue": get_top("fatigue_index", reverse=False) # Самый жесткий даунтренд в последних 10 забегах
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))