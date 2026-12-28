export function mount(doc:Document,plant:unknown,api:(path:string,init?:RequestInit)=>Promise<unknown>,signal:AbortSignal,onPick:(id:string)=>void,initial:string|null):Promise<void>;
