import init, {
    init_sim_data, plan_round1, plan_round2, sim_candidate_batch,
    pick_finalists, score_team, verify_finalist
} from '../vendor/uma-tt/uma_tt_sim_wasm.js';

const tracks = ['sprint', 'mile', 'medium', 'long', 'dirt'];
const distances = ['short', 'mile', 'middle', 'long', 'mile'];
const styles = ['front', 'pace', 'late', 'end'];
const styleAptitudes = ['nige', 'senko', 'sashi', 'oikomi'];
const key = job => [job.track, job.veteranId, job.style].join('/');
const covered = result => Object.values(result.tracks).reduce((sum, track) => sum + track.runners.length, 0);

function runBatches(veterans, jobs, rating, mood, seeds, seedBase, stage) {
    const scores = [];
    const input = JSON.stringify(veterans);
    for (let offset = 0; offset < jobs.length; offset += 12) {
        const batch = jobs.slice(offset, offset + 12);
        const result = JSON.parse(sim_candidate_batch(input, JSON.stringify(batch), rating, mood, seeds, seedBase));
        scores.push(...result);
        postMessage({ stage, done: scores.length, total: jobs.length });
    }
    return scores;
}

function bestByBuild(scores) {
    const best = new Map();
    for (const score of scores) {
        const id = score.track + '/' + score.veteranId;
        if (!best.has(id) || score.avgPts > best.get(id).avgPts) best.set(id, score);
    }
    return [...best.values()].sort((a, b) => b.avgPts - a.avgPts);
}

function fallbackSlots(scores, veterans) {
    const candidates = new Map(veterans.map(veteran => [veteran.id, veteran.charaId]));
    const used = new Set();
    const slots = Object.fromEntries(tracks.map(track => [track, []]));
    for (const score of scores) {
        const squad = slots[score.track];
        const character = candidates.get(score.veteranId);
        if (squad.length === 3 || used.has(character)) continue;
        squad.push({ veteranId: score.veteranId, style: styles[score.style - 1], isAce: squad.length === 0 });
        used.add(character);
    }
    return slots;
}

self.onmessage = async ({ data: { veterans, baseline, baselineVeterans, options } }) => {
    try {
        postMessage({ stage: 'Загрузка движка…' });
        const response = await fetch('/vendor/uma-tt/tt_sim_data.bin.gz');
        if (!response.ok) throw new Error('Файл данных симулятора недоступен.');
        await init();
        init_sim_data(new Uint8Array(await response.arrayBuffer()));

        const request = { ...options, veterans };
        const plan = JSON.parse(plan_round1(JSON.stringify(request)));
        const jobs = new Map(plan.jobs.map(job => [key(job), job]));
        for (const veteran of veterans) {
            const aptitudes = veteran.aptitudes;
            const bestStyle = styleAptitudes.reduce((best, apt, index) =>
                aptitudes[apt] > aptitudes[styleAptitudes[best]] ? index : best, 0);
            tracks.forEach((track, trackIndex) => {
                const suitable = aptitudes[track === 'dirt' ? 'dirt' : 'turf'] >= 7
                    && aptitudes[distances[trackIndex]] >= 7;
                styleAptitudes.forEach((apt, styleIndex) => {
                    if (styleIndex !== bestStyle && !(suitable && aptitudes[apt] >= 7)) return;
                    const job = { track, veteranId: veteran.id, style: styleIndex + 1 };
                    jobs.set(key(job), job);
                });
            });
        }

        const first = runBatches(veterans, [...jobs.values()], plan.estUmaRating, options.mood,
            options.screenSeeds, 9001, 'Прогоны всех билдов');
        const ranked = bestByBuild(first);
        const shortlist = JSON.parse(plan_round2(JSON.stringify(veterans), JSON.stringify(first),
            JSON.stringify(plan.lockedKeys)));
        const second = runBatches(veterans, shortlist, plan.estUmaRating, options.mood,
            options.screenSeeds * 2, 30011, 'Повторные прогоны кандидатов');
        postMessage({ stage: 'Подбор и проверка составов 5×3…' });
        const finalists = JSON.parse(pick_finalists(JSON.stringify(request), JSON.stringify(second)));
        const candidates = finalists.map(finalist => finalist.slots);
        if (!candidates.some(slots => Object.values(slots).reduce((sum, squad) => sum + squad.length, 0) === 15)) {
            candidates.push(fallbackSlots(ranked, veterans));
        }
        const scoreRequest = { ...request, matches: options.matches };
        const results = candidates.map(slots => JSON.parse(verify_finalist(JSON.stringify({ ...scoreRequest, slots }))));
        const weakestTrack = result => Math.min(...Object.values(result.tracks).map(track => track.winPct));
        results.sort((a, b) => covered(b) - covered(a)
            || (options.objective === 'stable' ? weakestTrack(b) - weakestTrack(a) : 0)
            || b.meanScore - a.meanScore);
        const current = Object.values(baseline).some(squad => squad.length)
            ? JSON.parse(score_team(JSON.stringify({ ...scoreRequest, veterans: baselineVeterans,
                slots: baseline }))) : null;
        postMessage({ results, current, ranked });
    } catch (error) {
        postMessage({ error: String(error.message || error) });
    }
};
