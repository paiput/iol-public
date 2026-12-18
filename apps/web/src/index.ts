import { createWebServer } from './server.js';

const port = Number(process.env.PORT ?? 3000);
const origin = process.env.APP_ORIGIN ?? `http://localhost:${port}`;
createWebServer(origin, process.env.IOL_CLIENT_ID).listen({ port, host: process.env.HOST }, () => {
  console.info('Listening at ' + origin);
});
