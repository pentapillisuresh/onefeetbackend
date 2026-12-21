import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';import jwt from 'jsonwebtoken';
import {rows,transaction} from '../config/db.js';
import {assert,HttpError,slugify} from '../utils/errors.js';
import {audit} from '../models/base.model.js';
const token=user=>jwt.sign({sub:String(user.id)},process.env.JWT_SECRET,{algorithm:'HS256',expiresIn:process.env.JWT_TTL||'12h'});
const clean=user=>({id:user.id,name:user.name,email:user.email,role:user.role,company_id:user.company_id});
export async function login(req,res){const {email,password}=req.body;assert(email&&password,400,'Email and password required');const [user]=await rows('SELECT * FROM users WHERE email=?',[String(email).trim().toLowerCase()]);assert(user&&user.status==='active'&&await bcrypt.compare(String(password),user.password_hash),401,'Invalid credentials');res.json({token:token(user),user:clean(user)});}
export async function registerCustomer(req,res){const {name,email,password,phone}=req.body;assert(! /^(demo-|verified-phone-).*@example\.invalid$/i.test(String(email||'').trim()),400,'Reserved demo email');assert(name&&email&&password&&String(password).length>=10,400,'Name, email, password (10+ chars) required');const hash=await bcrypt.hash(password,12);const out=await rows("INSERT INTO users(role,name,email,phone,password_hash) VALUES('customer',?,?,?,?)",[name,String(email).toLowerCase().trim(),phone||null,hash]);const [u]=await rows('SELECT * FROM users WHERE id=?',[out.insertId]);res.status(201).json({token:token(u),user:clean(u)});}
export async function registerCompany(req,res){const {companyName,name,email,password,phone,website,address,registrationNo}=req.body;assert(! /^(demo-|verified-phone-).*@example\.invalid$/i.test(String(email||'').trim()),400,'Reserved demo email');assert(companyName&&name&&email&&password&&String(password).length>=10,400,'Company, contact, email and password (10+ chars) required');const hash=await bcrypt.hash(password,12);
const result=await transaction(async conn=>{const slug=slugify(companyName)+'-'+Date.now().toString(36);const [c]=await conn.execute('INSERT INTO companies(name,slug,email,phone,website,address,registration_no) VALUES(?,?,?,?,?,?,?)',[companyName,slug,String(email).toLowerCase().trim(),phone||null,website||null,address||null,registrationNo||null]);const [u]=await conn.execute("INSERT INTO users(company_id,role,name,email,phone,password_hash) VALUES(?,'company_admin',?,?,?,?)",[c.insertId,name,String(email).toLowerCase().trim(),phone||null,hash]);return {companyId:c.insertId,userId:u.insertId}});
const [user]=await rows('SELECT * FROM users WHERE id=?',[result.userId]);res.status(201).json({token:token(user),user:clean(user),company:{id:result.companyId,status:'pending'}});}
export async function me(req,res){const company=req.user.company_id?(await rows('SELECT id,name,status,review_notes FROM companies WHERE id=?',[req.user.company_id]))[0]:null;res.json({user:req.user,company});}
export async function bootstrapAdmin(){const email=process.env.ADMIN_EMAIL?.trim().toLowerCase();const password=process.env.ADMIN_PASSWORD;assert(email&&password&&password.length>=12,500,'ADMIN_EMAIL and strong ADMIN_PASSWORD required');const existing=await rows("SELECT * FROM users WHERE role='super_admin' LIMIT 1");if(existing.length)return;const hash=await bcrypt.hash(password,12);await rows("INSERT INTO users(role,name,email,password_hash) VALUES('super_admin',?,?,?)",[process.env.ADMIN_NAME||'Super Admin',email,hash]);console.log('Initial Super Admin account created');}

// Fixed OTP is intentionally local-only and cannot authenticate real users or staff.
export async function demoPhone(req,res){
 assert(process.env.NODE_ENV==='development'&&process.env.DEMO_OTP_ENABLED==='true',404,'Demo login disabled');
 const phone=String(req.body.phone||'').replace(/^\+91/,'');assert(/^[6-9]\d{9}$/.test(phone)&&String(req.body.otp)===String(process.env.DEMO_OTP||'123456'),401,'Invalid demo phone or OTP');
 const email='demo-'+phone+'@example.invalid';const hash=await bcrypt.hash(crypto.randomUUID(),12);
 await rows("INSERT INTO users(role,name,email,phone,password_hash) VALUES('customer',?,?,?,?) ON DUPLICATE KEY UPDATE id=id",['Demo customer',email,'+91'+phone,hash]);
 const [u]=await rows('SELECT * FROM users WHERE email=?',[email]);assert(u&&u.role==='customer'&&u.status==='active'&&u.name==='Demo customer',403,'Demo account unavailable');res.json({token:jwt.sign({sub:String(u.id),demo:true},process.env.JWT_SECRET,{algorithm:'HS256',expiresIn:'2h'}),user:clean(u)});
}
