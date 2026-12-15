"use client";
import {useEffect,useState} from 'react';
export default function InstallApp(){
 const [prompt,setPrompt]=useState(null),[installed,setInstalled]=useState(false),[help,setHelp]=useState(false),[ios,setIos]=useState(false);
 useEffect(()=>{
  const media=matchMedia('(display-mode: standalone)');
  const sync=()=>setInstalled(media.matches || navigator.standalone === true);
  sync();setIos(/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1));
  const ready=e=>{e.preventDefault();setPrompt(e);};
  const done=()=>{setInstalled(true);setPrompt(null);};
  addEventListener('beforeinstallprompt',ready);addEventListener('appinstalled',done);media.addEventListener('change',sync);
  if('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js', {updateViaCache:'none'}).catch(()=>{});
  return ()=>{removeEventListener('beforeinstallprompt',ready);removeEventListener('appinstalled',done);media.removeEventListener('change',sync);};
 },[]);
 async function install(){if(prompt){try{await prompt.prompt();await prompt.userChoice;}catch{setHelp(true);}finally{setPrompt(null);}}else setHelp(value=>!value);}
 if(installed)return null;
 return <div className="install-app"><button type="button" className="button secondary" onClick={install} aria-expanded={!prompt && help}>Add QuestMart to home screen</button>{help&&<p role="status">{ios?'In Safari, open Share, choose Add to Home Screen, then tap Add. Enable Open as Web App if shown.':'Open your browser menu and choose Install app or Add to Home screen. If unavailable, try Chrome on Android or Safari on iPhone.'}</p>}</div>;
}
