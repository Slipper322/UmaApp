import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the shipped Team Trials engine evaluates the collection and current lineup', async () => {
    const assets = new URL('../frontend/vendor/uma-tt/', import.meta.url);
    globalThis.fetch = async url => new Response(
        await readFile(new URL(String(url).split('/').pop(), assets)),
        { headers: { 'Content-Type': 'application/wasm' } }
    );
    globalThis.self = {};
    let report;
    globalThis.postMessage = data => {
        if (data.results || data.error) report = data;
    };
    await import('../frontend/js/simulation-worker.js');
    const aptitudes = {
        short: 7, mile: 7, middle: 7, long: 7, turf: 7, dirt: 7,
        nige: 7, senko: 5, sashi: 4, oikomi: 3
    };
    const veterans = Array.from({ length: 15 }, (_, index) => ({
        id: index + 1,
        cardId: (1001 + index) * 100 + 1,
        charaId: 1001 + index,
        name: 'Veteran ' + index,
        title: '',
        rankScore: 19000 + index * 500,
        talentLevel: 5,
        rarity: 3,
        speed: 1300 + index * 12,
        stamina: 1000,
        power: 1200,
        guts: 750,
        wit: 1050,
        aptitudes,
        skills: [],
    }));
    await self.onmessage({
        data: {
            veterans,
            baselineVeterans: veterans,
            baseline: { mile: [{ veteranId: 1, style: 'front', isAce: true }] },
            options: { objective: 'expected', matches: 5, supportBonusPct: 0, oppMargin: 5000, mood: 4, screenSeeds: 2 },
        }
    });
    assert.ok(report?.results, report?.error);
    assert.equal(report.ranked.length, 75);
    const lineup = Object.values(report.results[0].tracks).flatMap(track => track.runners);
    assert.equal(lineup.length, 15);
    assert.equal(new Set(lineup.map(runner => runner.charaId)).size, 15);
    assert.equal(report.current.tracks.mile.runners[0].id, 1);
    assert.ok(report.results[0].meanScore > 0);
});
