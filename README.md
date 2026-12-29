# PortalGIS · IDECAM

Visor catastral de Mendoza del Colegio de Agrimensura de Mendoza. La web usa React, TypeScript y OpenLayers. Puede servirse como contenido estático y consulta los WFS de IDECAM e IGN desde el navegador. No requiere una descarga provincial, una base PostGIS ni una sesión administrativa.

## Mapas temáticos

En **Mapas → Redes eléctricas** se superponen el parcelario, EDEMSA, EDESTE, cooperativas y alta tensión. Se puede partir de una parcela seleccionada. **Volver a mi mapa** restaura las capas y los filtros anteriores. El visor independiente sigue funcionando.

- [Abrir el mapa](https://portalgis-idecam.vercel.app/#tema=redes) · [Ejemplo en Godoy Cruz](https://portalgis-idecam.vercel.app/#tema=redes&nc=052513547653987000009).
- La vista general WMS es solo visual. Al acercarse se consultan vectores WFS. Para el análisis se consulta siempre el entorno de la geometría seleccionada (200 m de margen) en las cuatro fuentes WFS 2.0, incluso si alguna está oculta. Los puntos de NC aproximada no generan análisis.
- Un worker calcula franjas y superficies geodésicas sin duplicar solapamientos. Cambiar el escenario de media tensión reutiliza los datos de la misma parcela. Una respuesta incompleta o una tensión sin ancho conocido se advierte también en las descargas y en el informe. Las franjas son orientativas y no acreditan servidumbres.
- **Compartir** conserva la NC, las capas visibles y el escenario. Para abrir el mapa directamente usá `#tema=redes`. Se admiten `mt=unknown`, `mt=open`, `mt=bundled` y `mt=compact`. El CSV conserva la NC completa. Al importarlo en una planilla, elegí texto para esa columna.

## Inicio rápido

Usá Node 22.14 o posterior y Corepack. Desde la raíz del repositorio ejecutá

```bash
corepack pnpm --filter @portalgis/web install --frozen-lockfile
corepack pnpm web:dev
```

Abrí [localhost:3000](http://localhost:3000). Para probar el resultado compilado ejecutá

```bash
corepack pnpm --filter @portalgis/web test
corepack pnpm web:build
corepack pnpm --filter @portalgis/web serve
```

Con Docker, `docker compose up --build web` inicia solo el visor. La [guía de publicación](docs/deploy-production.md) incluye verificación y reversión.

## Recorrido

- **Buscar**. Usá la tecla `/` y elegí nomenclatura, padrón, plano, coordenadas, objetos visibles o departamento. La NC de 16 o 21 dígitos consulta los 18 parcelarios WFS, sin restricciones del mapa. Tiene prioridad la unidad exacta, incluso si se encuentra en otro departamento o carece de geometría. Si los 18 responden y falta el polígono exacto de una NC de 21 dígitos, se busca la misma NC en el servicio departamental de IDE Mendoza. Solo se selecciona un polígono si la respuesta es única y su identificación coincide completa. En los demás casos se conservan las coincidencias de la matriz para elegir. Si la NC posicional está ausente, figura sin geometría o falla algún WFS, el mapa se centra automáticamente en el punto calculado desde la matriz con POSGAR 2007 / Argentina 2. Si quedan departamentos sin verificar, el aviso «Consulta incompleta» acompaña al punto aunque fallen los 18 servicios. Las coincidencias recibidas quedan disponibles para elegir. Con una NC de 21 dígitos y una consulta incompleta se ofrecen únicamente coincidencias exactas. Para una NC no posicional se informa el fallo sin calcular un punto. El mismo criterio se aplica al abrir un enlace. Las otras unidades de la matriz requieren una elección explícita. El marcador queda fuera de informes, superficies y descargas.
- **Explorar**. El mapa arranca en Capital. Elegí la vista provincial para recorrer Mendoza. Desde el nivel 13 se consultan las parcelas. Un toque abre la ficha. Las flechas recorren candidatos cercanos a los bordes o superpuestos.
- **Coordenadas**. La barra inferior inicia en POSGAR 2007, faja 2 (EPSG:5344), con Este y Norte en metros. Muestra el puntero o el centro después de mover el mapa. El selector incluye las fajas 1 a 3 de POSGAR 2007, la faja 2 de POSGAR 98, POSGAR 94 y Campo Inchauspe, UTM 19S, Web Mercator y WGS 84 en grados. La elección queda guardada en el navegador. Un enlace con sistema explícito tiene prioridad. El triángulo advierte sobre la zona de uso o una transformación aproximada.
- **Copiar y ubicar**. Presioná C con el puntero en el mapa o tocá los valores. Pegá el par en la búsqueda por coordenadas usando el mismo sistema. El orden es Este, Norte en metros y latitud, longitud en grados. También se admiten enlaces de Maps con coordenadas.
- **Comparar**. El ojo de la barra de navegación alterna la base y las capas. Podés cambiar la opacidad y el color, rotular por padrón, NC o plano y limitar el parcelario a departamentos concretos. El fondo técnico funciona sin proveedor de imágenes.
- **Trabajar**. Abrí la tabla de una capa para filtrar el mapa, ordenar, localizar filas, resumir categorías o exportar CSV y GeoJSON. En una planilla importá los números de identificación como texto para conservar los ceros y los 21 dígitos.
- **Medir y dibujar**. Digitalizá puntos, líneas y polígonos, modificá vértices o importá un GeoJSON WGS 84. Exportá el trabajo antes de recargar. Los dibujos son locales a la sesión y nunca se escriben en el catastro.
- **Exportar**. La ficha permite descargar la geometría en GeoJSON y, para parcelas, DXF y CSV de vértices. Las cotas y las coordenadas CAD corresponden a POSGAR 2007 / Argentina 2, EPSG:5344, en metros, X Este e Y Norte. El visor calcula la superficie cartográfica y el perímetro de cada parcela con esos mismos vértices proyectados. Suma las partes y descuenta los huecos. La tabla y las descargas incluyen el campo numérico SUP_CART_M2 en m². Ante una geometría no calculable queda vacío. Los resultados son orientativos y requieren contraste con los antecedentes de mensura.
- **DXF para CAD**. El botón DXF descarga un dibujo ASCII AutoCAD 2000 (AC1015) con unidades en metros, una polilínea cerrada por anillo y la vista centrada en la parcela. Abrí el archivo nuevo, incluso si ya habías descargado esa nomenclatura. Reservá DXF R12 para programas antiguos que requieran POLYLINE. En R12 fijá manualmente 1 unidad = 1 metro al importar. Los dos formatos conservan el orden y las coordenadas del CSV con cuatro decimales, sin repetir extremos coincidentes. Las plantillas sin datos se incluyen en el módulo de exportación. Para regenerarlas en desarrollo, usá Python 3.10+ con ezdxf 1.4.5 y ejecutá `python apps/web/scripts/dxf_templates.py`.
- **Informar**. Prepará una hoja A3 o A4 con mapa, escala, norte, capas, ficha elegida, mediciones y objetos que intersectan un polígono dibujado. La opción «Coordenadas y cotas» está activa por defecto. Muestra las cuatro esquinas del encuadre (A–D) y, por separado, los lados de la parcela. Por defecto agrupa los tramos alineados solo para las cotas y los rótulos del informe. Se conservan los giros de 1° o más. Para agrupar, todos los tramos deben avanzar en el mismo sentido, a menos de 1° de la recta entre las esquinas y con un desvío transversal máximo de 15 mm en EPSG:5344. Es un criterio de presentación. «Mostrar originales» recupera la numeración completa del CSV. La geometría, la superficie, el perímetro, las consultas y las descargas de la ficha siempre usan el contorno original. Cada fila incluye el vértice de partida, su Este y Norte, el vértice de llegada y la longitud en metros. Cada anillo cierra en su propio V1. El mapa rotula los lados que entran sin superponerse. La tabla incluye todos los tramos aunque estén fuera del encuadre. Las cotas se calculan en EPSG:5344, sin redondear antes de sumar el perímetro. El informe usa el sistema plano de la barra. Si elegís grados, las tablas se generan en EPSG:5344. Las medidas parcelarias y los archivos CAD conservan EPSG:5344. Verificá la vista previa antes de imprimir o guardar en PDF.
- **Compartir**. El enlace incluye encuadre, sistema de coordenadas, capas, base y, si existe, la NC elegida. No guarda filtros, dibujos ni atributos completos. Quien recibe un enlace privado necesita acceso al alojamiento. Revisá los campos de los archivos antes de compartirlos.

## Fuentes y cobertura

Las consultas del parcelario piden una lista explícita de atributos. Se excluyen el CUIT del titular, VUT, avalúos, uso del inmueble y superficies registradas antes de alimentar el visor, los informes y las descargas. El filtro del portal no cambia la política de acceso de GeoServer.

La [IDE Mendoza](https://ide.mendoza.gov.ar/) publica servicios complementarios con fechas de actualización diferentes. Las consultas de respaldo piden exclusivamente la nomenclatura, la geometría y, donde están disponibles, calle y altura. El visor identifica esta fuente en la ficha, en el informe y en el GeoJSON. Los servicios y campos de cada departamento se definen en [ideParcel.ts](apps/web/src/ideParcel.ts). El respaldo no sustituye los WFS que alimentan el mapa ni modifica su contenido.

Los servicios [IDECAM](https://geonode-cam.marketsis.com.ar/geoserver/wfs?service=WFS&version=1.1.0&request=GetCapabilities) e [IGN](https://wms.ign.gob.ar/geoserver/ows?service=WFS&version=1.1.0&request=GetCapabilities) publican el catálogo mediante GetCapabilities. Si un servicio no responde se conserva una lista de nombres de referencia. La geometría siempre se solicita al servicio. El visor requiere conexión y CORS.

El 18 de diciembre de 2026 se comprobaron los 18 parcelarios por código y un total de 638.612 registros, incluidos registros sin geometría. Es una referencia de validación, no un total fijado en la interfaz. Para Luján se verificó `geonode:lujan2`. Los nombres con «oct» son identificadores de publicación y no acreditan la fecha del dato. Los nombres técnicos de los parcelarios se revisan en [wfs.ts](apps/web/src/wfs.ts) si cambia la publicación.

Las intervenciones se filtran por objeto de mensura. El tema de riego utiliza las intervenciones CAM con campo de derecho y la red de riego. Su cobertura es parcial. Las capas históricas de Maipú y San Martín se distinguen del catastro actual. El catálogo IGN se adapta a las escalas efectivamente publicadas.

## Cobertura del mapa base

El visor y los informes validan la imagen antes de mostrarla. Una tesela HTTP 200 puede contener el aviso gris de Esri. La fuente satelital comprueba la cobertura por zona, solicita `blankTile=false` y verifica una muestra de píxeles. Si el índice de cobertura falla, se comprueba la imagen directamente.

Cuando falta una tesela, se recorta su extensión exacta en la primera imagen disponible de hasta cuatro niveles anteriores. La leyenda indica «Imagen ampliada». Se conservan el encuadre, el nivel de zoom y las geometrías WFS. Si se agotan esos niveles, el mapa conserva el fondo técnico con reintento y el informe pasa a cartografía vectorial con aviso.

Para comprobar cambios, usá el [caso de Tunuyán](https://portalgis-idecam.vercel.app/#map=-69.1810557,-33.6339151,18&base=satellite) en los niveles 18 y 19 y el [control de Capital](https://portalgis-idecam.vercel.app/#map=-68.848,-32.889,18&base=satellite) con detalle nativo. Verificá la vista previa de impresión y que al tocar otra parcela se actualicen la ficha, la selección y la NC. Las pruebas automáticas simulan imágenes grises, fallos de red y coberturas mixtas sin descargar datos.

## Rendimiento y límites

- WFS 1.0.0 con BBOX y respuesta en EPSG:4326, longitud antes de latitud. El lienzo trabaja en EPSG:3857.
- La búsqueda provincial agrupa las 18 capas de a tres con filtros por matriz, campos públicos explícitos y sin BBOX. Si hay truncamiento, verifica la NC exacta por separado. Si un grupo falla, reintenta cada departamento por separado dentro del plazo de 26 segundos.
- Encuadre ampliado, espera de 120 ms, cancelación de la consulta anterior, hasta cuatro tareas de capas y caché en memoria de dos minutos acotada por cantidad de elementos y coordenadas. En zonas de solapamiento se consultan códigos departamentales por intersección y se vuelve a las envolventes ante fallos.
- Desde nivel 16 se solicitan hasta tres páginas de 1.600 registros por parcelario y vista. En niveles 13 a 15 se pide una página con atributos reducidos. Las capas complementarias admiten hasta 900 objetos por consulta. La búsqueda catastral devuelve hasta 100. Acercate cuando aparezca cobertura parcial. Las estadísticas y las intersecciones del informe se limitan a la selección y a los datos de la vista.
- Los módulos de informe, dibujo, tabla y exportación CAD se cargan al abrirlos. Si la base no permite capturar teselas para el informe, se indica en la vista previa y se utiliza el fondo técnico.
- Se mantiene la API anterior de catálogos, administración y estadísticas para integraciones independientes. Sus rutas de archivos locales son opcionales y están [documentadas por separado](docs/datos-locales.md). No se incluyen instantáneas ni se exponen credenciales en la web.

Autor original del proyecto · laugis

## Visitas al portal

El panel privado de [Vercel Web Analytics](https://vercel.com/idecam/portalgis-idecam/analytics) permite consultar vistas y visitantes en producción. Cada carga del documento registra una vista de la portada. Las búsquedas, movimientos del mapa, fichas y cambios de capa no suman vistas adicionales. La integración descarta rutas específicas, parámetros y fragmentos del enlace. Los dominios de producción permitidos se definen en `apps/web/src/analytics.ts`. Al agregar un dominio hay que actualizar esa lista.

Para verificar una publicación, abrí el portal en una sesión sin bloqueadores y comprobá en Red que se carga el script de Vercel y se envía una sola vista de la portada, incluso al abrir un enlace con parcela. Las vistas previas y el desarrollo local quedan excluidos.
