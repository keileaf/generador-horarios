/**
 * Puerta HTTP para la interfaz publicada en GitHub Pages.
 * Agrega este archivo al proyecto de Apps Script de la hoja "Generador de horarios V02".
 * Reutiliza api(action, p) de Código.gs: mismas validaciones, permisos, candados y auditoría.
 *
 * La página envía POST con Content-Type text/plain y cuerpo {"action": "...", "p": {...}}.
 * Responde JSON {ok:true, data} o {ok:false, error}.
 */
const API_HTTP_BLOCKED_ = ['setup', 'recover']; // Solo desde el menú privado de la hoja.

function doPost(e) {
  let out;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 6000000) throw Error('Solicitud vacía o demasiado grande.');
    const body = JSON.parse(raw);
    const action = String(body && body.action || '');
    if (API_HTTP_BLOCKED_.indexOf(action) >= 0) out = {ok: false, error: 'Operación no disponible desde la web.'};
    else out = api(action, body.p && typeof body.p === 'object' ? body.p : {});
  } catch (err) {
    out = {ok: false, error: 'Solicitud inválida.'};
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
