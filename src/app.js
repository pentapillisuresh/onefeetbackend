import 'dotenv/config';import express from 'express';import helmet from 'helmet';import cors from 'cors';import morgan from 'morgan';import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.routes.js';import publicRoutes from './routes/public.routes.js';import adminRoutes from './routes/admin.routes.js';import customerRoutes from './routes/customer.routes.js';import {errorHandler,notFound} from './middleware/common.js';
const app=express();app.disable('x-powered-by');app.use(helmet());const origins=(process.env.WEB_ORIGINS||'http://localhost:5173').split(',').map(s=>s.trim());app.use(cors({origin:(origin,cb)=>!origin||origins.includes(origin)?cb(null,true):cb(new Error('CORS origin rejected'))}));app.use(express.json({limit:'1mb'}));app.use(morgan('dev'));
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:100,standardHeaders:'draft-7',legacyHeaders:false}));
app.use('/api/public',rateLimit({windowMs:60*1000,limit:300,standardHeaders:'draft-7',legacyHeaders:false}));
app.get('/api/health',(req,res)=>res.json({ok:true,service:'1feet-api'}));
app.use('/api/auth',authRoutes);app.use('/api/public',publicRoutes);app.use('/api/manage',adminRoutes);app.use('/api/customer',customerRoutes);app.use(notFound);app.use(errorHandler);export default app;
