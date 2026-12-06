/**
 * Puerta HTTP para la interfaz publicada en GitHub Pages.
 * Reutiliza api(action, p) de Código.gs: mismas validaciones, permisos, candados y auditoría.
 *
 * La página envía POST con Content-Type text/plain y cuerpo {"action": "...", "p": {...}}.
 * Responde JSON {ok:true, data} o {ok:false, error}.
 *
 * Además atiende el restablecimiento de contraseña por correo:
 *   resetRequest {username}            → envía un enlace al correo registrado de la cuenta.
 *   resetConfirm {resetToken,salt,proof} → guarda la contraseña nueva y cierra las sesiones.
 */
const APP_URL_ = 'https://keileaf.github.io/generador-horarios/';
const RESET_TTL_S_ = 1800;       // El enlace vence en 30 minutos.
const RESET_COOLDOWN_S_ = 300;   // Máximo un correo cada 5 minutos por cuenta.
const API_HTTP_BLOCKED_ = ['setup', 'recover']; // Solo desde el menú privado de la hoja.

function doPost(e) {
  let out;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 6000000) throw Error('Solicitud vacía o demasiado grande.');
    const body = JSON.parse(raw);
    const action = String(body && body.action || '');
    const p = body.p && typeof body.p === 'object' ? body.p : {};
    if (API_HTTP_BLOCKED_.indexOf(action) >= 0) out = {ok: false, error: 'Operación no disponible desde la web.'};
    else if (action === 'resetRequest') out = resetRequest_(p);
    else if (action === 'resetConfirm') out = resetConfirm_(p);
    else if (action === 'recolorSubjects') out = recolorSubjects_(p);
    else if (action === 'saveSubjects') out = saveSubjects_(p);
    else out = api(action, p);
  } catch (err) {
    out = {ok: false, error: 'Solicitud inválida.'};
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function email_(v) {
  v = String(v || '').trim().toLowerCase();
  require_(v === '' || (v.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(v)), 'Correo inválido.');
  return v;
}

/** Responde siempre lo mismo, exista o no la cuenta, para no revelar usuarios. */
function resetRequest_(p) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const name = username_(p.username);
    rate_(name, false);
    const db = read_(), u = db.users.find(x => x.username === name);
    const cache = CacheService.getScriptCache();
    if (u && u.active === true && u.email) {
      const cooldown = 'reset-sent:' + hmac_(u.id);
      if (!cache.get(cooldown)) {
        const token = uuid_() + uuid_();
        cache.put('reset:' + hmac_(token), JSON.stringify({uid: u.id, version: Number(u.version)}), RESET_TTL_S_);
        cache.put(cooldown, '1', RESET_COOLDOWN_S_);
        const link = APP_URL_ + '#reset=' + token;
        const nombre = String(u.name).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
        MailApp.sendEmail({
          to: u.email,
          subject: 'Restablecer tu contraseña · Gestión de Horarios',
          name: 'Gestión de Horarios · Colegio La Paz',
          body: 'Hola ' + u.name + ',\n\nRecibimos una solicitud para restablecer la contraseña de tu cuenta "' + u.username +
            '".\n\nAbre este enlace para crear una nueva (vence en 30 minutos):\n' + link +
            '\n\nSi no fuiste tú, ignora este correo: tu contraseña actual sigue funcionando.',
          htmlBody: '<div style="font:15px/1.5 Arial,sans-serif;color:#1f2a3c;max-width:520px">' +
            '<img src="' + APP_URL_ + 'assets/img/logo.png" alt="Colegio La Paz" height="56" style="display:block;height:56px;margin:0 0 12px">' +
            '<div style="border-top:3px solid #c8102e;padding-top:14px">' +
            '<h2 style="font-family:Georgia,serif;font-weight:400;color:#1b3260;margin:0 0 12px">Restablecer contraseña</h2>' +
            '<p>Hola ' + nombre + ',</p><p>Recibimos una solicitud para restablecer la contraseña de tu cuenta <b>' + u.username + '</b>.</p>' +
            '<p><a href="' + link + '" style="display:inline-block;background:#1b3260;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold">Crear contraseña nueva</a></p>' +
            '<p style="color:#536978;font-size:13px">El enlace vence en 30 minutos y solo funciona una vez. Si no fuiste tú, ignora este correo: tu contraseña actual sigue funcionando.</p></div></div>'
        });
      }
    }
    return {ok: true, data: true};
  } catch (e) {
    return {ok: false, error: e.message || 'No se pudo enviar el correo.'};
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function resetConfirm_(p) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    require_(typeof p.resetToken === 'string' && p.resetToken.length >= 20 && p.resetToken.length < 200, 'Enlace inválido.');
    const cache = CacheService.getScriptCache(), key = 'reset:' + hmac_(p.resetToken), raw = cache.get(key);
    require_(raw, 'El enlace venció o ya se usó. Solicita uno nuevo.');
    const s = JSON.parse(raw), db = read_(), u = byId_(db.users, s.uid);
    require_(u.active === true && Number(u.version) === s.version, 'El enlace ya no es válido. Solicita uno nuevo.');
    u.salt = salt_(p.salt);
    u.verifier = hmac_('password:' + proof_(p.proof));
    u.version = Number(u.version) + 1; // Cierra las sesiones abiertas.
    audit_(db, u, 'resetPassword', 'Contraseña restablecida por correo');
    commit_(db);
    cache.remove(key);
    return {ok: true, data: true};
  } catch (e) {
    return {ok: false, error: e.message || 'No se pudo restablecer la contraseña.'};
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/** Paleta de tonos claros para materias (el naranja #ffe0b2 queda para las horas de apoyo). */
const SUBJECT_PALETTE_ = ['#bbdefb', '#c8e6c9', '#f8bbd0', '#fff59d', '#d1c4e9', '#b2ebf2', '#ffccbc', '#dcedc8', '#e1bee7', '#b2dfdb', '#f0f4c3', '#cfd8dc', '#ffcdd2'];

/** Asigna colores distintos y al azar a las materias de cada grupo del periodo, en una sola operación. */
function recolorSubjects_(p) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const db = read_(), u = auth_(db, p.token);
    permit_(u, 'catalogs');
    require_(Number(p.revision) === revision_(db), 'Otra persona modificó los datos. Actualiza y vuelve a intentarlo.');
    const period = String(p.semester_id);
    byId_(db.semesters, period);
    let n = 0;
    db.groups.filter(g => g.semester_id === period).forEach(g => {
      const palette = SUBJECT_PALETTE_.slice();
      for (let i = palette.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = palette[i]; palette[i] = palette[j]; palette[j] = t; }
      db.subjects.filter(s => s.group_id === g.id)
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'))
        .forEach((s, i) => { s.color = palette[i % palette.length]; n++; });
    });
    validate_(db);
    audit_(db, u, 'recolor', 'Colores distintos por grupo: ' + n + ' materias');
    commit_(db);
    return {ok: true, data: n};
  } catch (e) {
    return {ok: false, error: e.message || 'No se pudieron cambiar los colores.'};
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/** Crea la misma materia en varios grupos en una sola operación: se guardan todas o ninguna. */
function saveSubjects_(p) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const db = read_(), u = auth_(db, p.token);
    permit_(u, 'catalogs');
    require_(Number(p.revision) === revision_(db), 'Otra persona modificó los datos. Actualiza y vuelve a intentarlo.');
    require_(Array.isArray(p.records) && p.records.length > 0 && p.records.length <= 60, 'Lista de materias inválida.');
    p.records.forEach(r => {
      require_(r && typeof r === 'object' && !r.id, 'Solo se pueden crear materias nuevas.');
      saveCatalog_(db, 'subjects', r);
    });
    validate_(db);
    audit_(db, u, 'saveSubjects', 'Materia ' + String(p.records[0].name).slice(0, 60) + ' en ' + p.records.length + ' grupos');
    commit_(db);
    return {ok: true, data: p.records.length};
  } catch (e) {
    return {ok: false, error: e.message || 'No se pudieron guardar las materias.'};
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
