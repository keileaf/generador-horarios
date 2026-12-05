# Gestión de Horarios · 1.5

Interfaz del generador de horarios publicada en **GitHub Pages**. Los datos se siguen guardando en la hoja de Google **"Generador de horarios V02"**, a través de Apps Script.

```
Navegador ──► GitHub Pages (index.html)
                 │  fetch POST (JSON)
                 ▼
          Apps Script /exec  ──►  doPost (Api.gs) ──► api() (Código.gs) ──► Google Sheets
```

Al servir la página desde GitHub ya no aparece el aviso "Esta aplicación fue creada por un usuario de Google Apps Script".

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html` | La aplicación completa (misma interfaz que `Index.html` de Apps Script). Solo cambió la función `rpc`, que ahora usa `fetch`. |
| `config.js` | La URL `/exec` de Apps Script. |
| `apps-script/Api.gs` | Archivo que se agregó al proyecto de Apps Script de la hoja. Define `doPost`. |
| `apps-script/appsscript.json` | Copia del manifiesto actual, como referencia. |

`Código.gs`, `Scheduler.gs` e `Instalacion.html` siguen en el proyecto de Apps Script y no cambian.

## Puesta en marcha

1. **Agregar la API a Apps Script.** En la hoja: *Extensiones → Apps Script* → **+** → *Secuencia de comandos* → nómbralo `Api` → pega el contenido de `apps-script/Api.gs` → Guardar. *(Hecho: versión 11.)*
2. **Publicar una versión nueva** (la URL no cambia): *Implementar → Administrar implementaciones → ✏️ Editar → Versión: Nueva versión → Implementar*. Debe quedar *Ejecutar como: Yo* y *Quién tiene acceso: Cualquier persona*. *(Hecho: versión 11.)*
3. **Configurar la URL.** `config.js` ya trae la URL de la implementación activa. Si algún día creas una implementación nueva (en vez de editar la existente), cambia ahí la URL.
4. **Activar GitHub Pages.** En el repositorio: *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save*. Queda en `https://keileaf.github.io/generador-horarios/`.

## Formato

Usa el logo y los colores institucionales del Colegio La Paz, los mismos del sistema de Exámenes en línea (`assets/img/logo.png`, azul marino `#1b3260`, rojo `#c8102e`). El horario impreso o en PDF lleva el logo en el encabezado.

## Restablecer contraseña por correo

- Cada usuario tiene un campo **Correo** (Usuarios → Administrar). Se guarda en la columna `email` de la pestaña `users`.
- En la pantalla de inicio, *¿Olvidaste tu contraseña?* pide el usuario y envía un enlace al correo registrado. El enlace vence en 30 minutos, sirve una sola vez y cierra las sesiones abiertas de esa cuenta.
- La respuesta es la misma exista o no la cuenta, para no revelar usuarios. Máximo un correo cada 5 minutos por cuenta.
- Los correos salen de la cuenta de Google que publica el script (cuota de Gmail: unos 100 correos al día).
- Para activarlo por primera vez: en la hoja, menú **Horarios → Actualizar estructura a 1.5** (agrega la columna `email`) y aceptar el permiso de *enviar correo en tu nombre*.

## Notas

- La URL `/exec` no es secreta. La seguridad la dan el inicio de sesión del sistema (PBKDF2 + HMAC en el servidor), los permisos y el límite de intentos, igual que antes.
- `setup` y `recover` (crear o recuperar el superusuario) **no** se aceptan por la web. Siguen disponibles solo desde el menú **Horarios** dentro de la hoja.
- Las sesiones ahora se guardan en el `localStorage` de `github.io`, así que habrá que iniciar sesión una vez más.
- La URL vieja de Apps Script (`doGet`) sigue funcionando mientras migras.
- Cada cambio en `Código.gs` o `Scheduler.gs` requiere publicar una **versión nueva** en *Administrar implementaciones*. Cada cambio en `index.html` se publica solo con hacer *push* a `main`.
