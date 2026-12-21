import {HttpError} from '../utils/errors.js';
export function errorHandler(err,req,res,next){const status=err.status|| (err.code==='ER_DUP_ENTRY'?409:err.code==='ER_NO_REFERENCED_ROW_2'?400:500);if(status>=500)console.error(err);res.status(status).json({success:false,message:status===500?'Internal server error':(err.code==='ER_DUP_ENTRY'?'Duplicate record':err.message)});}
export function notFound(req,res,next){next(new HttpError(404,'Route not found'));}
