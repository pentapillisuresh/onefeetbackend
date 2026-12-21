import test from 'node:test';
import assert from 'node:assert/strict';
import {imageBounds} from '../src/controllers/image-layout.controller.js';
import {otpConfig,sendOtp} from '../src/services/otp.service.js';
test('valid north-up image bounds',()=>assert.deepEqual(imageBounds({north:'17.89',south:'17.88',east:'83.32',west:'83.31'}),{north:17.89,south:17.88,east:83.32,west:83.31}));
test('reject missing, reversed and excessive image bounds',()=>{
 for(const b of [{north:'',south:17,east:83,west:82.9},{north:17,south:18,east:83,west:82.9},{north:19,south:17,east:83,west:82.9}])assert.throws(()=>imageBounds(b));
});
test('OTP rejects insecure gateway and encodes HTTPS provider call without a live message',async()=>{
 Object.assign(process.env,{OTP_API_URL:'http://sms.invalid/send',OTP_API_USER:'test-user',OTP_API_PASS:'p&ss',OTP_API_SENDER:'TEST',OTP_SUCCESS_PATTERN:'^OK$',OTP_TEXT_TEMPLATE:'Test {otp}'});
 assert.throws(()=>otpConfig());
 process.env.OTP_API_URL='https://sms.invalid/send';
 const original=global.fetch;
 try{global.fetch=async(url,opts)=>{assert.equal(url.searchParams.get('phone'),'9876543210');assert.equal(url.searchParams.get('pass'),'p&ss');assert.equal(url.searchParams.get('text'),'Test 123456');assert.equal(opts.redirect,'error');return {ok:true,text:async()=> 'OK'};};await sendOtp('9876543210','123456');
 global.fetch=async()=>({ok:true,text:async()=> 'FAILED'});await assert.rejects(()=>sendOtp('9876543210','123456'));
 }finally{global.fetch=original}
});
