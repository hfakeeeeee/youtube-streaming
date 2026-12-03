import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roomFailure} from '../../src/lib/room-errors';
test('database/network errors do not claim a user was kicked',()=>{
  for(const message of ['Failed to fetch','NeonDbError: connection timeout','Too many requests','Room read failed'])assert.equal(roomFailure(Error(message)),'temporary');
});
test('Firebase and Neon access failures and expired sessions remain terminal',()=>{
  for(const code of ['permission_denied','PERMISSION_DENIED','database/permission-denied'])assert.equal(roomFailure(Object.assign(Error('Access removed'),{code})),'access');
  assert.equal(roomFailure(Error('Permission denied')),'access');
  assert.equal(roomFailure(Object.assign(Error('Session expired'),{code:'session_expired'})),'session');
});
