import { AudioWaveform } from 'lucide-react';

export function Brand() {
  return (
    <a className="brand" href="#/" aria-label="Syncbox home">
      <span className="brand-mark"><AudioWaveform size={20} strokeWidth={2.3} /></span>
      <span>sync<span>box</span></span>
      {import.meta.env.VITE_DATA_BACKEND==='neon'&&<small style={{fontSize:11,fontWeight:600}}>{import.meta.env.VITE_RELEASE_CHANNEL==='production'?'Neon':'Neon · bản thử'}</small>}
    </a>
  );
}
