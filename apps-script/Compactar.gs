/**
 * Compactación de horarios por búsqueda local (recocido simulado).
 * Prioridad 1: cero huecos de grupos (horas libres entre clases; los recesos no cuentan).
 * Prioridad 2: menos huecos de docentes (incluye horas de apoyo).
 * Mueve o intercambia bloques completos (1 o 2 horas seguidas de una materia en un día),
 * así que siempre se respeta "máximo 2 por día y consecutivas". Nunca toca clases
 * conservadas ni con candado. Revisa disponibilidades y cruces en cada movimiento y
 * valida el horario completo al final; si algo fallara, devuelve el horario original.
 */
function compactSchedule_(db, initial, fixedIds, options) {
  options = options || {};
  const started = Date.now();
  const deadline = Math.min(options.deadline == null ? Infinity : options.deadline, started + (options.maxMs || 9000));
  const random = options.random || Math.random;
  const ss = db.time_slots.slice().sort((a, b) => a.display_order - b.display_order), W = ss.length, CELLS = 5 * W;
  const pos = new Map(ss.map((s, i) => [s.id, i]));
  const subjects = new Map(db.subjects.map(s => [s.id, s]));
  const teachers = new Map(db.teachers.map(t => [t.id, t])), groups = new Map(db.groups.map(g => [g.id, g]));
  const rows = initial.map(r => Object.assign({}, r));
  const tOcc = new Map(), gOcc = new Map(), subjDay = new Map();
  const occ = (m, id) => { if (!m.has(id)) m.set(id, new Int16Array(CELLS)); return m.get(id); };
  const cellOf = r => Number(r.day_of_week) * W + pos.get(r.time_slot_id);
  const sdKey = (sid, d) => sid + '|' + d;
  rows.forEach(r => {
    const s = subjects.get(r.subject_id), c = cellOf(r);
    occ(tOcc, s.teacher_id)[c]++; occ(gOcc, s.group_id)[c]++;
    const k = sdKey(s.id, Number(r.day_of_week)); subjDay.set(k, (subjDay.get(k) || 0) + 1);
  });
  db.teacher_support_hours.forEach(r => { occ(tOcc, r.teacher_id)[Number(r.day_of_week) * W + pos.get(r.time_slot_id)]++; });

  const allowedCache = new Map();
  function allowed(s) {
    if (!allowedCache.has(s.id)) {
      const a = new Uint8Array(CELLS), t = teachers.get(s.teacher_id), g = groups.get(s.group_id);
      for (let d = 0; d < 5; d++) ss.forEach((slot, p) => { if (subjectAvailable_(s, d, slot) && available_(t, d, slot) && available_(g, d, slot)) a[d * W + p] = 1; });
      allowedCache.set(s.id, a);
    }
    return allowedCache.get(s.id);
  }
  function dayGaps(arr, d) {
    let first = -1, last = -1, n = 0;
    for (let p = 0; p < W; p++) if (arr[d * W + p] > 0) { if (first < 0) first = p; last = p; n++; }
    return first < 0 ? 0 : last - first + 1 - n;
  }
  function totals() {
    let g = 0, t = 0;
    gOcc.forEach(a => { for (let d = 0; d < 5; d++) g += dayGaps(a, d); });
    tOcc.forEach(a => { for (let d = 0; d < 5; d++) t += dayGaps(a, d); });
    return {teachers: t, groups: g, total: g + t};
  }
  const WEIGHT_GROUP = 10;
  const score = x => WEIGHT_GROUP * x.groups + x.teachers;
  const better = (a, b) => a.groups < b.groups || (a.groups === b.groups && a.teachers < b.teachers);

  // Bloques movibles: filas de una misma materia en un mismo día, sin conservadas ni candados.
  const byKey = new Map();
  rows.forEach((r, i) => { const k = sdKey(r.subject_id, r.day_of_week); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(i); });
  const blocks = [];
  byKey.forEach(b => {
    if (b.some(i => (fixedIds && fixedIds.has(rows[i].id)) || rows[i].locked === true)) return;
    b.sort((x, y) => pos.get(rows[x].time_slot_id) - pos.get(rows[y].time_slot_id));
    blocks.push(b);
  });
  const byGroupLen = new Map();
  blocks.forEach(b => { const k = subjects.get(rows[b[0]].subject_id).group_id + '|' + b.length; if (!byGroupLen.has(k)) byGroupLen.set(k, []); byGroupLen.get(k).push(b); });

  function where(b) { const r = rows[b[0]]; return {day: Number(r.day_of_week), start: pos.get(r.time_slot_id)}; }
  function lift(b) {
    const s = subjects.get(rows[b[0]].subject_id);
    b.forEach(i => { const c = cellOf(rows[i]); tOcc.get(s.teacher_id)[c]--; gOcc.get(s.group_id)[c]--; });
    const k = sdKey(s.id, Number(rows[b[0]].day_of_week)); subjDay.set(k, subjDay.get(k) - b.length);
  }
  function drop(b, day, start) {
    const s = subjects.get(rows[b[0]].subject_id);
    b.forEach((i, o) => { rows[i].day_of_week = day; rows[i].time_slot_id = ss[start + o].id; const c = day * W + start + o; tOcc.get(s.teacher_id)[c]++; gOcc.get(s.group_id)[c]++; });
    const k = sdKey(s.id, day); subjDay.set(k, (subjDay.get(k) || 0) + b.length);
  }
  function fits(b, day, start) {
    if (start < 0 || start + b.length > W) return false;
    const s = subjects.get(rows[b[0]].subject_id), a = allowed(s), t = tOcc.get(s.teacher_id), g = gOcc.get(s.group_id);
    if ((subjDay.get(sdKey(s.id, day)) || 0) > 0) return false; // máximo un bloque por materia y día
    for (let o = 0; o < b.length; o++) { const c = day * W + start + o; if (!a[c] || t[c] > 0 || g[c] > 0) return false; }
    return true;
  }
  function affected(list) {
    let sum = 0;
    list.forEach(([m, id, d]) => { sum += (m === 'g' ? WEIGHT_GROUP : 1) * dayGaps((m === 'g' ? gOcc : tOcc).get(id), d); });
    return sum;
  }
  function keysFor(b, days) {
    const s = subjects.get(rows[b[0]].subject_id), out = [];
    days.forEach(d => { out.push(['g', s.group_id, d], ['t', s.teacher_id, d]); });
    return out;
  }

  const before = totals();
  let cur = before, best = before, bestState = rows.map(r => [r.day_of_week, r.time_slot_id]);
  let iterations = 0, accepted = 0, lastImprove = Date.now();
  const T0 = 4, T1 = 0.05;
  while (blocks.length && Date.now() < deadline) {
    iterations++;
    if (iterations % 256 === 0 && best.groups === 0 && Date.now() - lastImprove > 2500) break;
    const frac = Math.min(1, (Date.now() - started) / Math.max(1, deadline - started));
    const T = T0 * Math.pow(T1 / T0, frac);
    const A = blocks[Math.floor(random() * blocks.length)], a0 = where(A);
    if (random() < 0.5) {
      // Reubicar el bloque A
      const day = Math.floor(random() * 5), start = Math.floor(random() * (W - A.length + 1));
      if (day === a0.day && start === a0.start) continue;
      const keys = keysFor(A, day === a0.day ? [day] : [a0.day, day]);
      const old = affected(keys);
      lift(A);
      if (!fits(A, day, start)) { drop(A, a0.day, a0.start); continue; }
      drop(A, day, start);
      const delta = affected(keys) - old;
      if (delta <= 0 || random() < Math.exp(-delta / T)) { accepted++; cur = null; }
      else { lift(A); drop(A, a0.day, a0.start); continue; }
    } else {
      // Intercambiar A con otro bloque B del mismo grupo y la misma duración
      const pool = byGroupLen.get(subjects.get(rows[A[0]].subject_id).group_id + '|' + A.length);
      if (!pool || pool.length < 2) continue;
      const B = pool[Math.floor(random() * pool.length)];
      if (B === A) continue;
      const b0 = where(B);
      if (a0.day === b0.day && a0.start === b0.start) continue;
      const days = a0.day === b0.day ? [a0.day] : [a0.day, b0.day];
      const keys = keysFor(A, days).concat(keysFor(B, days));
      const old = affected(keys);
      lift(A); lift(B);
      if (!fits(A, b0.day, b0.start)) { drop(A, a0.day, a0.start); drop(B, b0.day, b0.start); continue; }
      drop(A, b0.day, b0.start);
      if (!fits(B, a0.day, a0.start)) { lift(A); drop(A, a0.day, a0.start); drop(B, b0.day, b0.start); continue; }
      drop(B, a0.day, a0.start);
      const delta = affected(keys) - old;
      if (delta <= 0 || random() < Math.exp(-delta / T)) { accepted++; cur = null; }
      else { lift(A); lift(B); drop(A, a0.day, a0.start); drop(B, b0.day, b0.start); continue; }
    }
    if (cur === null) {
      cur = totals();
      if (better(cur, best)) { best = cur; bestState = rows.map(r => [r.day_of_week, r.time_slot_id]); lastImprove = Date.now(); }
    }
  }
  const result = initial.map((r, i) => Object.assign({}, r, {day_of_week: bestState[i][0], time_slot_id: bestState[i][1]}));
  try {
    preserveLocks_(initial, result);
    validate_(Object.assign({}, db, {schedules: result}));
  } catch (e) {
    return {schedules: initial, quality: {before: before, after: before, moves: 0, checks: iterations, limited: false, method: 'Sin cambios: la compactación no pasó la validación final.'}};
  }
  return {
    schedules: result,
    quality: {before: before, after: best, moves: accepted, checks: iterations, limited: Date.now() >= deadline && best.groups > 0,
      method: 'Búsqueda local: primero cero huecos de grupos, después menos huecos de docentes. No garantiza el mínimo global.'}
  };
}
