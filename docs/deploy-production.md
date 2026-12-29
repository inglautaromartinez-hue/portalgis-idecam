# Publicación de PortalGIS

La unidad de publicación es `apps/web/dist`. Generala con los pasos de la raíz. Serví el contenido en la raíz de un dominio HTTPS con el tipo MIME correcto para JS, CSS, SVG y WOFF2. No publiques la carpeta del proyecto ni los archivos de entorno. No se requiere API para navegar, consultar WFS o exportar.

El servidor empaquetado con Docker escucha en el puerto 3000. Para usarlo de forma independiente ejecutá `docker compose up --build -d web`. La infraestructura anterior se puede iniciar por separado con el perfil `legacy`, previa configuración de su entorno y credenciales. En producción configurá los secretos, la base y los permisos del backend por separado. Ningún comando de compilación publica ni modifica servicios externos.

## Verificación

1. Confirmá que se ven las parcelas de Capital y que la ficha coincide con el objeto elegido.
2. Buscá una NC conocida de otro departamento. Probá un plano con más de una coincidencia y una NC sin coincidencia exacta.
3. Panorámica rápida y regreso al lugar inicial. Comprobá que las respuestas anteriores no reemplazan la vista. Con una fuente desconectada, verificá su aviso y la recuperación mediante actualización.
4. Abrí un servicio y una intervención CAM. Filtrá la tabla. Compará el conteo con el resumen y la descarga. Verificá la identificación, los ceros iniciales y la proyección en QGIS.
5. Generá un dibujo y una medición. Revisá el PDF en A3 y A4. Verificá el modo móvil, la navegación con teclado y la solicitud de localización solo al elegir Mi ubicación.
6. Antes de abrir el dominio al público revisá los permisos de reutilización de las bases externas y de los atributos accesibles desde los servicios. Una interfaz que oculta un campo no restringe el acceso al WFS.

## Reversión

Conservá el paquete anterior y su configuración. Publicá primero los recursos con nombre versionado y al final el HTML. Si falla un control, restaurá el paquete previo y su HTML. El visor no ejecuta migraciones ni transacciones WFS. La versión previa puede seguir dependiendo de su API y sus datos locales.
