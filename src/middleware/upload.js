import multer from 'multer';import crypto from 'node:crypto';import path from 'node:path';import fs from 'node:fs';import {HttpError} from '../utils/errors.js';
const dir=path.resolve(process.env.UPLOAD_DIR||'./uploads');fs.mkdirSync(dir,{recursive:true});
const types=new Set(['.pdf','.jpg','.jpeg','.png','.webp','.dxf','.dwg','.csv','.xlsx']);
export const upload=multer({storage:multer.diskStorage({destination:dir,filename:(req,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname).toLowerCase())}),limits:{fileSize:Number(process.env.MAX_UPLOAD_MB||20)*1024*1024},fileFilter:(req,file,cb)=>types.has(path.extname(file.originalname).toLowerCase())?cb(null,true):cb(new HttpError(400,'Unsupported upload extension'))});
