import test from 'node:test';
import assert from 'node:assert/strict';
import { requireAuth,requireRole,requireReady } from '../server/auth/middleware.js';
import { isStrongPassword,validateLoginInput } from '../server/auth/policy.js';

function invoke(middleware,session={},url='/api/test'){
  let status=200,body=null,called=false;
  session.destroy ||= callback=>callback();
  const req={session,url};
  const res={status(n){status=n;return this},json(value){body=value;return this}};
  middleware(req,res,()=>{called=true});
  return {status,body,called};
}

test('login schema accepts email/password and rejects malformed input',()=>{
  assert.deepEqual(validateLoginInput({email:'Student@example.edu',password:'secret'}),{email:'student@example.edu',password:'secret'});
  assert.equal(validateLoginInput({email:'not-an-email',password:'secret'}),null);
  assert.equal(validateLoginInput({email:'student@example.edu',password:''}),null);
});

test('student sign-in password policy requires length, mixed case and a number',()=>{
  assert.equal(isStrongPassword('CampusSafe2026'),true);
  assert.equal(isStrongPassword('short'),false);
  assert.equal(isStrongPassword('alllowercase123'),false);
});

test('role guard rejects anonymous and cross-role requests',()=>{
  assert.equal(invoke(requireRole('coordinator')).status,401);
  const denied=invoke(requireRole('coordinator'),{user:{id:'s1',role:'student'}});
  assert.equal(denied.status,403);
  assert.equal(denied.called,false);
  assert.equal(invoke(requireRole('coordinator'),{user:{id:'c1',role:'coordinator'}}).called,true);
});

test('temporary accounts cannot reach app routes until password changes',()=>{
  const denied=invoke(requireReady,{user:{id:'f1',role:'faculty',forcePasswordChange:true}});
  assert.equal(denied.status,403);
  assert.equal(denied.body.code,'PASSWORD_CHANGE_REQUIRED');
  assert.equal(invoke(requireReady,{user:{id:'f1',role:'faculty',forcePasswordChange:false}}).called,true);
});

test('expired sessions are rejected',()=>{
  const result=invoke(requireAuth,{user:{id:'s1',role:'student'},createdAt:Date.now()-13*60*60*1000});
  assert.equal(result.status,401);
  assert.equal(result.called,false);
});
