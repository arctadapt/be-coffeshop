require('dotenv').config();
// Hosted Express loads this entry directly, without server.js.
if (process.env.VERCEL) require('./utils/validateEnv').validateEnv();
const express = require('express');
const path = require('path');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const routes = require('./routes');
const { logRequest } = require('./middleware/authMiddleware');
const { apiLimiter } = require('./middleware/rateLimitMiddleware');
const responseMiddleware = require('./middleware/responseMiddleware');
const errorHandler = require('./middleware/errorHandler');
const { serveBlobImage } = require('./middleware/upload');
const { sequelize } = require('./models');
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
const origins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:3001,http://localhost:53640').split(',').map(x => x.trim());
app.use(cors({ origin: origins, credentials: true, optionsSuccessStatus: 200 }));
app.use(logRequest);
app.use(responseMiddleware);
/* Dedicated public customer sandbox: never expose copied staff/auth endpoints. */
app.use((req,res,next)=>{
 if(process.env.CUSTOMER_SANDBOX_PUBLIC_ONLY!=='true')return next();
 const menu=/^\/v1\/menu\/(best-sellers|categories|products(?:\/[^/]+)?|tables\/[^/]+|demo\/tables\/[^/]+|tables\/[^/]+\/qris\/[^/]+)$/.test(req.path);
 const payment=/^\/v1\/menu\/tables\/[^/]+\/(quote|qris)$/.test(req.path);
 if((['GET','HEAD'].includes(req.method)&&(menu||req.path==='/health'||/^\/uploads\/[^/]+$/.test(req.path)))||(req.method==='POST'&&payment)||(req.method==='PUT'&&(req.path==='/v1/menu/best-sellers'||/^\/v1\/menu\/demo\/best-sellers\/[a-f0-9]{32}$/.test(req.path))))return next();
 return next({status:404});
});
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !origins.includes(origin)) return next({ status: 403 });
  next();
});
app.use('/v1', apiLimiter);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.get('/uploads/:name', serveBlobImage);
app.use('/uploads', express.static(path.resolve(__dirname, 'public/uploads'), { setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') }));
app.get('/health', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await sequelize.authenticate();
    return res.sendSuccess({ status: 'ok' }, 'Service is healthy');
  } catch {
    return res.status(503).json({ message: 'Service unavailable' });
  }
});
app.use('/v1', routes(express));
app.use((req, res, next) => next({ status: 404 }));
app.use(errorHandler);
module.exports = app;
