import {useCallback,useEffect,useRef,useState} from 'react';
import {connectivityTargets,probeTarget,type ProbeResult} from '../lib/connectivity-probe';
import {Brand} from './Brand';
import './firebase-connectivity.css';
const labels={responded:'Có phản hồi',restricted:'Có phản hồi · cần quyền',http_error:'Có phản hồi · lỗi HTTP',timeout:'Hết thời gian chờ (8 giây)',network_error:'Lỗi mạng hoặc CORS',cancelled:'Đã dừng'};
export default function FirebaseConnectivity(){
  const [results,setResults]=useState<ProbeResult[]>([]),[running,setRunning]=useState(false),[automatic,setAutomatic]=useState(false),[copyState,setCopyState]=useState(''),[history,setHistory]=useState<string[]>([]);
  const active=useRef<AbortController|null>(null);
  const run=useCallback(async()=>{
    if(active.current)return;
    const controller=new AbortController();active.current=controller;setRunning(true);setCopyState('');
    const next=await Promise.all(connectivityTargets.map(target=>probeTarget(target,controller.signal)));
    if(!controller.signal.aborted){
      setResults(next);
      const responseCount=next.filter(x=>x.http!==null).length;
      setHistory(items=>[`${new Date().toLocaleTimeString('vi-VN')}: ${responseCount}/${next.length} endpoint có phản hồi HTTP`,...items].slice(0,12));
      setRunning(false);
    }
    if(active.current===controller)active.current=null;
  },[]);
  useEffect(()=>()=>{active.current?.abort();},[]);
  useEffect(()=>{
    if(!automatic)return;
    const timer=window.setInterval(()=>void run(),5*60*1000);
    return ()=>window.clearInterval(timer);
  },[automatic,run]);
  async function copy(){
    try{
      await navigator.clipboard.writeText(JSON.stringify({checkedOn:'browser',pageOrigin:location.origin,notes:['Direct browser GET requests. No credentials, account creation, database writes, or backend switching.','An HTTP response is not proof that authentication, App Check attestation, or RTDB WebSocket works.','A fetch failure may be network, proxy, browser filtering, or CORS; it does not identify who blocked it.'],results},null,2));
      setCopyState('Đã sao chép kết quả.');
    }catch{setCopyState('Trình duyệt chưa cho phép sao chép.');}
  }
  return <main className="firebase-connectivity">
    <nav><Brand/><a href="#/diagnostics/youtube">Chẩn đoán YouTube</a><a href="#/">Về Syncbox</a></nav>
    <h1>Kiểm tra kết nối Firebase</h1>
    <p className="fc-muted">Trang chẩn đoán ẩn. Các phép thử chạy trực tiếp từ trình duyệt và mạng bạn đang dùng, không đi qua máy chủ Neon.</p>
    <div className="fc-notice">Chỉ kiểm tra đường kết nối. Có phản hồi HTTP chưa chứng minh đăng nhập, cấp token, App Check hay đồng bộ realtime hoạt động. HTTP 401/403 cũng không đồng nghĩa đường truyền bị chặn.</div>
    <div className="fc-actions">
      <button className="primary-button" disabled={running} onClick={()=>void run()}>{running?'Đang kiểm tra…':'Kiểm tra ngay'}</button>
      <button className="secondary-button" disabled={!results.length||running} onClick={()=>void copy()}>Sao chép kết quả</button>
      <label><input type="checkbox" checked={automatic} onChange={e=>setAutomatic(e.target.checked)}/> Tự kiểm tra mỗi khoảng 5 phút khi trang đang mở</label>
    </div>
    <p role="status" aria-live="polite">{copyState|| (running?'Đang chờ phản hồi, tối đa 8 giây mỗi endpoint.':results.length?`Kiểm tra gần nhất: ${new Date(results[0].checkedAt).toLocaleString('vi-VN')}`:'Chưa kiểm tra. Mở trang này chưa gọi Firebase.')}</p>
    <div className="fc-list">{connectivityTargets.map(target=>{
      const result=results.find(x=>x.id===target.id);
      return <article key={target.id} className="fc-row" data-probe={target.id}>
        <div><h2>{target.name}</h2><code>{target.host}</code><p>{target.note}</p></div>
        <div className={'fc-result '+(result?.state||'idle')}><strong>{running?'Đang kiểm tra…':result?labels[result.state]:'Chưa kiểm tra'}</strong>{result&&!running&&<span>{result.http!==null?`HTTP ${result.http} · `:''}{result.milliseconds} ms</span>}</div>
      </article>;
    })}</div>
    <p className="fc-muted">Không tạo tài khoản, không gửi token, không ghi dữ liệu và không chuyển backend của app. Rời trang sẽ dừng kiểm tra tự động. Để nghe nhạc trong lúc theo dõi, mở trang chẩn đoán ở tab riêng. Trình duyệt có thể trì hoãn lịch kiểm tra khi tab chạy nền hoặc máy ngủ.</p>
    {!!history.length&&<details><summary>Lịch sử trong lần mở trang này</summary><ul>{history.map((entry,index)=><li key={index}>{entry}</li>)}</ul></details>}
  </main>;
}
