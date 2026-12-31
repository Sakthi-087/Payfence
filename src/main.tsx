import React,{useEffect,useState,lazy,Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {CalendarClock,ArrowRight,LockKeyhole,Eye,EyeOff,Wallet,CheckCircle2} from 'lucide-react';
import {Button} from './components/ui/button';
import {Captcha} from './components/Captcha';
import {useOnline} from './connectivity';
import {ConnectionNotice} from './components/ConnectionNotice';
import {InstallProvider} from './components/InstallApp';
import {brand} from './components/Brand';
import {PolicyLinks} from './components/PolicyLinks';
import {api,service,ApiError,type Config} from './client';
import {bindAccount,invalidateSession,observeSessionChanges,publishSessionChange} from './session-boundary';
import './style.css';
const qc=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false,networkMode:'always',refetchOnReconnect:true}}});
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
 const online=useOnline();
 const[mode,setMode]=useState<'login'|'signup'|'forgot'|'recovery'>(recovery?'recovery':'login');
 const[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[captcha,setCaptcha]=useState(''),[captchaNonce,setCaptchaNonce]=useState(0),[showPassword,setShowPassword]=useState(false),[invalidLink,setInvalidLink]=useState(new URLSearchParams(location.search).get('auth')==='invalid'),[unavailableLink,setUnavailableLink]=useState(new URLSearchParams(location.search).get('auth')==='unavailable');
 const switchMode=(m:typeof mode)=>{setMode(m);setMessage('');setError('');setCaptcha('');setShowPassword(false);setInvalidLink(false);setUnavailableLink(false);setCaptchaNonce(n=>n+1);};
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||!online||!config.configured||config.turnstileSiteKey&&mode!=='recovery'&&!captcha)return;
  setBusy(true);setError('');setMessage('');setInvalidLink(false);setUnavailableLink(false);
  const x=Object.fromEntries(new FormData(e.currentTarget));
  try{
   if(mode==='recovery'){await api('auth/password','POST',{password:x.password});const ses=await service.session();onDone(ses.email);}
   else{const out=await api<{email?:string;message?:string}>('auth/'+mode,'POST',{...x,captchaToken:captcha||undefined});if(out.email)onDone(out.email);else setMessage(out.message||'Check your email.');}
  }catch(e){setError((e as Error).message);}finally{setBusy(false);setCaptcha('');setCaptchaNonce(n=>n+1);}
 }
 return <main className="auth-layout">
  <section className="auth-hero text-white" aria-labelledby="product-intro">
   {brand}
   <div className="hero-inner">
    <h1 id="product-intro">Know what you pay.<br/><span>Know what’s next.</span></h1>
    <p>Track subscriptions, understand recurring costs and review renewals before the next bill.</p>
    <div className="hero-card" aria-label="Fictional example of the PayFence dashboard">
     <div className="hero-preview-top"><span>Estimated monthly spend</span><Wallet size={20} aria-hidden="true"/></div>
     <div className="hero-total">₹2,716 <small>/ month</small></div>
     <div className="hero-preview-divider"><span><CalendarClock size={17} aria-hidden="true"/> Due in 7 days</span><b>₹1,498</b></div>
     <div className="hero-row"><div><b>Creative software</b><span>In 2 days</span></div><b>₹1,299</b></div>
     <div className="hero-row"><div><b>Cloud storage</b><span>In 6 days</span></div><b>₹199</b></div>
     <div className="hero-example">Fictional example · INR</div>
    </div>
    <div className="hero-benefits">
     <span><CheckCircle2 size={18} aria-hidden="true"/> Manual and CSV tracking</span>
     <span><CheckCircle2 size={18} aria-hidden="true"/> Upcoming renewal review</span>
    </div>
   </div>
   <div className="hero-security"><LockKeyhole size={16} aria-hidden="true"/> No bank login or card details required.</div>
  </section>
  <section className="auth-panel" aria-labelledby="auth-heading">
   <div className="auth-form-shell">
    <h2 id="auth-heading">{mode==='login'?'Welcome back':mode==='signup'?'Create your account':mode==='forgot'?'Recover your account':'Choose a new password'}</h2>
    <p className="muted mt-2">{mode==='forgot'?'We’ll send a secure recovery link if the account exists.':mode==='signup'?'Get started with a verified email and a secure password.':mode==='recovery'?'Enter a new password for your PayFence account.':'Sign in to your renewal tracker.'}</p>
    {!config.configured&&<div className="notice mt-4">Account services are not configured here. Explore the fictional sample below without entering personal information.</div>}
    {unavailableLink&&<div className="error mt-4" role="alert">Account service temporarily unavailable. Reopen the original email link later or request a fresh link.</div>}{invalidLink&&<div className="error mt-4" role="alert">This email link is invalid or expired. Return to sign in or request a new recovery link.</div>}
    {!online&&<ConnectionNotice details="Reconnect to sign in or manage your account."/>}
    <form onSubmit={submit} className="space-y-4 mt-5" aria-labelledby="auth-heading">
     {mode!=='recovery'&&<label className="field">Email<input name="email" type="email" autoComplete="email" required placeholder="you@example.com"/></label>}
     {mode!=='forgot'&&<div className="field"><label htmlFor="auth-password">Password</label><div className="password-field"><input id="auth-password" name="password" type={showPassword?'text':'password'} minLength={12} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'} required placeholder={mode==='login'?'Enter your password':'At least 12 characters'}/><button type="button" className="password-toggle" aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}</button></div></div>}
     {mode==='signup'&&<p className="muted text-xs">You’ll need to confirm your email before signing in.</p>}
     {mode!=='recovery'&&<Captcha key={captchaNonce} keyValue={config.turnstileSiteKey} onToken={setCaptcha}/>}
     <Button disabled={busy||!online||!config.configured||!!config.turnstileSiteKey&&mode!=='recovery'&&!captcha} className="w-full auth-submit">{busy?'Please wait…':mode==='login'?'Sign in':mode==='signup'?'Create account':mode==='forgot'?'Send recovery link':'Update password'}</Button>
     {error&&<p role="alert" className="error">{error}</p>}
     {message&&<p role="status" className="notice">{message}</p>}
    </form>
    <div className="auth-switch">{mode==='login'?<><Button variant="ghost" size="sm" disabled={busy} onClick={()=>switchMode('signup')}>Create an account</Button><Button variant="ghost" size="sm" disabled={busy} onClick={()=>switchMode('forgot')}>Forgot password?</Button></>:<Button variant="ghost" size="sm" disabled={busy} onClick={()=>switchMode('login')}>Back to sign in</Button>}</div>
    <div className="auth-demo">
     <div><h3>Take a quick look</h3><p>Try the tracker with fictional subscriptions. No account needed.</p></div>
     <Button variant="outline" className="w-full" disabled={busy} onClick={onDemo}>Explore sample dashboard <ArrowRight size={16} aria-hidden="true"/></Button>
    </div>
    <PolicyLinks/>
   </div>
  </section>
 </main>;
}

function App(){
 const online=useOnline();
 const[config,setConfig]=useState<Config|null>(null),[email,setEmail]=useState(''),[demo,setDemo]=useState(false),[recovery,setRecovery]=useState(new URLSearchParams(location.search).get('auth')==='recovery'),[error,setError]=useState(''),[bootFailed,setBootFailed]=useState(false),[attempt,setAttempt]=useState(0),[logoutState,setLogoutState]=useState<'idle'|'pending'|'failed'>('idle');
 useEffect(()=>observeSessionChanges(()=>{
  // Never keep another tab's stale workspace or form state after the shared
  // authentication cookies change. Recheck the current session from scratch.
  qc.clear();setEmail('');setDemo(false);setRecovery(false);setConfig(null);
  setError('');setBootFailed(false);setLogoutState('idle');history.replaceState({},'',location.pathname);
  setAttempt(n=>n+1);
 }),[]);
 useEffect(()=>{
  if(!email||demo||recovery||logoutState!=='idle')return;
  const check=()=>{if(document.visibilityState==='visible')void service.session().catch(()=>{/* a confirmed change resets the workspace; outages do not erase it */});};
  const restored=(event:PageTransitionEvent)=>{if(event.persisted)invalidateSession();};
  document.addEventListener('visibilitychange',check);window.addEventListener('pageshow',restored);
  return()=>{document.removeEventListener('visibilitychange',check);window.removeEventListener('pageshow',restored);};
 },[email,demo,recovery,logoutState]);
 useEffect(()=>{
  let active=true;
  (async()=>{
   try{
    const cfg=await service.config();
    if(typeof cfg.configured!=='boolean'||typeof cfg.emailRemindersConfigured!=='boolean'||!(cfg.turnstileSiteKey===null||typeof cfg.turnstileSiteKey==='string'))throw Error('Invalid configuration');
    let account='';
    if(cfg.configured){
     try{
      const session=await service.session();
      if(typeof session.email!=='string'||!session.email)throw Error('Invalid session');
      account=session.email;
     }catch(e){if(!(e instanceof ApiError&&e.status===401))throw e;}
    }
    // Publish configuration and session together so returning users never see a
    // spurious sign-in screen while the initial cookie check is still pending.
    if(active){
     const flow=new URLSearchParams(location.search).get('auth');
     if(account&&(flow==='confirmed'||flow==='recovery')){
      // A link confirmation uses a native form rather than the client API.
      // Notify other tabs only once the newly issued session is validated.
      publishSessionChange();
      if(flow==='confirmed')history.replaceState({},'',location.pathname);
     }
     if((recovery||flow==='confirmed')&&!account){setRecovery(false);history.replaceState({},'',location.pathname+'?auth=invalid');}
     bindAccount(account);setEmail(account);setConfig(cfg);
    }
   }catch{if(active)setBootFailed(true);}
  })();
  return()=>{active=false;};
 },[attempt]);
 // Register only on deployed, configured normal home pages. A first-time
 // visitor still needs a network connection. Local development stays SW-free.
 useEffect(()=>{
  if(!import.meta.env.PROD||!config?.configured||!window.isSecureContext||
     !('serviceWorker' in navigator)||location.pathname!=='/'||location.search)return;
  void navigator.serviceWorker.register('/offline-worker.js',{scope:'/',updateViaCache:'none'}).catch(()=>{/* normal online use is unaffected */});
 },[config]);
 if(!config)return <main className="launch-screen">
  <div className="launch-brand">{brand}</div>
  <section className="launch-content" aria-busy={!bootFailed}>
   {bootFailed?<><h1>{online?'Unable to connect':"You're offline"}</h1><p role="alert" className="muted">Check your internet connection and try again. PayFence needs a secure connection to load your account.</p><Button className="mt-4" disabled={!online} onClick={()=>{setBootFailed(false);setAttempt(n=>n+1);}}>Retry connection</Button></>:<><div className="launch-spinner" aria-hidden="true"/><h1>Loading PayFence…</h1><p role="status" className="muted">Checking your secure session.</p></>}
  </section>
 </main>;
 async function exit(deleted=false){
  if(logoutState==='pending')return;
  // Hide account data immediately, even when the network is interrupted.
  // Never claim sign-out until we have a valid response clearing HttpOnly cookies.
  qc.clear();setError('');
  if(!deleted&&!demo&&email){
   setLogoutState('pending');
   try{
    const result=await service.logout();
    if(!result.revocationConfirmed)setError('Signed out on this device. Server session revocation could not be confirmed.');
   }catch{setLogoutState('failed');return;}
  }
  bindAccount('');setDemo(false);setEmail('');setRecovery(false);setLogoutState('idle');history.replaceState({},'',location.pathname);
 }
 if(logoutState!=='idle')return <main className="launch-screen"><div className="launch-brand">{brand}</div><section className="launch-content" aria-busy={logoutState==='pending'}>{logoutState==='pending'?<><div className="launch-spinner" aria-hidden="true"/><h1>Signing out…</h1><p role="status" className="muted">Closing your account session.</p></>:<><h1>Sign-out not confirmed</h1><p role="alert" className="muted">Your account is hidden, but the session may still be active. Reconnect and retry sign-out before leaving a shared device.</p><Button className="mt-4" onClick={()=>void exit()}>Retry sign-out</Button></>}</section></main>;
 if(demo||email&&!recovery)return <><DashboardBoundary><Suspense fallback={<main className="launch-screen"><div className="launch-brand">{brand}</div><section className="launch-content" aria-busy="true"><div className="launch-spinner" aria-hidden="true"/><h1>Opening your dashboard…</h1></section></main>}><Workspace key={demo?'sample':email} demo={demo} email={email} config={config} onExit={()=>void exit()} onDeleted={()=>void exit(true)}/></Suspense></DashboardBoundary>{error&&<div className="toast" role="alert">{error}</div>}</>;
 return <><Auth config={config} recovery={recovery} onDone={e=>{qc.clear();bindAccount(e);setError('');setEmail(e);setRecovery(false);history.replaceState({},'',location.pathname);}} onDemo={()=>{setError('');setDemo(true);}}/>{error&&<div className="toast" role="alert">{error}</div>}</>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={qc}><InstallProvider><App/></InstallProvider></QueryClientProvider>);
