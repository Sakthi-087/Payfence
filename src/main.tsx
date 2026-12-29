import React,{useEffect,useState,lazy,Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {CalendarClock,ArrowRight,LockKeyhole} from 'lucide-react';
import {Button} from './components/ui/button';
import {Captcha} from './components/Captcha';
import {InstallProvider} from './components/InstallApp';
import {brand} from './components/Brand';
import {api,service,ApiError,type Config} from './client';
import './style.css';
const qc=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}});
const Workspace=lazy(()=>import('./Workspace'));
// A stale deployment or interrupted mobile connection can fail a lazy chunk.
// Keep a usable recovery screen instead of leaving a blank dashboard.
class DashboardBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){
  return this.state.failed?<main className="launch-screen"><div className="launch-brand">{brand}</div><section className="launch-content"><h1>Unable to open your dashboard</h1><p role="alert" className="muted">Check your connection and reload PayFence.</p><Button className="mt-4" onClick={()=>location.reload()}>Reload PayFence</Button></section></main>:this.props.children;
 }
}
function Auth({config,onDone,onDemo,recovery}:{config:Config;onDone:(email:string)=>void;onDemo:()=>void;recovery:boolean}){
 const[mode,setMode]=useState<'login'|'signup'|'forgot'|'recovery'>(recovery?'recovery':'login');const[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[captcha,setCaptcha]=useState(''),[captchaNonce,setCaptchaNonce]=useState(0);
 const switchMode=(m:typeof mode)=>{setMode(m);setMessage('');setError('');setCaptcha('');setCaptchaNonce(n=>n+1);};
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(busy||!config.configured||config.turnstileSiteKey&&mode!=='recovery'&&!captcha)return;setBusy(true);setError('');setMessage('');const x=Object.fromEntries(new FormData(e.currentTarget));try{if(mode==='recovery'){await api('auth/password','POST',{password:x.password});const ses=await service.session();onDone(ses.email);}else{const out=await api<{email?:string;message?:string}>('auth/'+mode,'POST',{...x,captchaToken:captcha||undefined});if(out.email)onDone(out.email);else setMessage(out.message||'Check your email.');}}catch(e){setError((e as Error).message);}finally{setBusy(false);setCaptcha('');setCaptchaNonce(n=>n+1);}}
 return <div className="auth-layout"><section className="auth-hero text-white">{brand}<div className="hero-inner"><div className="hero-kicker"><span className="w-2 h-2 rounded-full bg-lime-300"/> YOUR RENEWAL RADAR</div><h1>Stop losing track of <span>what you pay.</span></h1><p>Find recurring expenses, review upcoming renewals and make deliberate decisions before your next bill.</p><div className="hero-card"><div className="flex items-center justify-between text-xs text-emerald-100"><span>Example renewal overview</span><CalendarClock size={18}/></div><div className="text-4xl font-extrabold my-4">₹2,716</div><div className="hero-row"><span>Creative software</span><b>₹1,299</b></div><div className="hero-row"><span>Cloud storage</span><b>₹199</b></div><div className="hero-row"><span>Internet service</span><b>₹799</b></div></div></div><div className="flex items-center gap-2 text-emerald-100 text-sm"><LockKeyhole size={15}/> No bank login or card details required.</div></section><section className="auth-panel"><div className="max-w-md w-full"><h2 className="text-3xl font-bold tracking-tight">{mode==='login'?'Welcome back':mode==='signup'?'Create your account':mode==='forgot'?'Recover your account':'Choose a new password'}</h2><p className="muted mt-2">{mode==='forgot'?'We’ll send a secure recovery link.':'Your recurring expenses, organized.'}</p>{!config.configured&&<div className="notice mt-5">Account services are not configured in this environment. Explore the sample dashboard without supplying personal information.</div>}<form onSubmit={submit} className="space-y-4 mt-6">{mode!=='recovery'&&<label className="field">Email<input name="email" type="email" autoComplete="email" required placeholder="you@example.com"/></label>}{mode!=='forgot'&&<label className="field">Password<input name="password" type="password" minLength={12} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'} required placeholder="At least 12 characters"/></label>}{mode!=='recovery'&&<Captcha key={captchaNonce} keyValue={config.turnstileSiteKey} onToken={setCaptcha}/>}<Button disabled={busy||!config.configured||!!config.turnstileSiteKey&&mode!=='recovery'&&!captcha} className="w-full">{busy?'Please wait…':mode==='login'?'Sign in':mode==='signup'?'Create account':mode==='forgot'?'Send recovery link':'Update password'}</Button>{error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status" className="notice">{message}</p>}</form><div className="flex flex-wrap gap-2 mt-4">{mode==='login'?<><Button variant="ghost" size="sm" onClick={()=>switchMode('signup')}>Create an account</Button><Button variant="ghost" size="sm" onClick={()=>switchMode('forgot')}>Forgot password?</Button></>:<Button variant="ghost" size="sm" onClick={()=>switchMode('login')}>Back to sign in</Button>}</div><div className="border-t border-slate-200 my-7"/><Button variant="outline" className="w-full" onClick={onDemo}>Explore sample dashboard <ArrowRight size={16}/></Button><p className="muted text-xs mt-4">Sample mode uses fictional data and is never connected to your account.</p></div></section></div>;
}

function App(){
 const[config,setConfig]=useState<Config|null>(null),[email,setEmail]=useState(''),[demo,setDemo]=useState(false),[recovery,setRecovery]=useState(new URLSearchParams(location.search).get('auth')==='recovery'),[error,setError]=useState(''),[bootFailed,setBootFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  let active=true;
  (async()=>{
   try{
    const cfg=await service.config();
    if(typeof cfg.configured!=='boolean'||typeof cfg.emailRemindersConfigured!=='boolean'||!(cfg.turnstileSiteKey===null||typeof cfg.turnstileSiteKey==='string'))throw Error('Invalid configuration');
    let account='';
    if(cfg.configured&&!recovery){
     try{
      const session=await service.session();
      if(typeof session.email!=='string'||!session.email)throw Error('Invalid session');
      account=session.email;
     }catch(e){if(!(e instanceof ApiError&&e.status===401))throw e;}
    }
    // Publish configuration and session together so returning users never see a
    // spurious sign-in screen while the initial cookie check is still pending.
    if(active){setEmail(account);setConfig(cfg);}
   }catch{if(active)setBootFailed(true);}
  })();
  return()=>{active=false;};
 },[attempt]);
 if(!config)return <main className="launch-screen">
  <div className="launch-brand">{brand}</div>
  <section className="launch-content" aria-busy={!bootFailed}>
   {bootFailed?<><h1>Unable to connect</h1><p role="alert" className="muted">Check your internet connection and try again. PayFence needs a secure connection to load your account.</p><Button className="mt-4" onClick={()=>{setBootFailed(false);setAttempt(n=>n+1);}}>Retry connection</Button></>:<><div className="launch-spinner" aria-hidden="true"/><h1>Loading PayFence…</h1><p role="status" className="muted">Checking your secure session.</p></>}
  </section>
 </main>;
 async function exit(){if(!demo&&email)try{await api('auth/logout','POST');}catch(e){setError((e as Error).message);return;}qc.clear();setDemo(false);setEmail('');setRecovery(false);history.replaceState({},'',location.pathname);}
 if(demo||email&&!recovery)return <><DashboardBoundary><Suspense fallback={<main className="launch-screen"><div className="launch-brand">{brand}</div><section className="launch-content" aria-busy="true"><div className="launch-spinner" aria-hidden="true"/><h1>Opening your dashboard…</h1></section></main>}><Workspace key={demo?'sample':email} demo={demo} email={email} config={config} onExit={()=>void exit()}/></Suspense></DashboardBoundary>{error&&<div className="toast" role="alert">{error}</div>}</>;
 return <><Auth config={config} recovery={recovery} onDone={e=>{setEmail(e);setRecovery(false);history.replaceState({},'',location.pathname);}} onDemo={()=>setDemo(true)}/>{error&&<div className="toast" role="alert">{error}</div>}</>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={qc}><InstallProvider><App/></InstallProvider></QueryClientProvider>);
