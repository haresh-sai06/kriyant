"use client";

import { createContext, FormEvent, ReactNode, useContext, useEffect, useRef, useState } from "react";
import { AudioLines, ArrowRight, CircleUserRound, LogOut, X } from "lucide-react";
import { bindAccountSubject } from "@/lib/v1Api";
import { apiRequest } from "@/lib/api";

export const localOpen = process.env.NEXT_PUBLIC_LOCAL_OPEN === "1";
type User = { preview?:boolean; subject?:string; site?:string; line?:string; email:string; name:string; role:"operator" | "supervisor" | "technician" | "local" };
const Session = createContext<User | null>(null);
export function useAccount() {
  const user = useContext(Session);
  if (!user) throw new Error("Missing session");
  return user;
}

function submit<T>(action:string, fields:FormData) {
  return apiRequest<T>("/api/auth/"+action, {
    method:"POST", body:JSON.stringify(Object.fromEntries(fields)),
  });
}

export function SessionGate({children}:{children:ReactNode}) {
  if(localOpen) return <Session.Provider value={{email:"",name:"Local workspace",role:"local"}}>{children}</Session.Provider>;
  return <AuthenticatedSession>{children}</AuthenticatedSession>;
}

/** Provides a non-blocking session context so legacy /ops/* routes never crash during SSR/prerender under EnterpriseShell. */
export function LocalSessionProvider({children}:{children:ReactNode}) {
  return (
    <Session.Provider value={{email:"local@kriyant.dev",name:"Local workspace",role:"supervisor",subject:"shift-lead-a",site:"Site 1"}}>
      {children}
    </Session.Provider>
  );
}

function AuthenticatedSession({children}:{children:ReactNode}) {
  const [user,setUser]=useState<User|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [demo,setDemo]=useState(false);
  const [pending,setPending]=useState(false);
  useEffect(()=>{
    let mounted=true;
    const expire=()=>{setUser(null);setError("Session ended. Sign in again.")};
    window.addEventListener("session-ended",expire);
    apiRequest<{public_demo:boolean}>("/api/health").then(h=>{if(mounted)setDemo(h.public_demo)}).catch(()=>{});
    apiRequest<User>("/api/auth/me").then(u=>{if(mounted){bindAccountSubject(u.subject);setUser(u)}})
      .catch(e=>{if(mounted && e.message!=="Sign in to continue.")setError("Unable to connect to the API.")})
      .finally(()=>{if(mounted)setLoading(false)});
    return ()=>{mounted=false; window.removeEventListener("session-ended",expire)};
  },[]);

  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    setPending(true);
    setError("");
    try {const signed=await submit<User>("login",new FormData(event.currentTarget));bindAccountSubject(signed.subject);setUser(signed)}
    catch(e){setError(e instanceof Error ? e.message : "Sign-in failed.")}
    finally {setPending(false)}
  }

  if(loading)return <div className="session-loading">Opening Kriyant…</div>;
  if(user)return <Session.Provider value={user}>{children}</Session.Provider>;
  return <main className="signin">
    <div className="signin-visual"><div className="still" role="img" aria-label="Hydraulic spindle press"/>
      <span>LINE B &nbsp; / &nbsp; M-12 &nbsp; · &nbsp; HYDRAULIC SPINDLE PRESS</span>
    </div>
    <form className="stack" onSubmit={login}>
      <div className="brand"><AudioLines size={26}/>Kriyant</div>
      <h1>Sign in</h1>
      <p className="muted">Use your factory workspace account.</p>
      <label>Email<input type="email" name="email" autoComplete="username" required/></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256}/></label>
      {error && <p className="message error" role="alert">{error}</p>}
      <button className="button primary" disabled={pending}>{pending?"Signing in…":"Sign in"}<ArrowRight size={16}/></button>
      {demo && <section className="demo-access" aria-label="Demo credentials">
        <div><strong>Demo credentials</strong><span>Read-only</span></div>
        <dl>
          <dt>Email</dt><dd>demo@kriyant.test</dd>
          <dt>Password</dt><dd>Explore-Kriyant</dd>
        </dl>
        <button type="button" className="button" disabled={pending} onClick={event=>{
          const form=event.currentTarget.form!;
          (form.elements.namedItem("email") as HTMLInputElement).value="demo@kriyant.test";
          (form.elements.namedItem("password") as HTMLInputElement).value="Explore-Kriyant";
          form.requestSubmit();
        }}>Explore demo <ArrowRight size={16}/></button>
      </section>}
    </form>
  </main>;
}

export function AccountMenu(){
  return localOpen ? null : <SignedInMenu/>;
}
function SignedInMenu(){
  const user=useAccount();
  const modal=useRef<HTMLDialogElement>(null);
  const [message,setMessage]=useState("");
  async function change(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=event.currentTarget;
    try {
      await submit("password",new FormData(form));
      form.reset();
      setMessage("Password changed. Other sessions have been signed out.");
    } catch(e){setMessage(e instanceof Error ? e.message : "Password change failed.")}
  }
  async function logout(){
    try {
      await submit("logout",new FormData());
      window.location.reload();
    } catch {setMessage("Unable to sign out. Check the connection.")}
  }
  return <>
    <button className="account" aria-label="My account" onClick={()=>modal.current?.showModal()}>
      <CircleUserRound/><span>{user.name}</span>
    </button>
    <dialog ref={modal} onClose={()=>{setMessage("");modal.current?.querySelector("form")?.reset()}}>
      <div className="inline record-head"><h2>{user.name} · {user.role}</h2>
        <button aria-label="Close account" onClick={()=>modal.current?.close()}><X/></button>
      </div>
      <p className="muted">{user.email}</p>
      {user.preview ? <p>Read-only sample workspace</p> : <form className="stack" onSubmit={change}>
        <label>Current password<input name="current" type="password" autoComplete="current-password" required/></label>
        <label>New password (12 characters minimum)<input name="replacement" type="password" autoComplete="new-password" minLength={12} maxLength={256} required/></label>
        <button className="button primary">Change password</button>
      </form>}
      {message && <p role="status">{message}</p>}
      <button className="button" onClick={logout}><LogOut/>Sign out</button>
    </dialog>
  </>;
}
