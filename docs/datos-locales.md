# Compatibilidad con el backend anterior

La aplicación web de esta versión no consume las rutas de instantáneas. No se deben preparar copias ni ejecutar sincronizaciones para el visor. El repositorio excluye los catálogos generados, metadatos, estadísticas e índices de la versión anterior.

Se mantienen los paquetes compartidos, el backend y sus migraciones para consumidores independientes. Para una instalación heredada hay que configurar primero su archivo de entorno y verificar las credenciales, el catálogo y los nombres de las capas. El perfil Docker Compose `legacy` incluye la API y PostgreSQL. Los scripts históricos `data:sync` y `data:sync:critical` siguen disponibles para esas instalaciones y no son parte de la compilación ni del arranque del portal.

Una actualización de Git puede retirar los manifiestos versionados de una instalación anterior. Si necesitás preservar su catálogo para la API, respaldá el directorio de datos de esa instalación antes de actualizar o mantené el backend en la revisión anterior. Los archivos pesados nunca se versionaron. La nueva web no borra bases de datos ni ejecuta limpiezas en servidores.
