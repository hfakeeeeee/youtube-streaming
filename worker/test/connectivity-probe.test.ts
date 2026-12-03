import {test} from 'node:test';
import assert from 'node:assert/strict';
import {httpState,probeTarget,connectivityTargets} from '../../src/lib/connectivity-probe';
const target=connectivityTargets[0];
test('HTTP authorization failures are evidence of a response, not a timeout',()=>{
  assert.equal(httpState(200),'responded');
  assert.equal(httpState(401),'restricted');
  assert.equal(httpState(403),'restricted');
  assert.equal(httpState(404),'http_error');
  assert.equal(httpState(503),'http_error');
});
test('probes use only credential-free uncached GETs and retain no response payload',async()=>{
  const fake:typeof fetch=async(_url,options)=>{
    assert.equal(options?.method,'GET');assert.equal(options?.credentials,'omit');assert.equal(options?.cache,'no-store');assert.equal(options?.body,undefined);
    return new Response('private response must not enter the report',{status:401});
  };
  const result=await probeTarget(target,new AbortController().signal,100,fake);
  assert.equal(result.state,'restricted');assert.equal(result.http,401);
  assert.equal(JSON.stringify(result).includes('private response'),false);
});
test('timeout, CORS/network error, and page cancellation remain distinct',async()=>{
  const pending:typeof fetch=async(_url,options)=>new Promise((_resolve,reject)=>{options?.signal?.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});
  assert.equal((await probeTarget(target,new AbortController().signal,10,pending)).state,'timeout');
  assert.equal((await probeTarget(target,new AbortController().signal,100,async()=>{throw new TypeError('Failed to fetch');})).state,'network_error');
  const cancelled=new AbortController();cancelled.abort();
  assert.equal((await probeTarget(target,cancelled.signal,100,pending)).state,'cancelled');
});
test('targets contain no tokens, API keys, or authentication mutations',()=>{
  for(const probe of connectivityTargets){
    assert.equal(probe.url.includes('key='),false);assert.equal(probe.url.includes('token='),false);
    assert.equal(/signIn|signUp|exchange|accounts:/.test(probe.url),false);
  }
});
