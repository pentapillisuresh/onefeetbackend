import {Router} from 'express';import * as c from '../controllers/auth.controller.js';import {requireAuth} from '../middleware/auth.js';import {wrap} from '../utils/errors.js';
import {requestOtp,verifyOtp} from '../controllers/phone.controller.js';
import rateLimit from 'express-rate-limit';
const r=Router();r.post('/phone/send',rateLimit({windowMs:3600000,limit:20}),wrap(requestOtp));r.post('/phone/verify',rateLimit({windowMs:900000,limit:40}),wrap(verifyOtp));r.post('/login',wrap(c.login));r.post('/register/customer',wrap(c.registerCustomer));r.post('/register/company',wrap(c.registerCompany));r.get('/me',requireAuth,wrap(c.me));r.post('/phone/demo',wrap(c.demoPhone));export default r;
