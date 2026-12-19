import { play, PERSONAS } from './personas';
import { charterRequirements, alive, avgMood, foodTotal, World } from '../src/sim/world';
const seed = Number(process.argv[2]), id = process.argv[3] ?? 'expert-foreman';
let last = -1;
play(PERSONAS.find(p => p.id === id)!, seed, 45, (w: World) => {
  const d = Math.floor(w.hour / 24); if (d === last || Math.round(w.hour) % 24 !== 18) return; last = d;
  const bs = [...new Set(w.buildings.filter(b => b.built).map(b => b.def))];
  console.log(`d${d} ${w.charter} pat ${Math.round(w.patience ?? 0)} pop ${alive(w).length} mood ${Math.round(avgMood(w))} food ${Math.round(foodTotal(w))} wood ${Math.round(w.res.wood)} fine ${Math.round((w.res.planks??0)+(w.res.bricks??0))} | ${charterRequirements(w).map(r => `${r.label} ${Math.floor(r.value)}/${r.target}`).join(', ')} | owned ${w.owned.join(',')} | built ${bs.join(',')} | sites ${w.buildings.filter(b=>!b.built).map(b=>b.def).join(',')}`);
});
