# Publicar IOLX en Vercel con Supabase

La web y la API de la extensión son proyectos distintos. Para publicar **carpetas, inversiones y Tori**, usá `apps/web`. La [guía local](local-development.md) permite probar el mismo código con PostgreSQL en la computadora.

## 1. Preparar PostgreSQL

Usá el proyecto de Supabase que creó el equipo. En **Connect** obtené dos [cadenas de conexión](https://supabase.com/docs/guides/database/connecting-to-postgres).

| Uso | Conexión |
| --- | --- |
| Migraciones e importación, desde una terminal privada | Conexión directa o **Session pooler**. El rol debe poder crear y administrar el esquema `iolx`. |
| Web en Vercel | **Transaction pooler**. Usá el host, el puerto y el usuario del proyecto. El servidor usa consultas parametrizadas sin nombres de sentencias persistentes. |

Desde la raíz del repositorio, con [las dependencias instaladas](local-development.md#preparar-el-repositorio), definí `IOLX_MIGRATION_URL` en el entorno de la terminal. El comando usa `DATABASE_URL` o `POSTGRES_URL` si falta esa variable. Confirmá proyecto y base de destino antes de ejecutarlo.

```sh
pnpm --filter @iol/web db:migrate
```

La [migración inicial](../apps/web/migrations/001_initial.sql) crea tablas e índices dentro del esquema privado `iolx` en una transacción. Dejá el esquema fuera de la Data API. La web usa el protocolo PostgreSQL desde el servidor. No necesita la clave de servicio de Supabase.

Para la aplicación usá un rol de conexión propio sin privilegios de administrador. Si lo creaste con el nombre `iolx_web`, otorgale estos permisos con el rol de migración.

```sql
GRANT USAGE ON SCHEMA iolx TO iolx_web;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA iolx TO iolx_web;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA iolx TO iolx_web;
```

Para trasladar datos de SQLite, hacelo **antes del primer ingreso**. Seguí [la guía de importación](../apps/web/README.md) con una copia consistente, el rol de migración y el destino vacío. Si empezás desde cero, omití este paso. Mantené separados los datos de prueba y producción.

## 2. Configurar el proyecto de Vercel

1. Importá el repositorio. En [Root Directory](https://vercel.com/docs/monorepos), elegí `apps/web` y permití incluir los archivos de la raíz del monorepo. Seleccioná **Other** y Node.js **24.x**. Dejá los comandos definidos en [vercel.json](../apps/web/vercel.json). La compilación no aplica migraciones.
2. En el proyecto de la web, configurá las [variables de entorno](https://vercel.com/docs/environment-variables/sensitive-environment-variables). Usá valores separados para Production y Preview. Compartí el acceso por un gestor de secretos. Nunca subas credenciales a Git ni las pegues en un chat.
3. Desplegá con un dominio HTTPS estable. Si cambia el dominio, revisá el retorno de IOL, las llaves de acceso y los enlaces de invitación. Guardá los cambios de variables antes de volver a desplegar.

| Variable del servidor | Configuración |
| --- | --- |
| `DATABASE_URL` | **Secret**. URL del pool de transacciones con el rol de la web. También se admite `POSTGRES_URL` si no está definida la primera. Codificá los caracteres especiales de la contraseña dentro de la URL. |
| `IOLX_ENCRYPTION_KEY` | **Secret**. Generá una vez 32 bytes aleatorios con `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Guardá los 64 caracteres hexadecimales y una copia segura fuera de la base. Todas las instancias del mismo entorno necesitan la misma clave para leer autorizaciones. |
| `APP_ORIGIN` | Origen exacto del sitio, por ejemplo `https://iolx.example.com`. El retorno es `https://iolx.example.com/oauth/callback`. |
| `IOLX_DATABASE_CA` | Si la cadena de confianza lo requiere, certificado raíz PEM de la base. Las conexiones remotas validan el certificado y el nombre del servidor. |
| `IOL_CLIENT_ID` | Opcional para un cliente público registrado con ese retorno. Consultá [la configuración de IOL](../apps/web/README.md#configurar-la-url-de-retorno). |

## 3. Verificar el entorno

Abrí la portada y `/explorar`. Ingresá con un perfil de prueba, creá una carpeta e invitá a un segundo perfil. Registrá una compra manual y consultá el reparto en Tori. Volvé a ingresar después de un despliegue y comprobá que los importes se conservan. Para validar el flujo de IOL, usá el mismo origen HTTPS del principio al final.

Si falla la conexión, verificá el proyecto de Supabase, el rol, la URL del pool y la cadena de confianza. Si faltan tablas, comprobá que la migración se ejecutó en la misma base. Si las autorizaciones guardadas no se pueden abrir, revisá la clave de cifrado del entorno antes de volver a autorizar.

## API de la extensión

1. Importá el repositorio en el equipo de Vercel que va a mantener el proyecto. En [Root Directory](https://vercel.com/docs/monorepos), elegí `apps/api` y permití incluir los paquetes compartidos del monorepo. Usá Node 24.x. El [archivo de configuración](../apps/api/vercel.json) ya define la compilación y el cron.
2. Revisá [las variables de la API](../apps/api/.env.example). Para las cotizaciones configurá `IOL_USERNAME` e `IOL_PASSWORD` solo en el servidor. Para el cron de noticias configurá `CRON_SECRET`, `KV_REST_API_URL`, `KV_REST_API_TOKEN` y el correo de contacto de la SEC. La integración con el modelo de resúmenes es opcional.
3. Si la instalación del monorepo también prepara la extensión, definí `WXT_API_BASE_URL` con el origen HTTPS de la API. Es una URL pública. No le agregues credenciales.
4. Tras desplegar, abrí `https://<dominio-de-la-api>/health`. La respuesta esperada es `{"status":"ok"}`. Esto comprueba que responde la API. Probá las cotizaciones por separado desde [la extensión](../apps/extension/README.md) compilada con ese mismo origen.
