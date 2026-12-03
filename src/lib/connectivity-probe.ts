export const connectivityTargets = [
  {id:'firestore',name:'Firestore · đối chứng',host:'firestore.googleapis.com',url:'https://firestore.googleapis.com/v1/projects/handbook-fdb78/databases/(default)/documents/categories?pageSize=1',note:'Đọc tối đa một danh mục; không lưu nội dung trả về.'},
  {id:'rtdb',name:'Realtime Database · Syncbox cũ',host:'syncbox-f1d41-default-rtdb.asia-southeast1.firebasedatabase.app',url:'https://syncbox-f1d41-default-rtdb.asia-southeast1.firebasedatabase.app/.json?shallow=true',note:'Không gửi token. HTTP 401 có nghĩa endpoint phản hồi nhưng cần quyền.'},
  {id:'auth',name:'Firebase Auth',host:'identitytoolkit.googleapis.com',url:'https://identitytoolkit.googleapis.com/$discovery/rest?version=v1',note:'Đọc mô tả API công khai; không đăng nhập hoặc tạo tài khoản.'},
  {id:'token',name:'Làm mới token',host:'securetoken.googleapis.com',url:'https://securetoken.googleapis.com/$discovery/rest?version=v1',note:'Đọc mô tả API công khai; không gửi refresh token.'},
  {id:'appcheck',name:'Firebase App Check',host:'firebaseappcheck.googleapis.com',url:'https://firebaseappcheck.googleapis.com/v1/jwks',note:'Đọc khóa xác minh công khai; không tạo App Check token.'},
] as const;
export type ProbeState = 'responded'|'restricted'|'http_error'|'timeout'|'network_error'|'cancelled';
export interface ProbeResult {id:string;host:string;state:ProbeState;http:number|null;milliseconds:number;checkedAt:string}
export function httpState(status:number):ProbeState {
  return status>=200&&status<300?'responded':status===401||status===403?'restricted':'http_error';
}
export async function probeTarget(target: {id:string;host:string;url:string}, parent:AbortSignal, timeoutMs=8000, fetcher:typeof fetch=fetch):Promise<ProbeResult> {
  const controller=new AbortController();let timedOut=false;
  const cancel=()=>controller.abort();
  parent.addEventListener('abort',cancel,{once:true});
  if(parent.aborted)controller.abort();
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
  const started=performance.now();
  let state:ProbeState='network_error',http:number|null=null;
  try {
    if(parent.aborted)throw Error('Cancelled');
    const response=await fetcher(target.url,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'strict-origin-when-cross-origin',signal:controller.signal});
    http=response.status;state=httpState(http);
    // Status is sufficient; never retain returned documents/API descriptions.
    void response.body?.cancel().catch(()=>{});
  }catch {state=parent.aborted?'cancelled':timedOut?'timeout':'network_error';}
  finally {clearTimeout(timer);parent.removeEventListener('abort',cancel);}
  return {id:target.id,host:target.host,state,http,milliseconds:Math.round(performance.now()-started),checkedAt:new Date().toISOString()};
}
