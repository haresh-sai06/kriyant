export function monitor(getElement:(id:string)=>HTMLElement,api:(path:string)=>Promise<unknown>,signal:AbortSignal,demo:boolean):{select(machine:{assetId:string;source?:string}):void};
export function summarize(rows:unknown[],forecasts:unknown[],now:number):{signals:string;forecast:string};
