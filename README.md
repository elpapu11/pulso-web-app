# PULSO — Setlist + metrónomo (v1)

Aplicación web mobile-first sin dependencias externas. Pensada para ensayos y presentaciones en vivo.

## Funciones

- 14 canciones del setlist inicial + 3 adicionales.
- Metrónomo con clic acentuado, reproducción continua y control de volumen.
- Compases 3/4, 4/4 y 6/8; cambios de BPM desde el reproductor (±1, ±5).
- Canciones con tempo libre (se muestran en la lista y no reproducen clic).
- Modo **Show** (solo reproducción y selección manual) y modo **Ensayo** (edición).
- Notas, edición de artista y título; mover canciones entre principales y adicionales.
- Reordenamiento con asa táctil y botones arriba/abajo.
- Varios setlists, nombre editable y copia del setlist actual para preparar nuevos ensayos.
- Guardado automático en el almacenamiento local del navegador.
- Exportación e importación de un setlist en JSON, sin sobrescribir las listas existentes.
- PWA instalable, orientación horizontal/vertical, funcionamiento sin conexión tras la primera visita.

## Instalación en un teléfono (recomendada)

1. **Publica estos archivos en un hosting HTTPS.** No hace falta compilar, instalar paquetes ni crear una base de datos. Puedes utilizar Cloudflare Pages con la opción para subir archivos, Netlify Drop o cualquier alojamiento estático HTTPS. Debe quedar `index.html` en la raíz del sitio.
2. Abre la URL HTTPS desde Safari (iPhone) o Chrome (Android).
3. En iPhone: **Compartir → Añadir a pantalla de inicio**. En Android: menú del navegador → **Instalar aplicación** o **Añadir a pantalla de inicio** (según el navegador).
4. Entra al menos una vez con internet para que la PWA guarde los archivos necesarios para trabajar offline. Luego prueba el modo avión antes de usarla en una tocada.
5. En **Ensayo**, pulsa **Exportar** para guardar un respaldo JSON en Archivos/Descargas; **Importar** permite recuperar ese repertorio en el mismo u otro teléfono.

## Probar en una computadora

Desde la carpeta que contiene `index.html`:

```bash
python3 -m http.server 8000
```

Abre `http://localhost:8000`. Para probar desde otro dispositivo conectado a la misma red, utiliza un hosting HTTPS: las PWA, los service workers y algunas API de pantalla requieren contexto seguro.

## Cómo usarla en vivo

- **Show:** pulsa Play para iniciar el clic del tema seleccionado. Se mantiene sonando hasta detenerlo o cambiar de canción. El primer pulso del compás suena más agudo. Usa Anterior/Siguiente o selecciona una canción en la lista; el cambio **detiene el metrónomo** para evitar que empiece a sonar inesperadamente.
- **BPM:** ajusta ±1 o ±5 en la pantalla de reproducción. Ese valor se guarda en la lista actual.
- **Tempo libre:** al editar una canción en Ensayo activa `Tempo libre / variable`. El tema sigue visible, pero se desactiva Play.
- **Orientación:** gira el teléfono para usar la vista de dos columnas (reproductor y setlist).
- **Archivos JSON:** la importación crea una nueva lista y no borra la actual.

## Consideraciones importantes

- El audio requiere pulsar Play debido a las políticas de reproducción de navegadores móviles.
- En el modo Show se intenta mantener la pantalla encendida mediante Screen Wake Lock cuando el navegador lo admite. No está garantizado en todos los modelos.
- Por seguridad, al ocultar o bloquear la página se detiene el metrónomo: **no hay garantía de audio continuo con la pantalla bloqueada**.
- La programación de los clics usa Web Audio API con anticipación para evitar las imprecisiones de los temporizadores JavaScript. La latencia final depende de audio del teléfono y los audífonos; para tocar en vivo conviene probar con in-ears cableados.
- El guardado utiliza `localStorage`, es decir, no sincroniza varios dispositivos ni sobrevive necesariamente a borrar datos del navegador. **Exporta un JSON de respaldo** antes de una presentación importante.
- Offline solo funciona al publicarse por HTTPS (o al probar en `localhost`) y después de instalarse/cargarse los archivos de la PWA por primera vez.
- El archivo JSON contiene únicamente datos del repertorio, no música ni archivos de audio.

## Archivos

```
index.html            Interfaz y cuadros de edición
styles.css            Estilos móvil, tablet, escritorio y horizontal
app.js                Setlists, metrónomo, persistencia e import/export
manifest.webmanifest  Configuración PWA
sw.js                 Caché offline
icons/                 Íconos de la aplicación
```

## Validación

Pruebas automatizadas con Chromium (contenido inyectado) para: carga de 17 canciones, iniciar/detener clic, cambio de BPM durante reproducción, selección manual, edición de notas y tempo libre, reordenamiento (arrastre y flechas), agregar canción, exportación/importación JSON, creación de múltiples listas y restauración de estado, visualización móvil y horizontal.

No se ha probado todavía en un iPhone o Android físico; tampoco se pudo hacer una navegación offline real con service worker en el entorno de pruebas. Se debe validar eso al publicar la aplicación en HTTPS antes de usarla en escenario.
