import { createWebHandler } from '../dist/server.js';
import { Database } from '../dist/shared/database.js';

const origin = process.env.APP_ORIGIN;
if (!origin) throw new Error('APP_ORIGIN is required on Vercel');
export default createWebHandler(origin,new Database(),process.env.IOL_CLIENT_ID);
